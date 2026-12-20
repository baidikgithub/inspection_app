"""Sync logic: apply a batch of client operations, then return server changes.

Guarantees:

* Idempotency: every op carries a client-generated ``op_id``. The first time
  the server sees it, the op is applied and its result is stored in
  ``processed_ops`` in the SAME transaction. Any later request with that
  ``op_id`` gets the stored result back (``replayed=True``) and nothing is
  applied again. A retry after a lost response is therefore always safe.

* Conflict detection: update and delete must send ``base_version``, the
  server version the client's edit was based on. If the server has moved on
  (someone else saved in the meantime), the op is answered with ``conflict``
  plus the current server record, and the client decides how to resolve it.

* Partial batches: a rejected or conflicting op is answered individually and
  does not stop the rest of the batch from applying.

* Few round trips: the whole batch runs in ONE transaction with a fixed
  number of queries (load ledger, lock rows, allocate seqs, write, commit),
  whatever the batch size. This matters for a hosted database such as Neon,
  where each round trip can cost hundreds of milliseconds.

* Concurrency: the records touched by a batch are locked (SELECT ... FOR UPDATE,
  in id order to avoid deadlocks), so two devices saving the same record at the
  same moment can't both pass the version check.
"""

from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import Inspection, ProcessedOp, SyncCounter, now_iso
from .schemas import (
    CreateFields,
    InspectionOut,
    OpResult,
    SyncOp,
    SyncRequest,
    SyncResponse,
    UpdateFields,
)

MSG_CHANGED_ELSEWHERE = "This inspection was changed by someone else since you last synced."
MSG_DELETED_ELSEWHERE = "This inspection was deleted on the server."
MSG_ALREADY_EXISTS = "An inspection with this ID already exists on the server."
MSG_NOT_FOUND = "This inspection does not exist on the server."
MSG_NEEDS_BASE_VERSION = "base_version is required for update and delete."


def to_out(rec: Inspection) -> InspectionOut:
    return InspectionOut.model_validate(rec)


def next_seq(db: Session) -> int:
    # Atomic increment; also takes SQLite's write lock up front.
    return db.execute(
        update(SyncCounter)
        .where(SyncCounter.id == 1)
        .values(value=SyncCounter.value + 1)
        .returning(SyncCounter.value)
    ).scalar_one()


def current_seq(db: Session) -> int:
    return db.execute(select(SyncCounter.value).where(SyncCounter.id == 1)).scalar_one()


def _friendly_validation_error(err: ValidationError) -> str:
    parts = []
    for e in err.errors():
        field = ".".join(str(p) for p in e["loc"]) or "payload"
        parts.append(f"{field}: {e['msg']}")
    return "Invalid data - " + "; ".join(parts)


def _stamp(db: Session, rec: Inspection, client_id: str, user_name: str = "") -> None:
    rec.seq = next_seq(db)
    rec.updated_at = now_iso()
    rec.updated_by = client_id
    rec.updated_by_name = user_name


Outcome = tuple[str, str | None, Inspection | None, bool]  # (status, message, record, changed)


def _apply(db: Session, recs: dict[str, Inspection], op: SyncOp) -> Outcome:
    """Apply one op to the in-memory records of this batch. No queries are made here."""
    rec = recs.get(op.entity_id)

    if op.type == "create":
        if rec is not None:
            return "conflict", MSG_ALREADY_EXISTS, rec, False
        try:
            fields = CreateFields.model_validate(op.payload)
        except ValidationError as e:
            return "rejected", _friendly_validation_error(e), None, False
        rec = Inspection(id=op.entity_id, version=1, deleted=False, **fields.model_dump())
        db.add(rec)
        recs[rec.id] = rec
        return "applied", None, rec, True

    # update / delete
    if rec is None:
        return "rejected", MSG_NOT_FOUND, None, False
    if op.base_version is None:
        return "rejected", MSG_NEEDS_BASE_VERSION, None, False
    if op.type == "delete" and rec.deleted:
        return "applied", None, rec, False  # deleting something already deleted is a no-op
    if rec.deleted:
        return "conflict", MSG_DELETED_ELSEWHERE, rec, False
    if op.base_version != rec.version:
        return "conflict", MSG_CHANGED_ELSEWHERE, rec, False

    if op.type == "update":
        try:
            fields = UpdateFields.model_validate(op.payload)
        except ValidationError as e:
            return "rejected", _friendly_validation_error(e), None, False
        for key, value in fields.model_dump(exclude_none=True).items():
            setattr(rec, key, value)
    else:
        rec.deleted = True
    rec.version += 1
    return "applied", None, rec, True


def _replay(stored: ProcessedOp) -> OpResult:
    result = OpResult.model_validate_json(stored.result_json)
    result.replayed = True
    return result


def _process_ops(db: Session, client_id: str, ops: list[SyncOp], user_name: str = "") -> list[OpResult]:
    if not ops:
        return []

    # 1. Idempotency ledger for every op in the batch: one query.
    op_ids = {o.op_id for o in ops}
    ledger = {p.op_id: p for p in db.scalars(select(ProcessedOp).where(ProcessedOp.op_id.in_(op_ids)))}

    # 2. Lock every record the batch touches: one query, id order to avoid deadlocks.
    entity_ids = sorted({o.entity_id for o in ops if o.op_id not in ledger})
    recs: dict[str, Inspection] = {}
    if entity_ids:
        stmt = select(Inspection).where(Inspection.id.in_(entity_ids)).order_by(Inspection.id).with_for_update()
        recs = {r.id: r for r in db.scalars(stmt)}

    # 3. Apply in memory, in order.
    outcomes: list[tuple] = []
    first_index: dict[str, int] = {}  # op_id -> index, for duplicates inside the batch
    touched: list[Inspection] = []  # changed records, in order of their last change
    now = now_iso()
    for op in ops:
        if op.op_id in ledger:
            outcomes.append(("replay", _replay(ledger[op.op_id])))
            continue
        if op.op_id in first_index:
            outcomes.append(("dup", first_index[op.op_id]))
            continue
        status, message, rec, changed = _apply(db, recs, op)
        if changed:
            if rec in touched:
                touched.remove(rec)
            touched.append(rec)
            rec.updated_at = now
            rec.updated_by = client_id
            rec.updated_by_name = user_name
        first_index[op.op_id] = len(outcomes)
        outcomes.append(("new", op, status, message, rec))

    # 4. One counter update hands out a seq for every changed record.
    if touched:
        with db.no_autoflush:  # new rows have no seq yet; don't flush them before this
            top = db.execute(
                update(SyncCounter)
                .where(SyncCounter.id == 1)
                .values(value=SyncCounter.value + len(touched))
                .returning(SyncCounter.value)
            ).scalar_one()
        for i, rec in enumerate(touched):
            rec.seq = top - len(touched) + 1 + i

    # 5. Build the results and write them to the ledger along with the changes.
    results: list[OpResult] = []
    for o in outcomes:
        if o[0] == "replay":
            results.append(o[1])
        elif o[0] == "dup":
            results.append(results[o[1]].model_copy(update={"replayed": True}))
        else:
            _, op, status, message, rec = o
            result = OpResult(op_id=op.op_id, status=status, message=message, server_record=to_out(rec) if rec is not None else None)
            db.add(
                ProcessedOp(
                    op_id=op.op_id,
                    client_id=client_id,
                    entity_id=op.entity_id,
                    status=status,
                    result_json=result.model_dump_json(),
                    created_at=now,
                )
            )
            results.append(result)

    db.commit()  # changes and their idempotency records commit together, or not at all
    return results


def pull_changes(db: Session, since_seq: int) -> list[InspectionOut]:
    rows = db.scalars(select(Inspection).where(Inspection.seq > since_seq).order_by(Inspection.seq)).all()
    return [to_out(r) for r in rows]


def process_sync(db: Session, req: SyncRequest, read_db: Session | None = None) -> SyncResponse:
    """Push the batch (one transaction on ``db``), then pull changes (on ``read_db`` if given)."""
    for attempt in range(3):
        try:
            results = _process_ops(db, req.client_id, req.ops, req.user_name)
            break
        except IntegrityError:
            # A concurrent request committed one of these op_ids (or created the
            # same record) first. Start again: the ledger and the rows now show it.
            db.rollback()
            if attempt == 2:
                raise
        except Exception:
            db.rollback()
            raise

    reader = read_db or db
    changes = pull_changes(reader, req.last_pulled_seq)
    if reader is db:
        db.commit()
    # The new cursor is the highest seq the client has now seen. This is safe:
    # seqs are handed out under a lock on the counter row that is held until
    # commit, so a lower seq can never become visible after a higher one.
    return SyncResponse(results=results, changes=changes, server_seq=max([req.last_pulled_seq, *(c.seq for c in changes)]))

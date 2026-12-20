"""FastAPI app for the offline-capable field inspection app.

Run:  uvicorn app.main:app --reload
"""

import random
import time
from collections.abc import Iterator

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from .config import Settings
from .db import init_db, make_engines
from .models import Inspection, ProcessedOp
from .schemas import ChaosSettings, InspectionOut, SyncRequest, SyncResponse
from .sync import _stamp, current_seq, process_sync, to_out


def get_db(request: Request) -> Iterator[Session]:
    """Session for writes (normal transactions)."""
    db = request.app.state.session_factory()
    try:
        yield db
    finally:
        db.close()


def get_read_db(request: Request) -> Iterator[Session]:
    """Session for plain reads (AUTOCOMMIT pool on Postgres: one round trip per query)."""
    db = request.app.state.read_session_factory()
    try:
        yield db
    finally:
        db.close()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(title="Field Inspection Sync API", version="1.0.0")
    app.state.settings = settings
    app.state.rng = random.Random()
    write_engine, read_engine = make_engines(settings.database_url)
    app.state.session_factory = init_db(write_engine)
    app.state.read_session_factory = sessionmaker(bind=read_engine, expire_on_commit=False)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=settings.cors_origin_regex,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/", include_in_schema=False)
    def root() -> dict:
        return {"service": "Field Inspection Sync API", "health": "/health", "docs": "/docs"}

    @app.get("/health")
    def health(db: Session = Depends(get_read_db)) -> dict:
        return {"status": "ok", "server_seq": current_seq(db)}

    @app.get("/inspections", response_model=list[InspectionOut])
    def list_inspections(db: Session = Depends(get_read_db)):
        rows = db.scalars(select(Inspection).where(Inspection.deleted.is_(False)).order_by(Inspection.updated_at.desc()))
        return [to_out(r) for r in rows]

    @app.get("/inspections/{inspection_id}", response_model=InspectionOut)
    def get_inspection(inspection_id: str, db: Session = Depends(get_read_db)):
        rec = db.get(Inspection, inspection_id)
        if rec is None:
            raise HTTPException(404, "Inspection not found")
        return to_out(rec)

    @app.post("/sync", response_model=SyncResponse)
    def sync(req: SyncRequest, request: Request, db: Session = Depends(get_db), read_db: Session = Depends(get_read_db)):
        s: Settings = request.app.state.settings
        rng: random.Random = request.app.state.rng

        if s.chaos_delay_ms:
            time.sleep(s.chaos_delay_ms / 1000)
        if s.chaos_fail_rate and rng.random() < s.chaos_fail_rate:
            raise HTTPException(503, "Simulated outage (nothing was saved)")

        response = process_sync(db, req, read_db)

        if s.chaos_lose_response_rate and rng.random() < s.chaos_lose_response_rate:
            # The work above IS committed; the client must retry and must not double-apply.
            raise HTTPException(503, "Simulated lost response (changes were saved)")
        return response

    if settings.enable_debug_endpoints:
        _add_debug_routes(app)

    return app


def _add_debug_routes(app: FastAPI) -> None:
    """Demo helpers: change chaos settings at runtime and simulate an edit from another device."""

    @app.get("/debug/chaos", response_model=ChaosSettings, tags=["debug"])
    def get_chaos(request: Request):
        s: Settings = request.app.state.settings
        return ChaosSettings(fail_rate=s.chaos_fail_rate, lose_response_rate=s.chaos_lose_response_rate, delay_ms=s.chaos_delay_ms)

    @app.put("/debug/chaos", response_model=ChaosSettings, tags=["debug"])
    def set_chaos(body: ChaosSettings, request: Request):
        s: Settings = request.app.state.settings
        s.chaos_fail_rate = body.fail_rate
        s.chaos_lose_response_rate = body.lose_response_rate
        s.chaos_delay_ms = body.delay_ms
        return body

    @app.delete("/debug/inspections/{inspection_id}", status_code=204, tags=["debug"])
    def purge(inspection_id: str, db: Session = Depends(get_db)):
        """Remove a record and its idempotency rows completely (used by end-to-end tests to clean up)."""
        db.execute(delete(ProcessedOp).where(ProcessedOp.entity_id == inspection_id))
        db.execute(delete(Inspection).where(Inspection.id == inspection_id))
        db.commit()

    @app.post("/debug/inspections/{inspection_id}/office-edit", response_model=InspectionOut, tags=["debug"])
    def office_edit(inspection_id: str, db: Session = Depends(get_db)):
        """Pretend a colleague in the office edited this record, so the next field edit conflicts."""
        rec = db.get(Inspection, inspection_id, with_for_update=True)
        if rec is None or rec.deleted:
            raise HTTPException(404, "Inspection not found")
        rec.notes = (rec.notes + "\n" if rec.notes else "") + f"[Office review at {time.strftime('%H:%M:%S')}]"
        rec.version += 1
        _stamp(db, rec, "office", "Office (demo)")
        db.commit()
        return to_out(rec)


app = create_app()

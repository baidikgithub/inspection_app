/**
 * Local mutations. Every change is written to IndexedDB and queued in the
 * outbox in ONE transaction, so the record and its pending op can never get
 * out of step, even if the tab is closed halfway through.
 */
import { type InspectionDB, nowIso, uuid } from '../db';
import type { InspectionFields, LocalInspection, OpType, OutboxItem, ServerInspection } from '../types';

interface NewOp {
  type: OpType;
  entity_id: string;
  base_version: number | null;
  payload: Partial<InspectionFields>;
}

export function fromServer(s: ServerInspection): LocalInspection {
  return {
    id: s.id,
    site_name: s.site_name,
    inspector: s.inspector,
    status: s.status,
    notes: s.notes,
    deleted: false,
    version: s.version,
    updated_at: s.updated_at,
    updated_by: s.updated_by,
    updated_by_name: s.updated_by_name ?? '',
    sync_state: 'synced',
  };
}

export function pickFields(r: InspectionFields): InspectionFields {
  return { site_name: r.site_name, inspector: r.inspector, status: r.status, notes: r.notes };
}

/**
 * Add an op to the outbox, merging it into the previous op for the same record
 * when that is safe.
 *
 * It is only safe to merge into an op that has NEVER been sent (attempts === 0).
 * An op that was sent once may already be committed on the server (with the
 * response lost). Changing its payload while keeping its op_id would make the
 * server replay the old result and silently drop the new changes.
 *
 * Returns 'dropped' when a delete cancels a create that never left the device.
 */
async function enqueue(db: InspectionDB, op: NewOp): Promise<'queued' | 'merged' | 'dropped'> {
  const queued = await db.outbox
    .where('entity_id')
    .equals(op.entity_id)
    .filter((i) => i.status === 'queued')
    .sortBy('seq');
  const last = queued.at(-1);

  if (last && last.attempts === 0) {
    if (op.type === 'update' && (last.type === 'create' || last.type === 'update')) {
      await db.outbox.update(last.seq!, { payload: { ...last.payload, ...op.payload } });
      return 'merged';
    }
    if (op.type === 'delete' && last.type === 'create') {
      await db.outbox.delete(last.seq!);
      return 'dropped';
    }
    if (op.type === 'delete' && last.type === 'update') {
      // Keep the update's base_version: that is the version the user saw.
      await db.outbox.update(last.seq!, { type: 'delete', payload: {} });
      return 'merged';
    }
  }

  const item: OutboxItem = { op_id: uuid(), ...op, created_at: nowIso(), attempts: 0, status: 'queued' };
  await db.outbox.add(item);
  return 'queued';
}

export async function createInspection(db: InspectionDB, fields: InspectionFields): Promise<string> {
  const id = uuid();
  await db.transaction('rw', db.inspections, db.outbox, async () => {
    await db.inspections.add({ id, ...pickFields(fields), deleted: false, version: 0, updated_at: nowIso(), sync_state: 'pending' });
    await enqueue(db, { type: 'create', entity_id: id, base_version: null, payload: pickFields(fields) });
  });
  return id;
}

export async function updateInspection(db: InspectionDB, id: string, changes: Partial<InspectionFields>): Promise<void> {
  await db.transaction('rw', db.inspections, db.outbox, async () => {
    const rec = await db.inspections.get(id);
    if (!rec || rec.deleted) throw new Error('This inspection no longer exists on this device.');
    // Send only the fields that really changed.
    const diff: Partial<InspectionFields> = {};
    for (const [k, v] of Object.entries(changes) as [keyof InspectionFields, string][]) {
      if (rec[k] !== v) (diff as Record<string, string>)[k] = v;
    }
    if (Object.keys(diff).length === 0) return;
    await db.inspections.update(id, {
      ...diff,
      updated_at: nowIso(),
      sync_state: rec.sync_state === 'synced' ? 'pending' : rec.sync_state,
    });
    await enqueue(db, { type: 'update', entity_id: id, base_version: rec.version, payload: diff });
  });
}

export async function deleteInspection(db: InspectionDB, id: string): Promise<void> {
  await db.transaction('rw', db.inspections, db.outbox, async () => {
    const rec = await db.inspections.get(id);
    if (!rec || rec.deleted) return;
    const outcome = await enqueue(db, { type: 'delete', entity_id: id, base_version: rec.version, payload: {} });
    if (outcome === 'dropped') {
      await db.inspections.delete(id); // never reached the server: nothing to sync
    } else {
      await db.inspections.update(id, { deleted: true, updated_at: nowIso(), sync_state: rec.sync_state === 'synced' ? 'pending' : rec.sync_state });
    }
  });
}

// --- conflict and error resolution -----------------------------------------

/** Keep this device's version: resend it, based on the server's current version. */
export async function resolveKeepMine(db: InspectionDB, id: string): Promise<void> {
  await db.transaction('rw', db.inspections, db.outbox, async () => {
    const rec = await db.inspections.get(id);
    if (!rec) return;
    const server = rec.conflict_server;
    await db.outbox.where('entity_id').equals(id).delete();

    if (!server) {
      // Nothing to rebase on: requeue as an update of whatever version we know.
      await enqueue(db, { type: 'update', entity_id: id, base_version: rec.version, payload: pickFields(rec) });
      await db.inspections.update(id, { sync_state: 'pending', sync_message: undefined, conflict_server: undefined });
      return;
    }

    if (rec.deleted) {
      if (server.deleted) {
        await db.inspections.delete(id);
        return;
      }
      await enqueue(db, { type: 'delete', entity_id: id, base_version: server.version, payload: {} });
      await db.inspections.update(id, { version: server.version, sync_state: 'pending', sync_message: undefined, conflict_server: undefined });
      return;
    }

    if (server.deleted) {
      // Server deleted it, but the user wants their data kept: save it as a new inspection.
      const newId = uuid();
      await db.inspections.delete(id);
      await db.inspections.add({ ...rec, id: newId, version: 0, sync_state: 'pending', sync_message: undefined, conflict_server: undefined, updated_at: nowIso() });
      await enqueue(db, { type: 'create', entity_id: newId, base_version: null, payload: pickFields(rec) });
      return;
    }

    await enqueue(db, { type: 'update', entity_id: id, base_version: server.version, payload: pickFields(rec) });
    await db.inspections.update(id, { version: server.version, sync_state: 'pending', sync_message: undefined, conflict_server: undefined });
  });
}

/** Throw away this device's changes and take the server's copy. */
export async function resolveUseServer(db: InspectionDB, id: string): Promise<void> {
  await db.transaction('rw', db.inspections, db.outbox, async () => {
    const rec = await db.inspections.get(id);
    if (!rec) return;
    await db.outbox.where('entity_id').equals(id).delete();
    const server = rec.conflict_server;
    if (!server || server.deleted) await db.inspections.delete(id);
    else await db.inspections.put(fromServer(server));
  });
}

/** Put failed ops back in the queue (for example after the user fixes the data). */
export async function retryFailed(db: InspectionDB, id: string): Promise<void> {
  await db.transaction('rw', db.inspections, db.outbox, async () => {
    await db.outbox
      .where('entity_id')
      .equals(id)
      .filter((i) => i.status === 'failed')
      .modify({ status: 'queued', last_error: undefined });
    await db.inspections.update(id, { sync_state: 'pending', sync_message: undefined });
  });
}

/**
 * Throw away local changes for a record the server rejected. The server copy
 * is fetched again by resetting the pull cursor.
 */
export async function discardLocalChanges(db: InspectionDB, id: string): Promise<void> {
  await db.transaction('rw', db.inspections, db.outbox, db.meta, async () => {
    const rec = await db.inspections.get(id);
    await db.outbox.where('entity_id').equals(id).delete();
    if (!rec) return;
    if (rec.version === 0) {
      await db.inspections.delete(id);
    } else {
      await db.inspections.update(id, { sync_state: 'synced', sync_message: undefined, conflict_server: undefined, deleted: false });
      await db.setMeta('last_pulled_seq', 0);
    }
  });
}

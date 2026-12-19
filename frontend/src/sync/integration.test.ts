/**
 * End-to-end: the real SyncEngine + real HTTP client against a running backend
 * (and whatever database it uses, e.g. Neon Postgres).
 *
 * Skipped unless INTEGRATION_API_URL is set:
 *   INTEGRATION_API_URL=http://localhost:8000 npm run test:e2e
 *
 * Every record it creates is purged afterwards through the debug endpoint.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InspectionDB, uuid } from '../db';
import type { ServerInspection } from '../types';
import { createApi } from './api';
import { SyncEngine } from './engine';
import * as repo from './repository';

// Read without Node typings (the app's tsconfig is browser-only).
const BASE = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.INTEGRATION_API_URL;
const api = createApi(BASE ?? 'http://unused', undefined, 60_000);
const created = new Set<string>();

const getServer = async (id: string): Promise<ServerInspection | null> => {
  const r = await fetch(`${BASE}/inspections/${id}`);
  return r.ok ? r.json() : null;
};

describe.skipIf(!BASE)('end-to-end against a live backend', () => {
  let db: InspectionDB;
  let engine: SyncEngine;
  let online = true;

  beforeEach(async () => {
    db = new InspectionDB(`e2e-${uuid()}`);
    await db.open();
    online = true;
    engine = new SyncEngine({ db, api, clientId: `e2e-${uuid().slice(0, 8)}`, pollIntervalMs: 0, isBrowserOnline: () => online });
    db.inspections.hook('creating', (id) => {
      created.add(id as string);
    });
  });

  afterEach(async () => {
    engine.stop();
    await api.setChaos({ fail_rate: 0, lose_response_rate: 0, delay_ms: 0 });
    db.close();
    await db.delete();
  });

  afterAll(async () => {
    for (const id of created) await fetch(`${BASE}/debug/inspections/${id}`, { method: 'DELETE' });
  });

  it('queues offline, then syncs to the server database when back online', async () => {
    online = false;
    const id = await repo.createInspection(db, { site_name: 'E2E Substation', inspector: 'Test', status: 'pending', notes: '' });
    await repo.updateInspection(db, id, { status: 'passed', notes: 'Recorded offline' });
    await engine.syncNow();
    expect(await getServer(id)).toBeNull();

    online = true;
    await engine.syncNow();
    expect(engine.getStatus().lastError).toBeNull();
    expect(await getServer(id)).toMatchObject({ site_name: 'E2E Substation', status: 'passed', notes: 'Recorded offline', version: 1 });
    expect(await db.inspections.get(id)).toMatchObject({ sync_state: 'synced', version: 1 });
  });

  it('detects a conflict with an edit made on the server and resolves it', async () => {
    const id = await repo.createInspection(db, { site_name: 'E2E Bridge', inspector: '', status: 'pending', notes: '' });
    await engine.syncNow();
    await api.officeEdit(id);
    await repo.updateInspection(db, id, { notes: 'Field edit' });
    await engine.syncNow();

    const local = await db.inspections.get(id);
    expect(local?.sync_state).toBe('conflict');
    expect(local?.conflict_server?.notes).toContain('Office review');

    await repo.resolveKeepMine(db, id);
    await engine.syncNow();
    expect(await getServer(id)).toMatchObject({ notes: 'Field edit', version: 3 });
  });

  it('does not double-apply when the response is lost and the change is retried', async () => {
    const id = await repo.createInspection(db, { site_name: 'E2E Pump', inspector: '', status: 'pending', notes: '' });
    await engine.syncNow();
    await repo.updateInspection(db, id, { status: 'failed' });

    await api.setChaos({ fail_rate: 0, lose_response_rate: 1, delay_ms: 0 });
    await engine.syncNow();
    expect(engine.getStatus().phase).toBe('waiting_retry');
    expect((await getServer(id))?.version).toBe(2); // committed on the server despite the error

    await api.setChaos({ fail_rate: 0, lose_response_rate: 0, delay_ms: 0 });
    await engine.retryNow();
    expect((await getServer(id))?.version).toBe(2); // not 3
    expect(await db.inspections.get(id)).toMatchObject({ sync_state: 'synced', version: 2 });
  });
});

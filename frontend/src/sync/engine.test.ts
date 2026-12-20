import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InspectionDB, uuid } from '../db';
import { FakeServer } from '../test/fakeServer';
import type { InspectionFields } from '../types';
import { SyncEngine } from './engine';
import * as repo from './repository';

const SITE: InspectionFields = { site_name: 'Pump Station 4', inspector: 'Asha', status: 'pending', notes: '' };
const NOW = 1_700_000_000_000;

let db: InspectionDB;
let server: FakeServer;
let engine: SyncEngine;
let online: boolean;

beforeEach(async () => {
  db = new InspectionDB(`test-${uuid()}`);
  await db.open();
  server = new FakeServer();
  online = true;
  engine = new SyncEngine({
    db,
    api: server,
    clientId: 'device-test',
    pollIntervalMs: 0,
    now: () => NOW,
    random: () => 0, // smallest jitter, so backoff delays are predictable
    isBrowserOnline: () => online,
    getUserName: () => 'Asha',
  });
});

afterEach(async () => {
  engine.stop();
  db.close();
  await db.delete();
});

const outbox = () => db.outbox.orderBy('seq').toArray();

describe('offline queueing', () => {
  it('saves locally and queues without calling the server while offline', async () => {
    online = false;
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();

    expect(server.calls).toBe(0);
    expect(engine.getStatus().connectivity).toBe('offline');
    expect((await db.inspections.get(id))?.sync_state).toBe('pending');
    expect(await outbox()).toHaveLength(1);
  });

  it('syncs the queue once the connection returns', async () => {
    online = false;
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();

    online = true;
    await engine.syncNow();

    expect(server.records.get(id)?.site_name).toBe('Pump Station 4');
    expect(await outbox()).toHaveLength(0);
    const local = await db.inspections.get(id);
    expect(local).toMatchObject({ sync_state: 'synced', version: 1 });
    expect(engine.getStatus()).toMatchObject({ connectivity: 'online', phase: 'idle', lastSyncedAt: NOW });
  });

  it('merges several offline edits into one queued op', async () => {
    online = false;
    const id = await repo.createInspection(db, SITE);
    await repo.updateInspection(db, id, { notes: 'Crack in wall' });
    await repo.updateInspection(db, id, { status: 'failed' });

    const items = await outbox();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'create', payload: { ...SITE, notes: 'Crack in wall', status: 'failed' } });
  });

  it('drops a create entirely if it is deleted before it was ever sent', async () => {
    online = false;
    const id = await repo.createInspection(db, SITE);
    await repo.deleteInspection(db, id);
    expect(await outbox()).toHaveLength(0);
    expect(await db.inspections.get(id)).toBeUndefined();
  });
});

describe('retries', () => {
  it('keeps the op queued and schedules a backoff retry on a network error', async () => {
    const id = await repo.createInspection(db, SITE);
    server.failNext({ kind: 'network' });
    await engine.syncNow();

    const [item] = await outbox();
    expect(item).toMatchObject({ status: 'queued', attempts: 1, last_error: "Can't reach the server." });
    expect((await db.inspections.get(id))?.sync_state).toBe('pending');
    expect(engine.getStatus()).toMatchObject({
      connectivity: 'offline',
      phase: 'waiting_retry',
      consecutiveFailures: 1,
      nextRetryAt: NOW + 500, // attempt 1, minimum jitter
    });
  });

  it('backs off further on each consecutive failure', async () => {
    await repo.createInspection(db, SITE);
    server.failNext({ kind: 'http', status: 503 });
    server.failNext({ kind: 'timeout' });
    server.failNext({ kind: 'network' });
    await engine.syncNow();
    await engine.syncNow();
    await engine.syncNow();
    expect(engine.getStatus()).toMatchObject({ consecutiveFailures: 3, nextRetryAt: NOW + 2000 });
    expect((await outbox())[0].attempts).toBe(3);
  });

  it('retries with the SAME op_id, so the server can deduplicate', async () => {
    const id = await repo.createInspection(db, SITE);
    server.failNext({ kind: 'network' });
    await engine.syncNow();
    await engine.syncNow();

    const opIds = server.received.filter((o) => o.entity_id === id).map((o) => o.op_id);
    expect(opIds).toHaveLength(2);
    expect(new Set(opIds).size).toBe(1);
    expect(server.records.size).toBe(1);
    expect(await outbox()).toHaveLength(0);
  });

  it('does not double-apply when the server saved the change but the response was lost', async () => {
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();
    await repo.updateInspection(db, id, { status: 'passed' });

    server.failNext({ kind: 'lose-response' });
    await engine.syncNow();
    expect(server.records.get(id)?.version).toBe(2); // saved on the server...
    expect((await outbox())[0]).toMatchObject({ status: 'queued', attempts: 1 }); // ...but the client doesn't know

    await engine.syncNow();
    expect(server.records.get(id)?.version).toBe(2); // still 2: the retry was replayed, not re-applied
    expect(await outbox()).toHaveLength(0);
    expect(await db.inspections.get(id)).toMatchObject({ sync_state: 'synced', version: 2, status: 'passed' });
  });

  it('never merges new edits into an op that may already have reached the server', async () => {
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();
    await repo.updateInspection(db, id, { status: 'passed' });
    server.failNext({ kind: 'lose-response' });
    await engine.syncNow();

    await repo.updateInspection(db, id, { notes: 'Added after the lost response' });
    expect(await outbox()).toHaveLength(2);

    await engine.syncNow();
    expect(server.records.get(id)).toMatchObject({ status: 'passed', notes: 'Added after the lost response', version: 3 });
    expect(await db.inspections.get(id)).toMatchObject({ sync_state: 'synced', version: 3 });
  });

  it('treats a 4xx as permanent: marks the change failed and stops retrying it', async () => {
    const id = await repo.createInspection(db, SITE);
    server.failNext({ kind: 'http', status: 400 });
    await engine.syncNow();

    expect((await outbox())[0]).toMatchObject({ status: 'failed' });
    expect((await db.inspections.get(id))?.sync_state).toBe('error');
    expect(engine.getStatus().phase).toBe('idle');

    server.received = [];
    await engine.syncNow();
    expect(server.received).toHaveLength(0);

    await repo.retryFailed(db, id);
    await engine.syncNow();
    expect(server.records.has(id)).toBe(true);
  });

  it('re-sends ops left as "sending" after a crash when it starts', async () => {
    const id = await repo.createInspection(db, SITE);
    const [item] = await outbox();
    await db.outbox.update(item.seq!, { status: 'sending' });

    await engine.start();
    expect(server.records.has(id)).toBe(true);
    expect(await outbox()).toHaveLength(0);
  });
});

describe('ordering and versions', () => {
  it('moves a follow-up edit made mid-request onto the new version (no false conflict)', async () => {
    const id = await repo.createInspection(db, SITE);
    let edited = false;
    server.onRequest = async () => {
      if (!edited) {
        edited = true;
        // The user edits while the create is still being sent.
        await repo.updateInspection(db, id, { notes: 'typed while syncing' });
      }
    };
    await engine.syncNow();

    expect(server.records.get(id)).toMatchObject({ notes: 'typed while syncing', version: 2 });
    expect(await outbox()).toHaveLength(0);
    expect((await db.inspections.get(id))?.sync_state).toBe('synced');
  });

  it('sends at most one op per record per request', async () => {
    const id = await repo.createInspection(db, SITE);
    const [item] = await outbox();
    await db.outbox.update(item.seq!, { attempts: 1 }); // stop merging
    await repo.updateInspection(db, id, { notes: 'second' });

    const batchSizes: number[] = [];
    server.onRequest = (req) => {
      batchSizes.push(req.ops.length);
    };
    await engine.syncNow();
    expect(batchSizes).toEqual([1, 1]);
    expect(server.records.get(id)?.version).toBe(2);
  });
});

describe('conflicts', () => {
  async function setupConflict() {
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();
    server.externalEdit(id, { notes: 'Office: pressure re-tested' });
    await repo.updateInspection(db, id, { notes: 'Field: valve leaking' });
    await engine.syncNow();
    return id;
  }

  it('flags the record and keeps both versions when the server changed it meanwhile', async () => {
    const id = await setupConflict();
    const local = await db.inspections.get(id);
    expect(local?.sync_state).toBe('conflict');
    expect(local?.notes).toBe('Field: valve leaking'); // local work preserved
    expect(local?.conflict_server).toMatchObject({ notes: 'Office: pressure re-tested', version: 2 });
    expect((await outbox())[0].status).toBe('conflict');
    expect(server.records.get(id)?.notes).toBe('Office: pressure re-tested'); // nothing overwritten
  });

  it('does not keep re-sending a conflicted op', async () => {
    await setupConflict();
    server.received = [];
    await engine.syncNow();
    expect(server.received).toHaveLength(0);
  });

  it('"Keep mine" resends the local version based on the server version', async () => {
    const id = await setupConflict();
    await repo.resolveKeepMine(db, id);
    await engine.syncNow();
    expect(server.records.get(id)).toMatchObject({ notes: 'Field: valve leaking', version: 3 });
    expect(await db.inspections.get(id)).toMatchObject({ sync_state: 'synced', version: 3 });
  });

  it('"Use server" replaces the local copy and clears the queue', async () => {
    const id = await setupConflict();
    await repo.resolveUseServer(db, id);
    expect(await db.inspections.get(id)).toMatchObject({ notes: 'Office: pressure re-tested', sync_state: 'synced', version: 2 });
    expect(await outbox()).toHaveLength(0);
  });

  it('"Keep mine" after a server delete saves the local data as a new inspection', async () => {
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();
    server.externalEdit(id, { deleted: true });
    await repo.updateInspection(db, id, { notes: 'still needed' });
    await engine.syncNow();
    expect((await db.inspections.get(id))?.sync_state).toBe('conflict');

    await repo.resolveKeepMine(db, id);
    await engine.syncNow();
    const all = await db.inspections.toArray();
    expect(all).toHaveLength(1);
    expect(all[0].id).not.toBe(id);
    expect(all[0]).toMatchObject({ notes: 'still needed', sync_state: 'synced' });
  });
});

describe('pulling changes', () => {
  it('downloads records created on other devices and removes deleted ones', async () => {
    server.records.set('remote-1', {
      id: 'remote-1', site_name: 'Bridge 9', inspector: 'Ola', status: 'passed', notes: '',
      deleted: false, version: 1, seq: ++server.seq, updated_at: new Date().toISOString(), updated_by: 'other',
    });
    await engine.syncNow();
    expect((await db.inspections.get('remote-1'))?.site_name).toBe('Bridge 9');

    server.externalEdit('remote-1', { deleted: true });
    await engine.syncNow();
    expect(await db.inspections.get('remote-1')).toBeUndefined();
  });

  it('does not overwrite a record that still has unsynced local changes', async () => {
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();
    await repo.updateInspection(db, id, { notes: 'local draft' });
    const [item] = await outbox();
    await db.outbox.update(item.seq!, { status: 'failed' }); // held back, so it is not pushed

    server.externalEdit(id, { notes: 'server text' });
    await engine.syncNow();
    expect((await db.inspections.get(id))?.notes).toBe('local draft');
  });
});

describe('attribution (no login)', () => {
  it('sends the device ID and inspector name, and keeps who changed a record', async () => {
    const seen: { client_id: string; user_name?: string }[] = [];
    server.onRequest = (req) => void seen.push({ client_id: req.client_id, user_name: req.user_name });
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();
    expect(seen[0]).toEqual({ client_id: 'device-test', user_name: 'Asha' });
    const rec = await db.inspections.get(id);
    expect(rec?.updated_by).toBe('device-test');
    expect(rec?.updated_by_name).toBe('Asha');
  });

  it('a conflict shows the name of whoever changed it on the server', async () => {
    const id = await repo.createInspection(db, SITE);
    await engine.syncNow();
    server.externalEdit(id, { notes: 'office note' });
    await repo.updateInspection(db, id, { notes: 'field note' });
    await engine.syncNow();
    const rec = await db.inspections.get(id);
    expect(rec?.sync_state).toBe('conflict');
    expect(rec?.conflict_server?.updated_by_name).toBe('Office');
  });
});

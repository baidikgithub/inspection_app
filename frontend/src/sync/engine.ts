/**
 * SyncEngine: drains the outbox to POST /sync and applies what comes back.
 *
 * - Runs when the app starts, when the browser goes back online, after local
 *   edits, every 30s as a poll, and on "Sync now".
 * - Sends ops in order, at most one op per record per request, so a record's
 *   follow-up edit is always based on the version its previous edit produced.
 * - Transient failures (no network, timeout, 5xx) put the batch back in the
 *   queue with the SAME op_ids and retry with exponential backoff and jitter.
 * - Permanent failures (4xx) mark the batch 'failed' and the user is told.
 * - Records with a conflict or a failed op are held back until the user resolves them.
 */
import type { InspectionDB } from '../db';
import type { OpResult, OutboxItem, ServerInspection, SyncResponse } from '../types';
import { ApiError, isTransient, type SyncApi } from './api';
import { backoffDelay } from './backoff';
import { fromServer } from './repository';

export type Connectivity = 'online' | 'offline';
export type Phase = 'idle' | 'syncing' | 'waiting_retry';

export interface SyncStatus {
  connectivity: Connectivity;
  phase: Phase;
  lastSyncedAt: number | null;
  lastError: string | null;
  nextRetryAt: number | null;
  consecutiveFailures: number;
  forcedOffline: boolean;
}

export interface EngineOptions {
  db: InspectionDB;
  api: SyncApi;
  clientId: string;
  /** Inspector name sent with each sync for attribution (read on every request, so changes apply at once). */
  getUserName?: () => string;
  batchSize?: number;
  pollIntervalMs?: number;
  now?: () => number;
  random?: () => number;
  isBrowserOnline?: () => boolean;
}

const MAX_BATCHES_PER_RUN = 25;

export class SyncEngine {
  private db: InspectionDB;
  private api: SyncApi;
  private clientId: string;
  private getUserName: () => string;
  private batchSize: number;
  private pollIntervalMs: number;
  private now: () => number;
  private random: () => number;
  private isBrowserOnline: () => boolean;

  private status: SyncStatus;
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private rerunRequested = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private cleanup: (() => void)[] = [];
  private generation = 0;

  constructor(opts: EngineOptions) {
    this.db = opts.db;
    this.api = opts.api;
    this.clientId = opts.clientId;
    this.getUserName = opts.getUserName ?? (() => '');
    this.batchSize = opts.batchSize ?? 25;
    this.pollIntervalMs = opts.pollIntervalMs ?? 30_000;
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
    this.isBrowserOnline = opts.isBrowserOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));
    this.status = {
      connectivity: this.isBrowserOnline() ? 'online' : 'offline',
      phase: 'idle',
      lastSyncedAt: null,
      lastError: null,
      nextRetryAt: null,
      consecutiveFailures: 0,
      forcedOffline: false,
    };
  }

  // --- status store (for useSyncExternalStore) ----------------------------

  getStatus = (): SyncStatus => this.status;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private setStatus(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch };
    this.listeners.forEach((l) => l());
  }

  // --- lifecycle ----------------------------------------------------------

  async start(): Promise<void> {
    const generation = ++this.generation;
    // A crash or closed tab mid-request can leave ops marked 'sending'. Sending
    // them again is safe because the server deduplicates by op_id.
    if (!this.running) await this.db.outbox.where('status').equals('sending').modify({ status: 'queued' });
    this.setStatus({ lastSyncedAt: await this.db.getMeta<number | null>('last_synced_at', null) });
    if (generation !== this.generation) return; // stop() was called meanwhile (React StrictMode)

    if (typeof window !== 'undefined') {
      const onOnline = () => {
        this.setStatus({ consecutiveFailures: 0 });
        void this.syncNow();
      };
      const onOffline = () => {
        this.clearRetry();
        this.setStatus({ connectivity: 'offline', phase: 'idle' });
      };
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      this.cleanup.push(() => window.removeEventListener('online', onOnline));
      this.cleanup.push(() => window.removeEventListener('offline', onOffline));
    }
    if (this.pollIntervalMs > 0) {
      this.pollTimer = setInterval(() => {
        if (this.status.phase === 'idle') void this.syncNow();
      }, this.pollIntervalMs);
    }
    await this.syncNow();
  }

  stop(): void {
    this.generation++;
    this.clearRetry();
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
  }

  /** Demo switch: behave as if the device had no network, without DevTools. */
  setForcedOffline(value: boolean): void {
    this.setStatus({ forcedOffline: value, connectivity: value ? 'offline' : this.status.connectivity });
    if (value) {
      this.clearRetry();
      this.setStatus({ phase: 'idle' });
    } else {
      this.setStatus({ consecutiveFailures: 0 });
      void this.syncNow();
    }
  }

  private online(): boolean {
    return this.isBrowserOnline() && !this.status.forcedOffline;
  }

  private clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.setStatus({ nextRetryAt: null });
  }

  /** Called by the UI after a local change: sync soon if we can. */
  notifyLocalChange(): void {
    if (this.status.phase === 'waiting_retry') return; // the scheduled retry will pick it up
    void this.syncNow();
  }

  /** "Sync now": skip any backoff wait and try immediately. */
  async retryNow(): Promise<void> {
    this.clearRetry();
    this.setStatus({ consecutiveFailures: 0 });
    await this.syncNow();
  }

  /** Run a sync. Calls made while one is running share it, and one more run is queued. */
  syncNow(): Promise<void> {
    if (this.running) {
      this.rerunRequested = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.rerunRequested = false;
          await this.runOnce();
        } while (this.rerunRequested && this.status.phase === 'idle' && this.online());
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  // --- core ---------------------------------------------------------------

  private async runOnce(): Promise<void> {
    if (!this.online()) {
      this.setStatus({ connectivity: 'offline', phase: 'idle' });
      return;
    }
    this.clearRetry();
    this.setStatus({ phase: 'syncing' });

    try {
      for (let i = 0; i < MAX_BATCHES_PER_RUN; i++) {
        const batch = await this.takeBatch();
        // The first round always calls the server, even with nothing queued, to pull changes.
        if (i > 0 && batch.length === 0) break;
        const cursor = await this.db.getMeta<number>('last_pulled_seq', 0);
        let res: SyncResponse;
        try {
          res = await this.api.sync({
            client_id: this.clientId,
            user_name: this.getUserName(),
            last_pulled_seq: cursor,
            ops: batch.map(({ op_id, type, entity_id, base_version, payload }) => ({ op_id, type, entity_id, base_version, payload })),
          });
        } catch (err) {
          await this.returnBatch(batch, err);
          throw err;
        }
        await this.applyResponse(batch, res);
        if (batch.length === 0) break;
      }
      const t = this.now();
      await this.db.setMeta('last_synced_at', t);
      this.setStatus({ connectivity: 'online', phase: 'idle', lastSyncedAt: t, lastError: null, consecutiveFailures: 0 });
    } catch (err) {
      this.handleFailure(err);
    }
  }

  private handleFailure(err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (!isTransient(err)) {
      // The server understood us and said no. Retrying won't help; the ops are marked failed.
      this.setStatus({ connectivity: 'online', phase: 'idle', lastError: message });
      return;
    }
    const failures = this.status.consecutiveFailures + 1;
    const delay = backoffDelay(failures, this.random);
    const networkDown = err instanceof ApiError && (err.kind === 'network' || err.kind === 'timeout');
    this.setStatus({
      connectivity: networkDown ? 'offline' : 'online',
      phase: 'waiting_retry',
      lastError: message,
      consecutiveFailures: failures,
      nextRetryAt: this.now() + delay,
    });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.setStatus({ phase: 'idle', nextRetryAt: null });
      void this.syncNow();
    }, delay);
  }

  /** Pick the next ops to send and mark them 'sending', in one transaction. */
  private async takeBatch(): Promise<OutboxItem[]> {
    return this.db.transaction('rw', this.db.outbox, async () => {
      const all = await this.db.outbox.orderBy('seq').toArray();
      const blocked = new Set(all.filter((i) => i.status === 'conflict' || i.status === 'failed' || i.status === 'sending').map((i) => i.entity_id));
      const picked: OutboxItem[] = [];
      const seen = new Set<string>();
      for (const item of all) {
        if (picked.length >= this.batchSize) break;
        if (item.status !== 'queued' || blocked.has(item.entity_id)) continue;
        if (seen.has(item.entity_id)) continue; // one op per record per request
        seen.add(item.entity_id);
        picked.push(item);
      }
      for (const item of picked) await this.db.outbox.update(item.seq!, { status: 'sending' });
      return picked;
    });
  }

  /** The request failed: put the ops back, unchanged apart from the attempt count. */
  private async returnBatch(batch: OutboxItem[], err: unknown) {
    const transient = isTransient(err);
    const message = err instanceof Error ? err.message : String(err);
    await this.db.transaction('rw', this.db.outbox, this.db.inspections, async () => {
      for (const item of batch) {
        await this.db.outbox.update(item.seq!, {
          status: transient ? 'queued' : 'failed',
          attempts: item.attempts + 1,
          last_error: message,
        });
        if (!transient) {
          await this.db.inspections.update(item.entity_id, { sync_state: 'error', sync_message: `The server refused this change: ${message}` });
        }
      }
    });
  }

  private async applyResponse(batch: OutboxItem[], res: SyncResponse) {
    const db = this.db;
    await db.transaction('rw', db.outbox, db.inspections, db.meta, async () => {
      const byOpId = new Map(res.results.map((r) => [r.op_id, r]));
      for (const item of batch) {
        const result = byOpId.get(item.op_id);
        if (!result) {
          // No answer for this op (should not happen): send it again next time.
          await db.outbox.update(item.seq!, { status: 'queued', attempts: item.attempts + 1 });
          continue;
        }
        if (result.status === 'applied') await this.onApplied(item, result);
        else if (result.status === 'conflict') await this.onConflict(item, result);
        else await this.onRejected(item, result);
      }
      await this.applyServerChanges(res.changes);
      await db.setMeta('last_pulled_seq', res.server_seq);
    });
  }

  private async onApplied(item: OutboxItem, result: OpResult) {
    const db = this.db;
    const server = result.server_record ?? null;
    await db.outbox.delete(item.seq!);

    // Later queued edits to this record were based on the version THIS op started
    // from. Now that the server has moved to the new version because of us, move them too.
    if (server) {
      const base = item.base_version ?? 0;
      await db.outbox
        .where('entity_id')
        .equals(item.entity_id)
        .filter((o) => o.status === 'queued' && o.type !== 'create' && o.base_version === base)
        .modify({ base_version: server.version });
    }

    const remaining = await db.outbox.where('entity_id').equals(item.entity_id).count();
    const local = await db.inspections.get(item.entity_id);

    if (item.type === 'delete' || server?.deleted) {
      if (remaining === 0) await db.inspections.delete(item.entity_id);
      return;
    }
    if (!local || !server) return;
    if (remaining === 0) {
      await db.inspections.put(fromServer(server));
    } else {
      // More local edits are still queued: keep the local values, record the new base version.
      await db.inspections.update(item.entity_id, { version: server.version });
    }
  }

  private async onConflict(item: OutboxItem, result: OpResult) {
    await this.db.outbox.update(item.seq!, { status: 'conflict', last_error: result.message ?? 'Conflict' });
    await this.db.inspections.update(item.entity_id, {
      sync_state: 'conflict',
      sync_message: result.message ?? 'Someone else changed this inspection.',
      conflict_server: result.server_record ?? null,
    });
  }

  private async onRejected(item: OutboxItem, result: OpResult) {
    await this.db.outbox.update(item.seq!, { status: 'failed', last_error: result.message ?? 'Rejected' });
    await this.db.inspections.update(item.entity_id, {
      sync_state: 'error',
      sync_message: result.message ?? 'The server could not accept this change.',
    });
  }

  /** Apply changes made elsewhere, without overwriting records that have unsynced local edits. */
  private async applyServerChanges(changes: ServerInspection[]) {
    const db = this.db;
    for (const change of changes) {
      const pending = await db.outbox.where('entity_id').equals(change.id).count();
      if (pending > 0) continue; // local edits win for now; a conflict will show if they clash
      if (change.deleted) {
        await db.inspections.delete(change.id);
        continue;
      }
      const local = await db.inspections.get(change.id);
      if (local && local.version > change.version) continue; // never move backwards
      await db.inspections.put(fromServer(change));
    }
  }
}

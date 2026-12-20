/**
 * In-memory stand-in for the FastAPI /sync endpoint, with the same rules
 * (idempotency ledger, version checks, seq cursor) plus failure injection.
 * It lets the engine tests exercise the full protocol without a network.
 */
import { ApiError, type SyncApi } from '../sync/api';
import type { InspectionFields, OpResult, ServerInspection, SyncRequest, SyncResponse } from '../types';

type Failure = { kind: 'network' } | { kind: 'timeout' } | { kind: 'http'; status: number } | { kind: 'lose-response' };

export class FakeServer implements SyncApi {
  records = new Map<string, ServerInspection>();
  processed = new Map<string, OpResult>();
  seq = 0;
  /** Every op this server has received, including replays and failed requests. */
  received: SyncRequest['ops'] = [];
  calls = 0;
  private failures: Failure[] = [];
  /** Runs while a request is "in flight", before the server answers. */
  onRequest?: (req: SyncRequest) => Promise<void> | void;

  failNext(f: Failure) {
    this.failures.push(f);
  }

  /** Someone else edits a record on the server. */
  externalEdit(id: string, changes: Partial<InspectionFields> & { deleted?: boolean }) {
    const r = this.records.get(id)!;
    this.records.set(id, { ...r, ...changes, version: r.version + 1, seq: ++this.seq, updated_by: 'office', updated_by_name: 'Office' });
  }

  async sync(req: SyncRequest): Promise<SyncResponse> {
    this.calls++;
    this.received.push(...req.ops);
    await this.onRequest?.(req);
    const failure = this.failures.shift();
    if (failure?.kind === 'network') throw new ApiError("Can't reach the server.", 'network');
    if (failure?.kind === 'timeout') throw new ApiError('The server took too long to respond.', 'timeout');
    if (failure?.kind === 'http') throw new ApiError(`HTTP ${failure.status}`, failure.status >= 500 ? 'server' : 'client', failure.status);

    const results = req.ops.map((op) => {
      const prior = this.processed.get(op.op_id);
      if (prior) return { ...prior, replayed: true };
      const result = this.apply(req.client_id, req.user_name ?? '', op);
      this.processed.set(op.op_id, result);
      return result;
    });
    const changes = [...this.records.values()].filter((r) => r.seq > req.last_pulled_seq).sort((a, b) => a.seq - b.seq);
    const response = { results, changes, server_seq: this.seq };

    if (failure?.kind === 'lose-response') throw new ApiError('Simulated lost response (changes were saved)', 'server', 503);
    return structuredClone(response);
  }

  private apply(clientId: string, userName: string, op: SyncRequest['ops'][number]): OpResult {
    const rec = this.records.get(op.entity_id);
    const res = (status: OpResult['status'], message: string | null, r?: ServerInspection): OpResult => ({
      op_id: op.op_id,
      status,
      message,
      server_record: r ? { ...r } : null,
      replayed: false,
    });

    if (op.type === 'create') {
      if (rec) return res('conflict', 'An inspection with this ID already exists on the server.', rec);
      if (!op.payload.site_name?.trim()) return res('rejected', 'Invalid data - site_name: required');
      const created: ServerInspection = {
        id: op.entity_id,
        site_name: op.payload.site_name,
        inspector: op.payload.inspector ?? '',
        status: op.payload.status ?? 'pending',
        notes: op.payload.notes ?? '',
        deleted: false,
        version: 1,
        seq: ++this.seq,
        updated_at: new Date().toISOString(),
        updated_by: clientId,
        updated_by_name: userName,
      };
      this.records.set(created.id, created);
      return res('applied', null, created);
    }
    if (!rec) return res('rejected', 'This inspection does not exist on the server.');
    if (op.type === 'delete' && rec.deleted) return res('applied', null, rec);
    if (rec.deleted) return res('conflict', 'This inspection was deleted on the server.', rec);
    if (op.base_version !== rec.version) return res('conflict', 'This inspection was changed by someone else since you last synced.', rec);

    const next: ServerInspection = {
      ...rec,
      ...(op.type === 'update' ? op.payload : { deleted: true }),
      version: rec.version + 1,
      seq: ++this.seq,
      updated_by: clientId,
      updated_by_name: userName,
    };
    this.records.set(next.id, next);
    return res('applied', null, next);
  }
}

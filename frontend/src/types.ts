export type InspectionStatus = 'pending' | 'passed' | 'failed' | 'needs_followup';

export interface InspectionFields {
  site_name: string;
  inspector: string;
  status: InspectionStatus;
  notes: string;
}

/** A record as the server returns it. */
export interface ServerInspection extends InspectionFields {
  id: string;
  deleted: boolean;
  version: number;
  seq: number;
  updated_at: string;
  /** Device (client_id) that made the last change. */
  updated_by: string;
  /** Inspector name that device declared (no login, attribution only). */
  updated_by_name?: string;
}

export type SyncState = 'synced' | 'pending' | 'conflict' | 'error';

/** A record as stored on the device. */
export interface LocalInspection extends InspectionFields {
  id: string;
  /** Deleted on this device; hidden from the UI until the delete has synced. */
  deleted: boolean;
  /** Last server version this device knows about. 0 = not on the server yet. */
  version: number;
  updated_at: string;
  updated_by?: string;
  updated_by_name?: string;
  sync_state: SyncState;
  /** User-facing explanation for 'conflict' or 'error'. */
  sync_message?: string;
  /** Server copy at the time a conflict was detected. */
  conflict_server?: ServerInspection | null;
}

export type OpType = 'create' | 'update' | 'delete';
export type OutboxStatus = 'queued' | 'sending' | 'conflict' | 'failed';

/** One queued change waiting to be sent to the server. */
export interface OutboxItem {
  seq?: number;
  /** Idempotency key. Never changes once the op may have reached the server. */
  op_id: string;
  type: OpType;
  entity_id: string;
  base_version: number | null;
  payload: Partial<InspectionFields>;
  created_at: string;
  attempts: number;
  status: OutboxStatus;
  last_error?: string;
}

export interface SyncOpWire {
  op_id: string;
  type: OpType;
  entity_id: string;
  base_version: number | null;
  payload: Partial<InspectionFields>;
}

export interface SyncRequest {
  client_id: string;
  /** Inspector's display name on this device. */
  user_name?: string;
  last_pulled_seq: number;
  ops: SyncOpWire[];
}

export interface OpResult {
  op_id: string;
  status: 'applied' | 'conflict' | 'rejected';
  message?: string | null;
  server_record?: ServerInspection | null;
  replayed: boolean;
}

export interface SyncResponse {
  results: OpResult[];
  changes: ServerInspection[];
  server_seq: number;
}

export const STATUS_LABELS: Record<InspectionStatus, string> = {
  pending: 'Pending',
  passed: 'Passed',
  failed: 'Failed',
  needs_followup: 'Needs follow-up',
};

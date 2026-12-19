import Dexie, { type Table } from 'dexie';
import type { LocalInspection, OutboxItem } from './types';

export interface MetaRow {
  key: string;
  value: unknown;
}

/**
 * IndexedDB storage, through Dexie.
 *
 * - inspections: the device's copy of every record (last synced data plus local edits)
 * - outbox:      queued operations, sent to the server in order
 * - meta:        sync cursor, client id
 */
export class InspectionDB extends Dexie {
  inspections!: Table<LocalInspection, string>;
  outbox!: Table<OutboxItem, number>;
  meta!: Table<MetaRow, string>;

  constructor(name = 'field-inspections') {
    super(name);
    this.version(1).stores({
      inspections: 'id, updated_at, sync_state',
      outbox: '++seq, &op_id, entity_id, status',
      meta: 'key',
    });
  }

  async getMeta<T>(key: string, fallback: T): Promise<T> {
    const row = await this.meta.get(key);
    return row === undefined ? fallback : (row.value as T);
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.meta.put({ key, value });
  }
}

export const db = new InspectionDB();

export function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Fallback for non-secure contexts (e.g. testing on a phone over plain http on the LAN).
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export const nowIso = () => new Date().toISOString();

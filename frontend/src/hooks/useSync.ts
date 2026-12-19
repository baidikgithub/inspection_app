import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { db } from '../db';
import type { QueueCounts } from '../sync/messages';
import { engine } from '../sync/instance';

export function useSyncStatus() {
  return useSyncExternalStore(engine.subscribe, engine.getStatus);
}

export function useQueueCounts(): QueueCounts {
  return (
    useLiveQuery(async () => {
      const items = await db.outbox.toArray();
      return {
        pending: items.filter((i) => i.status === 'queued' || i.status === 'sending').length,
        conflicts: new Set(items.filter((i) => i.status === 'conflict').map((i) => i.entity_id)).size,
        failed: new Set(items.filter((i) => i.status === 'failed').map((i) => i.entity_id)).size,
      };
    }, []) ?? { pending: 0, conflicts: 0, failed: 0 }
  );
}

/** Re-render every second so countdowns and "x min ago" stay current. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

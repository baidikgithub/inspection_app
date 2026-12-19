/**
 * Turn sync state into plain-language messages for people in the field.
 * No HTTP codes and no jargon: say what happened, whether their work is safe,
 * and what (if anything) they need to do.
 */
import type { SyncStatus } from './engine';

export type Tone = 'ok' | 'info' | 'warn' | 'error' | 'offline';

export interface BannerMessage {
  tone: Tone;
  title: string;
  detail: string;
}

export interface QueueCounts {
  pending: number;
  conflicts: number;
  failed: number;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function relativeTime(ts: number | null, now = Date.now()): string {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ts).toLocaleDateString();
}

export function bannerMessage(status: SyncStatus, counts: QueueCounts, now = Date.now()): BannerMessage {
  const { pending, conflicts, failed } = counts;
  const changes = plural(pending, 'change');

  if (conflicts > 0) {
    return {
      tone: 'warn',
      title: `${plural(conflicts, 'inspection needs', 'inspections need')} your attention`,
      detail: 'Someone else changed it while you were working. Open it to choose which version to keep.',
    };
  }
  if (failed > 0) {
    return {
      tone: 'error',
      title: `${plural(failed, 'change')} couldn't be saved to the server`,
      detail: 'Your data is still on this device. Open the inspection marked "Not saved" to fix or discard it.',
    };
  }
  if (status.connectivity === 'offline') {
    return {
      tone: 'offline',
      title: status.forcedOffline ? 'Offline mode (simulated)' : "You're offline",
      detail:
        pending > 0
          ? `Your work is saved on this device. ${changes} will sync automatically when you're back online.`
          : 'You can keep working. Everything you save stays on this device until the connection returns.',
    };
  }
  if (status.phase === 'syncing') {
    return { tone: 'info', title: pending > 0 ? `Syncing ${changes}…` : 'Checking for updates…', detail: 'You can keep working while this happens.' };
  }
  if (status.phase === 'waiting_retry') {
    const secs = status.nextRetryAt ? Math.max(1, Math.ceil((status.nextRetryAt - now) / 1000)) : null;
    return {
      tone: 'warn',
      title: 'The server is having trouble',
      detail: `${pending > 0 ? `Your ${changes} ${pending === 1 ? 'is' : 'are'} safe on this device. ` : ''}Trying again${secs ? ` in ${secs}s` : ' shortly'}.`,
    };
  }
  if (pending > 0) {
    return { tone: 'info', title: `${changes} waiting to sync`, detail: 'They will be sent in a moment.' };
  }
  return { tone: 'ok', title: 'All changes synced', detail: `Last synced ${relativeTime(status.lastSyncedAt, now)}.` };
}

export const SYNC_BADGES = {
  synced: { label: 'Synced', tone: 'ok' },
  pending: { label: 'Waiting to sync', tone: 'info' },
  conflict: { label: 'Needs review', tone: 'warn' },
  error: { label: 'Not saved', tone: 'error' },
} as const;

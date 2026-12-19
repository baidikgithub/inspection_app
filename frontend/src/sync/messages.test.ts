import { describe, expect, it } from 'vitest';
import type { SyncStatus } from './engine';
import { bannerMessage } from './messages';

const base: SyncStatus = {
  connectivity: 'online',
  phase: 'idle',
  lastSyncedAt: 1000,
  lastError: null,
  nextRetryAt: null,
  consecutiveFailures: 0,
  forcedOffline: false,
};
const none = { pending: 0, conflicts: 0, failed: 0 };

describe('bannerMessage', () => {
  it('reassures the user that offline work is saved', () => {
    const m = bannerMessage({ ...base, connectivity: 'offline' }, { ...none, pending: 3 });
    expect(m.tone).toBe('offline');
    expect(m.title).toBe("You're offline");
    expect(m.detail).toContain('saved on this device');
    expect(m.detail).toContain('3 changes');
  });

  it('shows a countdown while waiting to retry', () => {
    const m = bannerMessage({ ...base, phase: 'waiting_retry', nextRetryAt: 10_000 }, { ...none, pending: 1 }, 2_000);
    expect(m.detail).toBe('Your 1 change is safe on this device. Trying again in 8s.');
  });

  it('puts conflicts first, since they need action', () => {
    const m = bannerMessage({ ...base, connectivity: 'offline' }, { pending: 2, conflicts: 1, failed: 1 });
    expect(m.tone).toBe('warn');
    expect(m.title).toBe('1 inspection needs your attention');
  });

  it('confirms when everything is synced', () => {
    const m = bannerMessage(base, none, 1000 + 5 * 60_000);
    expect(m).toMatchObject({ tone: 'ok', title: 'All changes synced', detail: 'Last synced 5 min ago.' });
  });

  it('never shows raw HTTP codes', () => {
    const m = bannerMessage({ ...base, phase: 'waiting_retry', lastError: 'HTTP 503', nextRetryAt: 5000 }, none, 0);
    expect(`${m.title} ${m.detail}`).not.toMatch(/\d{3}|HTTP/);
  });
});

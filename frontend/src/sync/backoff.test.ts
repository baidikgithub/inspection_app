import { describe, expect, it } from 'vitest';
import { backoffDelay } from './backoff';

describe('backoffDelay', () => {
  it('doubles the window on each attempt', () => {
    const max = (n: number) => backoffDelay(n, () => 1);
    expect([1, 2, 3, 4, 5].map(max)).toEqual([1000, 2000, 4000, 8000, 16000]);
  });

  it('applies jitter between half and all of the window', () => {
    expect(backoffDelay(3, () => 0)).toBe(2000);
    expect(backoffDelay(3, () => 0.5)).toBe(3000);
    expect(backoffDelay(3, () => 1)).toBe(4000);
  });

  it('is capped at the maximum', () => {
    expect(backoffDelay(30, () => 1)).toBe(60000);
    expect(backoffDelay(30, () => 0)).toBe(30000);
  });

  it('treats attempt 0 or below as the first attempt', () => {
    expect(backoffDelay(0, () => 1)).toBe(1000);
  });
});

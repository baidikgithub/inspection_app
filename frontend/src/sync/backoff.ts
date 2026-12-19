/**
 * Exponential backoff with "equal jitter": the delay is between half and all
 * of the exponential cap. Jitter stops a fleet of devices that came back
 * online at the same moment from hitting the server in lockstep.
 *
 * attempt 1 -> 0.5-1s, 2 -> 1-2s, 3 -> 2-4s ... capped at maxMs.
 */
export function backoffDelay(attempt: number, random: () => number = Math.random, baseMs = 1000, maxMs = 60_000): number {
  const n = Math.max(1, attempt);
  const cap = Math.min(maxMs, baseMs * 2 ** (n - 1));
  return Math.round(cap / 2 + random() * (cap / 2));
}

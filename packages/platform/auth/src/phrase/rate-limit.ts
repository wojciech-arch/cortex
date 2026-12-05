export interface FailureLimiter {
  isBlocked(key: string, now: number): boolean;
  fail(key: string, now: number): void;
  reset(key: string): void;
  size(): number;
}

export function createFailureLimiter(max: number, windowMs: number): FailureLimiter {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;
  const live = (times: readonly number[], now: number) => times.filter((t) => now - t < windowMs);
  // Keys of clients that never come back are only reachable through a sweep; one per window bounds the map to one window of traffic.
  const sweep = (now: number) => {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [key, times] of hits) if (live(times, now).length === 0) hits.delete(key);
  };
  const recent = (key: string, now: number) => {
    sweep(now);
    const times = live(hits.get(key) ?? [], now);
    if (times.length === 0) hits.delete(key);
    else hits.set(key, times);
    return times;
  };
  return {
    isBlocked: (key, now) => recent(key, now).length >= max,
    fail: (key, now) => void hits.set(key, [...recent(key, now), now]),
    reset: (key) => void hits.delete(key),
    size: () => hits.size,
  };
}

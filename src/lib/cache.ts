// Tiny in-memory TTL cache with stale-on-error fallback.
// Per server process — enough to keep us under upstream rate limits.

interface Entry<T> {
  value: T;
  expires: number;
}

const store = new Map<string, Entry<unknown>>();

// Answers that are still on their way. Whoever wants the same thing waits for them. A
// provider that never answers must not block a key for good, so this ends after a while.
const loading = new Map<string, { since: number; answer: Promise<unknown> }>();
const JOIN_MS = 30_000;

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key) as Entry<T> | undefined;
  const now = Date.now();
  if (hit && hit.expires > now) return hit.value;
  try {
    const running = loading.get(key);
    if (running && now - running.since < JOIN_MS) return (await running.answer) as T;

    const answer = load();
    loading.set(key, { since: now, answer });
    try {
      const value = await answer;
      store.set(key, { value, expires: now + ttlMs });
      return value;
    } finally {
      if (loading.get(key)?.answer === answer) loading.delete(key);
    }
  } catch (e) {
    // serve stale data (up to 30 min old) rather than failing
    if (hit && hit.expires > now - 30 * 60_000) return hit.value;
    throw e;
  }
}

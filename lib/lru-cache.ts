/**
 * A small in-memory LRU cache with a time-to-live per entry, pure (time is
 * injectable): at most `maxEntries` keys, the least recently used dropped
 * first; an entry older than its TTL reads as missing. `set` can give an entry
 * its own TTL (e.g. a fallback answer that should be retried sooner).
 *
 * Used by the Spotify search route (server, per instance) and the search box
 * (`lib/search-cache.ts`, per tab). Key export: `TtlCache`.
 */

interface Entry<V> {
  value: V;
  expires: number;
}

export class TtlCache<K, V> {
  private readonly entries = new Map<K, Entry<V>>();

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now
  ) {}

  /** The live value for `key` (and marks it recently used), or undefined. */
  get(key: K): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= this.now()) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: K, value: V, ttlMs = this.ttlMs): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: this.now() + ttlMs });
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.maxEntries) break;
      this.entries.delete(oldest);
    }
  }

  /** Live entries, most recently used last (doesn't touch recency). */
  *live(): IterableIterator<[K, V]> {
    const now = this.now();
    for (const [key, entry] of this.entries) if (entry.expires > now) yield [key, entry.value];
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}

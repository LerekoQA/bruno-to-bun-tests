type Entry<V> = {
  value: V;
  expiresAt: number | null; // epoch ms; null = never expires
};

export class TTLMap<K, V> {
  private store = new Map<K, Entry<V>>();

  /**
   * @param defaultTtlMs Applied when `set` is called without an explicit ttl. `null` = no default expiry.
   */
  constructor(private defaultTtlMs: number | null = null) {}

  /**
   * Pass `ttlMs = null` to explicitly store with no expiry, overriding any default.
   */
  set(key: K, value: V, ttlMs: number | null | undefined = undefined): this {
    const ttl = ttlMs === undefined ? this.defaultTtlMs : ttlMs;
    const expiresAt = ttl == null ? null : Date.now() + ttl;
    this.store.set(key, { value, expiresAt });
    return this;
  }

  get(key: K): V | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }

    if (this.isExpired(entry)) {
      this.store.delete(key);
      return undefined;
    }

    return entry.value;
  }

  has(key: K): boolean {
    const entry = this.store.get(key);

    if (!entry) {
      return false;
    }

    if (this.isExpired(entry)) {
      this.store.delete(key);
      return false;
    }

    return true;
  }

  delete(key: K): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  /**
   * Remaining ms until expiry, `null` if no expiry, `undefined` if missing/expired.
   */
  getRemainingTtl(key: K): number | null | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      return undefined;
    }

    if (this.isExpired(entry)) {
      this.store.delete(key);
      return undefined;
    }

    return entry.expiresAt === null ? null : entry.expiresAt - Date.now();
  }

  /** Approximate — may include not-yet-pruned expired entries. Call `prune()` first for an exact count. */
  get size(): number {
    return this.store.size;
  }

  /** Eagerly remove all expired entries. Returns count removed. */
  prune(): number {
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (this.isExpired(entry)) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  *keys(): IterableIterator<K> {
    for (const [key, entry] of this.store) {
      if (this.isExpired(entry)) {
        this.store.delete(key);
        continue;
      }
      yield key;
    }
  }

  *values(): IterableIterator<V> {
    for (const [key, entry] of this.store) {
      if (this.isExpired(entry)) {
        this.store.delete(key);
        continue;
      }

      yield entry.value;
    }
  }

  *entries(): IterableIterator<[K, V]> {
    for (const [key, entry] of this.store) {
      if (this.isExpired(entry)) {
        this.store.delete(key);
        continue;
      }

      yield [key, entry.value];
    }
  }

  [Symbol.iterator](): IterableIterator<[K, V]> {
    return this.entries();
  }

  private isExpired(entry: Entry<V>): boolean {
    return entry.expiresAt !== null && entry.expiresAt <= Date.now();
  }
}

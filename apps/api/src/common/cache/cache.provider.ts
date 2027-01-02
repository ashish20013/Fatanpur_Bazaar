import { LRUCache } from 'lru-cache';
import { Log } from '../logger';

/** ICacheProvider — in-process LRU today; a Redis implementation can drop in on a VPS. */
export interface ICacheProvider {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs: number): void;
  del(key: string): void;
  delPrefix(prefix: string): void;
  wrap<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T>;
}

export const CACHE = Symbol('CACHE');

/** What a page needs to be drawn; nobody's rights depend on it. Only these may be answered from an old copy. */
const PUBLIC_KEYS = /^(catalog|content|sa|settings):/;
const OLD_COPY_MS = 24 * 3600_000;

export class LruCacheProvider implements ICacheProvider {
  private readonly lru = new LRUCache<string, { v: unknown }>({ max: 5000, ttlAutopurge: false });
  private readonly inflight = new Map<string, Promise<unknown>>();
  /** The last good answer for a public key, for the minutes in which the database does not answer (C269). */
  private readonly lastGood = new LRUCache<string, { v: unknown }>({ max: 300, ttl: OLD_COPY_MS });

  get<T>(key: string): T | undefined {
    return this.lru.get(key)?.v as T | undefined;
  }
  set<T>(key: string, value: T, ttlMs: number): void {
    this.lru.set(key, { v: value }, { ttl: ttlMs });
  }
  del(key: string): void {
    this.lru.delete(key);
    this.inflight.delete(key);
  }
  delPrefix(prefix: string): void {
    for (const k of this.lru.keys()) if (k.startsWith(prefix)) this.lru.delete(k);
    for (const k of this.inflight.keys()) if (k.startsWith(prefix)) this.inflight.delete(k);
  }
  /**
   * Single-flight: concurrent misses for the same key share one loader call. A key dropped while it is being read is not
   * filled with what was read before the change.
   */
  async wrap<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
    const hit = this.lru.get(key);
    if (hit) return hit.v as T;
    const pending = this.inflight.get(key);
    if (pending) return pending as Promise<T>;
    const p: Promise<T> = fn()
      .then((v) => {
        if (this.inflight.get(key) === p) {
          this.set(key, v, ttlMs);
          if (PUBLIC_KEYS.test(key)) this.lastGood.set(key, { v });
        }
        return v;
      })
      .catch((e: unknown) => {
        const old = this.lastGood.get(key);
        if (!old) throw e;
        Log.warn('cache.old_copy_used', { key, err: String(e) });
        return old.v as T;
      })
      .finally(() => {
        if (this.inflight.get(key) === p) this.inflight.delete(key);
      });
    this.inflight.set(key, p);
    return p;
  }
}

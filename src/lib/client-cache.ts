import { featureFlags } from "@/lib/feature-flags";

interface CacheRecord<T> {
  data: T;
  storedAt: number;
  ttlMs: number;
}

const memoryCache = new Map<string, CacheRecord<unknown>>();
const STORAGE_PREFIX = "expedicao-cache:";

export function readClientCache<T>(key: string): { data: T; isStale: boolean } | null {
  if (!featureFlags.enableClientSwrCache) return null;

  const now = Date.now();
  const inMemory = memoryCache.get(key) as CacheRecord<T> | undefined;
  if (inMemory) {
    return {
      data: inMemory.data,
      isStale: now - inMemory.storedAt > inMemory.ttlMs,
    };
  }

  if (typeof window !== "undefined") {
    try {
      const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheRecord<T>;
        if (parsed && typeof parsed.storedAt === "number") {
          memoryCache.set(key, parsed);
          return {
            data: parsed.data,
            isStale: now - parsed.storedAt > parsed.ttlMs,
          };
        }
      }
    } catch {
      // Ignore storage quota or private-mode restrictions.
    }
  }

  return null;
}

export function writeClientCache<T>(key: string, data: T, ttlMs = 30_000) {
  if (!featureFlags.enableClientSwrCache) return;

  const record: CacheRecord<T> = {
    data,
    storedAt: Date.now(),
    ttlMs,
  };
  memoryCache.set(key, record);

  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }
}

export function invalidateClientCache(prefix: string) {
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) memoryCache.delete(key);
  }
  if (typeof window !== "undefined") {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const key = window.sessionStorage.key(i);
        if (key?.startsWith(`${STORAGE_PREFIX}${prefix}`)) toRemove.push(key);
      }
      toRemove.forEach((key) => window.sessionStorage.removeItem(key));
    } catch {
      // Ignore storage errors.
    }
  }
}

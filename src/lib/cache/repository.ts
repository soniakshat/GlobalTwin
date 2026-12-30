import type { ComparisonResult } from '@/types/global-twin';

/**
 * Repository contract for caching Global Twin comparison results.
 * Swap InMemoryComparisonRepository for SupabaseComparisonRepository
 * (or Redis/Postgres) without changing any API route or UI code.
 */
export interface ComparisonCacheRepository {
  get(key: string): Promise<ComparisonResult | null>;
  set(key: string, value: ComparisonResult, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
  size(): Promise<number>;
}

interface CacheEntry {
  value: ComparisonResult;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MAX_CACHE_ENTRIES = 500;

function slugifyPart(input?: string | null): string {
  return (input ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Deterministic cache key scoped by brand + skuOrBarcode
 * (falls back to productName when barcode/SKU is missing).
 */
export function buildCacheKey(
  brand: string,
  skuOrBarcode?: string | null,
  productName?: string | null
): string {
  const brandSlug = slugifyPart(brand) || 'unknown-brand';
  const idSlug = slugifyPart(skuOrBarcode) || slugifyPart(productName) || 'generic';
  return `${brandSlug}::${idSlug}`;
}

/**
 * Global-scoped Map ensures the in-memory cache survives Next.js dev HMR reloads.
 */
const globalCacheStore = globalThis as typeof globalThis & {
  __globalTwinCacheMap?: Map<string, CacheEntry>;
};

function getBackingMap(): Map<string, CacheEntry> {
  if (!globalCacheStore.__globalTwinCacheMap) {
    globalCacheStore.__globalTwinCacheMap = new Map<string, CacheEntry>();
  }
  return globalCacheStore.__globalTwinCacheMap;
}

export class InMemoryComparisonRepository implements ComparisonCacheRepository {
  private readonly store: Map<string, CacheEntry>;

  constructor() {
    this.store = getBackingMap();
  }

  async get(key: string): Promise<ComparisonResult | null> {
    const entry = this.store.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }

    // Refresh LRU order on cache hit
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  async set(
    key: string,
    value: ComparisonResult,
    ttlMs: number = DEFAULT_TTL_MS
  ): Promise<void> {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    const now = Date.now();
    // Evict expired entries first if approaching limit
    if (this.store.size >= MAX_CACHE_ENTRIES) {
      for (const [k, entry] of this.store.entries()) {
        if (now > entry.expiresAt) {
          this.store.delete(k);
        }
      }
    }
    // Evict least-recently-used entries if still full
    while (this.store.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.store.keys().next().value;
      if (!oldestKey) break;
      this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: now + ttlMs,
    });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async size(): Promise<number> {
    const now = Date.now();
    for (const [k, entry] of this.store.entries()) {
      if (now > entry.expiresAt) {
        this.store.delete(k);
      }
    }
    return this.store.size;
  }
}

/*
 * ---------------------------------------------------------------------------
 * Production Upgrade Template: Supabase / Postgres Adapter
 * ---------------------------------------------------------------------------
 * 1. Create table in Supabase SQL Editor:
 *
 *    CREATE TABLE IF NOT EXISTS global_twin_comparisons (
 *      cache_key TEXT PRIMARY KEY,
 *      brand TEXT NOT NULL,
 *      sku_or_barcode TEXT,
 *      category TEXT NOT NULL,
 *      result JSONB NOT NULL,
 *      expires_at TIMESTAMPTZ NOT NULL,
 *      updated_at TIMESTAMPTZ DEFAULT NOW()
 *    );
 *    CREATE INDEX IF NOT EXISTS idx_gt_comparisons_brand_sku
 *      ON global_twin_comparisons (brand, sku_or_barcode);
 *
 * 2. Install `@supabase/supabase-js` and uncomment:
 *
 *    import { createClient, type SupabaseClient } from '@supabase/supabase-js';
 *
 *    export class SupabaseComparisonRepository implements ComparisonCacheRepository {
 *      private client: SupabaseClient;
 *      constructor() {
 *        this.client = createClient(
 *          process.env.SUPABASE_URL!,
 *          process.env.SUPABASE_SERVICE_ROLE_KEY!
 *        );
 *      }
 *      async get(key: string): Promise<ComparisonResult | null> {
 *        const { data } = await this.client
 *          .from('global_twin_comparisons')
 *          .select('result, expires_at')
 *          .eq('cache_key', key)
 *          .gt('expires_at', new Date().toISOString())
 *          .maybeSingle();
 *        return (data?.result as ComparisonResult) ?? null;
 *      }
 *      async set(key: string, value: ComparisonResult, ttlMs = DEFAULT_TTL_MS): Promise<void> {
 *        await this.client.from('global_twin_comparisons').upsert({
 *          cache_key: key,
 *          brand: value.extracted.brand,
 *          sku_or_barcode: value.extracted.skuOrBarcode,
 *          category: value.extracted.category,
 *          result: value,
 *          expires_at: new Date(Date.now() + ttlMs).toISOString(),
 *          updated_at: new Date().toISOString(),
 *        });
 *      }
 *      async delete(key: string): Promise<void> {
 *        await this.client.from('global_twin_comparisons').delete().eq('cache_key', key);
 *      }
 *      async size(): Promise<number> {
 *        const { count } = await this.client
 *          .from('global_twin_comparisons')
 *          .select('*', { count: 'exact', head: true });
 *        return count ?? 0;
 *      }
 *    }
 * ---------------------------------------------------------------------------
 */

let singletonRepository: ComparisonCacheRepository | null = null;

export function getCacheRepository(): ComparisonCacheRepository {
  if (!singletonRepository) {
    // Switch here when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are wired up.
    singletonRepository = new InMemoryComparisonRepository();
  }
  return singletonRepository;
}

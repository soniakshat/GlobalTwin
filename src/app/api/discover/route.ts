import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { callGeminiJson, GeminiServiceError } from '@/lib/services/gemini';
import type { ProductCategory } from '@/types/global-twin';

export const runtime = 'nodejs';

type DiscoverCategory = Exclude<ProductCategory, 'other'>;

export interface DiscoverGemItem {
  id: string;
  brand: string;
  productName: string;
  category: DiscoverCategory;
  brandTag: string;
  globalCounterpart: string;
  whyItWins: string;
  approxPriceNote: string;
  productUrl?: string | null;
}

interface DiscoverDataset {
  dateKey: string;
  fetchedAt: number;
  items: DiscoverGemItem[];
}

const MAX_CACHE_ENTRIES = 20;
const VALID_CATEGORIES = new Set<DiscoverCategory>([
  'packaged_food',
  'apparel',
  'skincare',
  'electronics',
]);

const globalDiscoverState = globalThis as typeof globalThis & {
  __globalTwinDiscoverCache?: Map<string, DiscoverDataset>;
};

function getDiscoverCache(): Map<string, DiscoverDataset> {
  if (!globalDiscoverState.__globalTwinDiscoverCache) {
    globalDiscoverState.__globalTwinDiscoverCache = new Map();
  }
  return globalDiscoverState.__globalTwinDiscoverCache;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'local';
}

function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isSafeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const rate = checkRateLimit(`discover:${getClientIp(req)}`, 20, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many discovery requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      );
    }

    let excludeBrands: string[] = [];
    let dateKey = todayDateKey();

    try {
      const body = (await req.json()) as {
        excludeBrands?: unknown;
        dateKey?: unknown;
      };
      if (typeof body?.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateKey)) {
        dateKey = body.dateKey;
      }
      if (Array.isArray(body?.excludeBrands)) {
        excludeBrands = Array.from(
          new Set(
            body.excludeBrands
              .filter((v): v is string => typeof v === 'string')
              .map((v) => v.trim().slice(0, 48))
              .filter(Boolean)
          )
        ).slice(0, 60);
      }
    } catch {
      // Allow empty POST body
    }

    const excludeLower = new Set(excludeBrands.map((b) => b.toLowerCase()));
    const fingerprint = [...excludeLower].sort().join('|').slice(0, 300);
    const cacheKey = `${dateKey}::${fingerprint}`;

    const cache = getDiscoverCache();
    const cached = cache.get(cacheKey);
    if (cached) {
      return NextResponse.json(cached);
    }

    const excludeClause =
      excludeBrands.length > 0
        ? `DO NOT repeat ANY brand from this previous-days exclude list: ${JSON.stringify(
            excludeBrands
          )}. Pick genuinely DIFFERENT real Indian brands/micro-brands.`
        : 'Pick authentic, well-regarded Indian brands and homegrown micro-brands/D2C makers.';

    const prompt = [
      'Curate 8 to 9 REAL Indian brands and micro-brands / homegrown D2C makers that match or outperform global counterparts on quality, ingredients, fabric GSM/blend, disclosed actives, or build specs at equal or better Indian pricing.',
      'Cover ALL 4 categories evenly: "packaged_food" (2–3), "apparel" (2), "skincare" (2), "electronics" (2).',
      excludeClause,
      'Include each product\'s direct official https:// product page URL in "productUrl" if known and real — otherwise set "productUrl": null (never invent fake URLs).',
      'Return STRICT JSON array of objects:',
      '[{',
      '  "brand": string,',
      '  "productName": string,',
      '  "category": "packaged_food" | "apparel" | "skincare" | "electronics",',
      '  "brandTag": string,',
      '  "globalCounterpart": string,',
      '  "whyItWins": string,',
      '  "approxPriceNote": string,',
      '  "productUrl": string | null',
      '}]',
    ].join('\n');

    const raw = await callGeminiJson<
      Array<{
        brand?: unknown;
        productName?: unknown;
        category?: unknown;
        brandTag?: unknown;
        globalCounterpart?: unknown;
        whyItWins?: unknown;
        approxPriceNote?: unknown;
        productUrl?: unknown;
      }>
    >({
      prompt,
      temperature: 0.75,
      timeoutMs: 15000,
    });

    if (!Array.isArray(raw)) {
      return NextResponse.json(
        { error: 'Discovery feed returned invalid data.' },
        { status: 502 }
      );
    }

    const items: DiscoverGemItem[] = [];
    const seen = new Set<string>();

    for (const entry of raw) {
      if (!entry || typeof entry !== 'object') continue;
      const brand = typeof entry.brand === 'string' ? entry.brand.trim().slice(0, 48) : '';
      const productName =
        typeof entry.productName === 'string' ? entry.productName.trim().slice(0, 80) : '';
      const cat =
        typeof entry.category === 'string' &&
        VALID_CATEGORIES.has(entry.category as DiscoverCategory)
          ? (entry.category as DiscoverCategory)
          : null;
      const whyItWins =
        typeof entry.whyItWins === 'string' ? entry.whyItWins.trim().slice(0, 140) : '';

      if (!brand || !productName || !cat || !whyItWins) continue;
      const key = brand.toLowerCase();
      if (seen.has(key) || excludeLower.has(key)) continue;
      seen.add(key);

      items.push({
        id: `${dateKey}-${key.replace(/[^a-z0-9]+/g, '-')}`,
        brand,
        productName,
        category: cat,
        brandTag:
          typeof entry.brandTag === 'string' && entry.brandTag.trim()
            ? entry.brandTag.trim().slice(0, 28)
            : '🇮🇳 Indian Brand',
        globalCounterpart:
          typeof entry.globalCounterpart === 'string' && entry.globalCounterpart.trim()
            ? entry.globalCounterpart.trim().slice(0, 60)
            : 'Global counterpart',
        whyItWins,
        approxPriceNote:
          typeof entry.approxPriceNote === 'string' && entry.approxPriceNote.trim()
            ? entry.approxPriceNote.trim().slice(0, 32)
            : 'Check price',
        productUrl: isSafeHttpsUrl(entry.productUrl),
      });

      if (items.length >= 9) break;
    }

    if (items.length === 0) {
      return NextResponse.json(
        { error: 'Discovery feed returned empty results.' },
        { status: 502 }
      );
    }

    const dataset: DiscoverDataset = {
      dateKey,
      fetchedAt: Date.now(),
      items,
    };

    if (cache.has(cacheKey)) cache.delete(cacheKey);
    while (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);
    }
    cache.set(cacheKey, dataset);

    return NextResponse.json(dataset);
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      return NextResponse.json({ error: err.message }, { status: err.httpStatus });
    }
    console.error('[/api/discover] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Could not refresh discovery feed right now.' },
      { status: 500 }
    );
  }
}

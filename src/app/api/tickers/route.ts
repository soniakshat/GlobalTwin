import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { callGeminiJson, GeminiServiceError } from '@/lib/services/gemini';
import {
  isSafePublicHttpsUrl,
  isSearchEngineUrl,
  resolveOfficialCompanyWebsite,
} from '@/lib/services/web-search';

export const runtime = 'nodejs';

interface TickerItem {
  brand: string;
  note: string;
  url: string | null;
}

interface TickerDataset {
  dateKey: string;
  fetchedAt: number;
  looting: TickerItem[];
  fair: TickerItem[];
  same: TickerItem[];
  indianAlternatives: TickerItem[];
}

const MAX_SERVER_CACHE = 20;

const globalTickerState = globalThis as typeof globalThis & {
  __globalTwinTickersCache?: Map<string, TickerDataset>;
};

function getTickerCache(): Map<string, TickerDataset> {
  if (!globalTickerState.__globalTwinTickersCache) {
    globalTickerState.__globalTwinTickersCache = new Map();
  }
  return globalTickerState.__globalTwinTickersCache;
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

function sanitizeOfficialCompanyUrl(raw: unknown): string | null {
  const safe = isSafePublicHttpsUrl(raw);
  if (!safe || isSearchEngineUrl(safe)) return null;
  try {
    const host = new URL(safe).hostname.toLowerCase();
    if (/(wikipedia\.|amazon\.|flipkart\.|myntra\.|nykaa\.|blinkit\.)/i.test(host)) {
      return null;
    }
    return safe;
  } catch {
    return null;
  }
}

async function sanitizeAndResolveItems(
  raw: unknown,
  excludeLower: Set<string>
): Promise<TickerItem[]> {
  if (!Array.isArray(raw)) return [];
  const pending: Array<{ brand: string; note: string; candidateUrl: string | null }> = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { brand?: unknown; note?: unknown; url?: unknown };
    const brand = typeof obj.brand === 'string' ? obj.brand.trim().slice(0, 48) : '';
    const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 90) : '';
    if (!brand || !note) continue;
    const key = brand.toLowerCase();
    if (seen.has(key) || excludeLower.has(key)) continue;
    seen.add(key);
    pending.push({
      brand,
      note,
      candidateUrl: sanitizeOfficialCompanyUrl(obj.url),
    });
    if (pending.length >= 8) break;
  }

  // Resolve any missing official URLs using Wikidata P856 -> live web search (zero Google search links!)
  const resolved = await Promise.all(
    pending.map(async (item): Promise<TickerItem> => {
      if (item.candidateUrl) {
        return { brand: item.brand, note: item.note, url: item.candidateUrl };
      }
      const official = await resolveOfficialCompanyWebsite(item.brand);
      return { brand: item.brand, note: item.note, url: official };
    })
  );

  return resolved;
}

export async function POST(req: Request) {
  try {
    const rate = checkRateLimit(`tickers:${getClientIp(req)}`, 20, 5 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many ticker requests. Please wait a moment.' },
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

    const cache = getTickerCache();
    const cached = cache.get(cacheKey);
    if (cached) {
      return NextResponse.json(cached);
    }

    const excludeInstruction =
      excludeBrands.length > 0
        ? `DO NOT repeat any brand in this exclude list from the previous days: ${JSON.stringify(
            excludeBrands
          )}. Pick genuinely DIFFERENT real brands sold in India.`
        : 'Pick well-known, real brands sold in India across FMCG, clothing, skincare, and electronics.';

    const prompt = [
      'You curate daily market-watch rolling tickers for Global Twin (India vs Global product quality & price transparency).',
      'Return STRICT JSON with 4 arrays, each containing 6 to 8 REAL companies/brands with a concise 4–10 word "note" and their real official https:// company website "url" (never a Google search link or marketplace URL — set null if unsure):',
      '- "looting": global/foreign brands commonly reported in India for charging same or higher prices while offering downgraded specs/ingredients/formulations vs Western/global versions.',
      '- "fair": brands that lower quality/ingredients in India while also lowering sticker prices for budget/mass packs.',
      '- "same": brands that maintain essentially identical global specs/formulations in India at fair/same pricing.',
      '- "indianAlternatives": Indian brands and homegrown micro-brands / D2C makers offering same or better quality at better affordability than global counterparts.',
      excludeInstruction,
      'Do NOT fabricate fake brand names or guessed URLs.',
      'Return STRICT JSON matching:',
      '{',
      '  "looting": [{ "brand": string, "note": string, "url": string | null }],',
      '  "fair": [{ "brand": string, "note": string, "url": string | null }],',
      '  "same": [{ "brand": string, "note": string, "url": string | null }],',
      '  "indianAlternatives": [{ "brand": string, "note": string, "url": string | null }]',
      '}',
    ].join('\n');

    const raw = await callGeminiJson<{
      looting?: Array<{ brand?: string; note?: string; url?: string | null }>;
      fair?: Array<{ brand?: string; note?: string; url?: string | null }>;
      same?: Array<{ brand?: string; note?: string; url?: string | null }>;
      indianAlternatives?: Array<{ brand?: string; note?: string; url?: string | null }>;
    }>({
      prompt,
      temperature: 0.7,
      timeoutMs: 15000,
    });

    const [looting, fair, same, indianAlternatives] = await Promise.all([
      sanitizeAndResolveItems(raw.looting, excludeLower),
      sanitizeAndResolveItems(raw.fair, excludeLower),
      sanitizeAndResolveItems(raw.same, excludeLower),
      sanitizeAndResolveItems(raw.indianAlternatives, excludeLower),
    ]);

    const dataset: TickerDataset = {
      dateKey,
      fetchedAt: Date.now(),
      looting,
      fair,
      same,
      indianAlternatives,
    };

    if (
      dataset.looting.length === 0 &&
      dataset.fair.length === 0 &&
      dataset.same.length === 0 &&
      dataset.indianAlternatives.length === 0
    ) {
      return NextResponse.json(
        { error: 'Ticker feed returned empty results.' },
        { status: 502 }
      );
    }

    if (cache.has(cacheKey)) cache.delete(cacheKey);
    while (cache.size >= MAX_SERVER_CACHE) {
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
    console.error('[/api/tickers] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Could not refresh ticker feed right now.' },
      { status: 500 }
    );
  }
}

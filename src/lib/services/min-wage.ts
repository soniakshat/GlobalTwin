import { callGeminiJson } from '@/lib/services/gemini';
import type { CachedMinWageEntry, PppContext } from '@/types/global-twin';

export const STANDARD_WORKDAY_HOURS = 8;
export const MIN_WAGE_CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MAX_WAGE_CACHE_ENTRIES = 100;
const USER_AGENT = 'GlobalTwin-FOSS/1.0 (https://localhost)';

function truncateAtWordBoundary(text: string, maxLen: number): string {
  const cleaned = text.trim();
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace > Math.floor(maxLen * 0.5) ? sliced.slice(0, lastSpace) : sliced;
  return trimmed.replace(/[,;:\-–—]+$/, '').trim();
}

function setBoundedMapEntry<T>(map: Map<string, T>, key: string, value: T): void {
  if (map.has(key)) {
    map.delete(key);
  }
  while (map.size >= MAX_WAGE_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
  map.set(key, value);
}

export interface LiveMinWageResult {
  region: string;
  regionLabel: string;
  currency: string;
  hourlyLocal: number;
  dailyLocal: number;
  workdayHours: number;
  workweekHours: number;
  benchmarkLabel: string;
  source: string;
  fetchedAt: number;
}

const CODE_TO_LABEL: Record<string, string> = {
  IN: 'India',
  US: 'US',
  CA: 'Canada',
  UK: 'UK',
  DE: 'Germany',
  FR: 'France',
  NL: 'Netherlands',
  ES: 'Spain',
  IT: 'Italy',
  EU: 'EU Avg',
  JP: 'Japan',
  AU: 'Australia',
  KR: 'South Korea',
  SG: 'Singapore',
  CH: 'Switzerland',
  SE: 'Sweden',
  NZ: 'New Zealand',
  BR: 'Brazil',
  MX: 'Mexico',
  PL: 'Poland',
};

const CODE_TO_ISO3: Record<string, string> = {
  IN: 'IND',
  US: 'USA',
  CA: 'CAN',
  UK: 'GBR',
  GB: 'GBR',
  DE: 'DEU',
  FR: 'FRA',
  NL: 'NLD',
  ES: 'ESP',
  IT: 'ITA',
  EU: 'DEU',
  JP: 'JPN',
  AU: 'AUS',
  KR: 'KOR',
  SG: 'SGP',
  CH: 'CHE',
  SE: 'SWE',
  NZ: 'NZL',
  BR: 'BRA',
  MX: 'MEX',
  PL: 'POL',
};

function currencySymbol(code: string): string {
  const upper = code.toUpperCase();
  if (upper === 'INR') return '₹';
  if (upper === 'USD') return '$';
  if (upper === 'CAD') return 'C$';
  if (upper === 'EUR') return '€';
  if (upper === 'GBP') return '£';
  if (upper === 'JPY') return '¥';
  if (upper === 'AUD') return 'A$';
  if (upper === 'SGD') return 'S$';
  if (upper === 'KRW') return '₩';
  if (upper === 'CHF') return 'CHF ';
  return `${upper} `;
}

function roundForCurrency(amount: number, currency: string): number {
  const upper = currency.toUpperCase();
  if (upper === 'INR' || upper === 'JPY' || upper === 'KRW') {
    return Math.round(amount);
  }
  return Number(amount.toFixed(2));
}

function formatMoney(amount: number, currency: string): string {
  const upper = currency.toUpperCase();
  if (upper === 'INR' || upper === 'JPY' || upper === 'KRW') {
    return Math.round(amount).toLocaleString('en-IN');
  }
  return amount.toFixed(2);
}

const globalWageState = globalThis as typeof globalThis & {
  __globalTwinAiWages?: Map<string, LiveMinWageResult>;
  __globalTwinAiWageInFlight?: Map<string, Promise<LiveMinWageResult | null>>;
  __globalTwinWbPpp?: Map<string, { value: PppContext | null; fetchedAt: number }>;
};

interface RawAiWageResponse {
  hourlyLocal?: number | string | null;
  basisNote?: string | null;
  asOfYear?: string | number | null;
}

/**
 * Fetches current statutory / urban minimum wage via Gemini AI (cached 24h in
 * both browser localStorage and server memory). Always normalized strictly to
 * 1 hour and a standard 8-hour workday.
 */
export async function getLiveMinWageForRegion(
  rawRegionCode: string,
  localCurrency: string,
  clientCache?: Record<string, CachedMinWageEntry>
): Promise<LiveMinWageResult | null> {
  const code =
    rawRegionCode.trim().toUpperCase() === 'GB'
      ? 'UK'
      : rawRegionCode.trim().toUpperCase();
  const currency = localCurrency.trim().toUpperCase();
  const cacheKey = `${code}:${currency}`;
  const label = CODE_TO_LABEL[code] || code;
  const now = Date.now();

  // 1. Check fresh browser-supplied 24h cache first (zero AI call)
  const clientEntry = clientCache?.[cacheKey];
  if (
    clientEntry &&
    clientEntry.currency.toUpperCase() === currency &&
    clientEntry.workdayHours === STANDARD_WORKDAY_HOURS &&
    typeof clientEntry.hourlyLocal === 'number' &&
    clientEntry.hourlyLocal > 0 &&
    typeof clientEntry.dailyLocal === 'number' &&
    clientEntry.dailyLocal > 0 &&
    typeof clientEntry.fetchedAt === 'number' &&
    now - clientEntry.fetchedAt < MIN_WAGE_CACHE_TTL_MS
  ) {
    return {
      region: code,
      regionLabel: clientEntry.regionLabel || label,
      currency,
      hourlyLocal: clientEntry.hourlyLocal,
      dailyLocal: clientEntry.dailyLocal,
      workdayHours: STANDARD_WORKDAY_HOURS,
      workweekHours: 40,
      benchmarkLabel: clientEntry.benchmarkLabel,
      source: clientEntry.source,
      fetchedAt: clientEntry.fetchedAt,
    };
  }

  if (!globalWageState.__globalTwinAiWages) {
    globalWageState.__globalTwinAiWages = new Map();
  }
  if (!globalWageState.__globalTwinAiWageInFlight) {
    globalWageState.__globalTwinAiWageInFlight = new Map();
  }

  // 2. Check server 24h memory cache
  const serverEntry = globalWageState.__globalTwinAiWages.get(cacheKey);
  if (serverEntry && now - serverEntry.fetchedAt < MIN_WAGE_CACHE_TTL_MS) {
    return serverEntry;
  }

  // 3. Deduplicate concurrent calls for the same region/currency
  const inFlight = globalWageState.__globalTwinAiWageInFlight.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const fetchPromise = (async (): Promise<LiveMinWageResult | null> => {
    try {
      const currentYear = new Date().getFullYear();
      const prompt = [
        `Provide the current statutory or typical urban minimum wage in ${label} (${code}) in ${currency} per hour (as of ${currentYear}).`,
        'IMPORTANT rules:',
        '- For countries with regional/state minimum wages (such as India\'s major urban/metro state rates like Delhi/Mumbai/Bengaluru ~₹650–₹850/day for an 8h day, Canada\'s federal/provincial average ~C$17.20–C$18/hr, or US major-state effective urban rates), provide the realistic CURRENT urban statutory rate — NOT outdated rural floor figures from years ago.',
        '- Convert daily/monthly minimum wages to a standard 8-hour workday hourly rate.',
        `Return STRICT JSON: { "hourlyLocal": number, "basisNote": string, "asOfYear": "${currentYear}" }`,
      ].join('\n');

      const parsed = await callGeminiJson<RawAiWageResponse>({
        prompt,
        temperature: 0,
        timeoutMs: 12000,
      });

      const rawHourly =
        typeof parsed.hourlyLocal === 'number'
          ? parsed.hourlyLocal
          : typeof parsed.hourlyLocal === 'string'
            ? Number(parsed.hourlyLocal.replace(/[^0-9.]/g, ''))
            : NaN;

      if (!Number.isFinite(rawHourly) || rawHourly <= 0) {
        return null;
      }

      const hourlyLocal = roundForCurrency(rawHourly, currency);
      const dailyLocal = roundForCurrency(
        hourlyLocal * STANDARD_WORKDAY_HOURS,
        currency
      );
      if (hourlyLocal <= 0 || dailyLocal <= 0) {
        return null;
      }

      const sym = currencySymbol(currency);
      const basisNote =
        typeof parsed.basisNote === 'string' && parsed.basisNote.trim()
          ? truncateAtWordBoundary(parsed.basisNote, 60)
          : 'Current Min. Wage';
      const asOfYear = parsed.asOfYear ? String(parsed.asOfYear).trim() : String(currentYear);

      const entry: LiveMinWageResult = {
        region: code,
        regionLabel: label,
        currency,
        hourlyLocal,
        dailyLocal,
        workdayHours: STANDARD_WORKDAY_HOURS,
        workweekHours: 40,
        benchmarkLabel: `${sym}${formatMoney(hourlyLocal, currency)}/hr · ${sym}${formatMoney(dailyLocal, currency)}/day (8h)`,
        source: `Gemini AI (${basisNote}, ${asOfYear})`,
        fetchedAt: Date.now(),
      };

      setBoundedMapEntry(globalWageState.__globalTwinAiWages!, cacheKey, entry);
      return entry;
    } catch {
      return null;
    }
  })();

  globalWageState.__globalTwinAiWageInFlight.set(cacheKey, fetchPromise);
  try {
    return await fetchPromise;
  } finally {
    globalWageState.__globalTwinAiWageInFlight.delete(cacheKey);
  }
}

/**
 * Fetches live official Purchasing Power Parity (PPP) conversion factors
 * (PA.NUS.PPP — LCU per international $) from the free World Bank Open Data API.
 */
export async function getWorldBankPppContext(
  globalRegion: string,
  globalCurrency: string
): Promise<PppContext | null> {
  const code = globalRegion.trim().toUpperCase();
  const iso3 = CODE_TO_ISO3[code];
  if (!iso3 || iso3 === 'IND') return null;

  if (!globalWageState.__globalTwinWbPpp) {
    globalWageState.__globalTwinWbPpp = new Map();
  }
  const cacheKey = `${iso3}:${globalCurrency.toUpperCase()}`;
  const cached = globalWageState.__globalTwinWbPpp.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < MIN_WAGE_CACHE_TTL_MS) {
    return cached.value;
  }

  try {
    const url = `https://api.worldbank.org/v2/country/IND;${iso3}/indicator/PA.NUS.PPP?format=json&mrv=1`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as [
      unknown,
      Array<{
        countryiso3code?: string;
        value?: number | null;
        date?: string;
      }>?,
    ];
    const entries = json?.[1];
    if (!Array.isArray(entries)) return null;

    const indRow = entries.find(
      (e) => e.countryiso3code === 'IND' && typeof e.value === 'number'
    );
    const glRow = entries.find(
      (e) => e.countryiso3code === iso3 && typeof e.value === 'number'
    );

    if (
      !indRow ||
      typeof indRow.value !== 'number' ||
      !glRow ||
      typeof glRow.value !== 'number' ||
      indRow.value <= 0 ||
      glRow.value <= 0
    ) {
      return null;
    }

    const result: PppContext = {
      indiaPppPerIntlDollar: Number(indRow.value.toFixed(2)),
      globalPppPerIntlDollar: Number(glRow.value.toFixed(2)),
      impliedInrPerGlobalUnit: Number((indRow.value / glRow.value).toFixed(2)),
      globalCurrency: globalCurrency.toUpperCase(),
      year: glRow.date || indRow.date || 'latest',
      source: 'World Bank Open Data (PA.NUS.PPP)',
    };

    setBoundedMapEntry(globalWageState.__globalTwinWbPpp, cacheKey, {
      value: result,
      fetchedAt: Date.now(),
    });
    return result;
  } catch {
    return null;
  }
}

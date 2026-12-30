import { getCategoryMeta } from '@/lib/categories';
import type {
  CurrencyCode,
  GlobalCounterpart,
  PriceNormalization,
  ProductCategory,
} from '@/types/global-twin';

interface FxCache {
  ratesToInr: Record<string, number>;
  source: 'frankfurter' | 'open_er' | 'unavailable';
  date: string;
  fetchedAt: number;
}

const FX_CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour
const FX_UNAVAILABLE_RETRY_MS = 1000 * 60; // retry in 1 minute

const globalFxState = globalThis as typeof globalThis & {
  __globalTwinFxCache?: FxCache;
};

/**
 * Fetch live FX rates (-> INR) with zero hardcoded fallback rates:
 * 1. Primary: free FOSS Frankfurter API (ECB-backed)
 * 2. Secondary: free keyless Open Exchange Rates API (open.er-api.com)
 * 3. If both are unreachable, returns source='unavailable' with empty rates.
 */
export async function getExchangeRates(): Promise<Omit<FxCache, 'fetchedAt'>> {
  const cached = globalFxState.__globalTwinFxCache;
  if (cached) {
    const ttl =
      cached.source === 'unavailable' ? FX_UNAVAILABLE_RETRY_MS : FX_CACHE_TTL_MS;
    if (Date.now() - cached.fetchedAt < ttl) {
      return {
        ratesToInr: cached.ratesToInr,
        source: cached.source,
        date: cached.date,
      };
    }
  }

  // 1. Primary live source: Frankfurter API (ECB-backed)
  try {
    const res = await fetch('https://api.frankfurter.app/latest?from=INR', {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new Error(`Frankfurter HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      date?: string;
      rates?: Record<string, number>;
    };

    if (data.rates && Object.keys(data.rates).length > 0) {
      const ratesToInr: Record<string, number> = { INR: 1 };
      for (const [code, ratePerInr] of Object.entries(data.rates)) {
        if (typeof ratePerInr === 'number' && ratePerInr > 0) {
          const inverted = 1 / ratePerInr;
          ratesToInr[code.toUpperCase()] =
            inverted < 1 ? Number(inverted.toFixed(4)) : Number(inverted.toFixed(2));
        }
      }

      if (ratesToInr.USD && ratesToInr.EUR) {
        const next: FxCache = {
          ratesToInr,
          source: 'frankfurter',
          date: data.date || new Date().toISOString().slice(0, 10),
          fetchedAt: Date.now(),
        };
        globalFxState.__globalTwinFxCache = next;
        return {
          ratesToInr: next.ratesToInr,
          source: next.source,
          date: next.date,
        };
      }
    }
  } catch {
    // Try secondary live FX API below
  }

  // 2. Secondary live source: Open Exchange Rates FOSS endpoint
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/INR', {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new Error(`Open ER HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      result?: string;
      time_last_update_utc?: string;
      rates?: Record<string, number>;
    };

    if (data.result === 'success' && data.rates && Object.keys(data.rates).length > 0) {
      const ratesToInr: Record<string, number> = { INR: 1 };
      for (const [code, ratePerInr] of Object.entries(data.rates)) {
        if (typeof ratePerInr === 'number' && ratePerInr > 0) {
          const inverted = 1 / ratePerInr;
          ratesToInr[code.toUpperCase()] =
            inverted < 1 ? Number(inverted.toFixed(4)) : Number(inverted.toFixed(2));
        }
      }

      if (ratesToInr.USD && ratesToInr.EUR) {
        const parsedDate = data.time_last_update_utc
          ? new Date(data.time_last_update_utc).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
        const next: FxCache = {
          ratesToInr,
          source: 'open_er',
          date: parsedDate,
          fetchedAt: Date.now(),
        };
        globalFxState.__globalTwinFxCache = next;
        return {
          ratesToInr: next.ratesToInr,
          source: next.source,
          date: next.date,
        };
      }
    }
  } catch {
    // Both live FX APIs unavailable
  }

  const unavailable: FxCache = {
    ratesToInr: {},
    source: 'unavailable',
    date: new Date().toISOString().slice(0, 10),
    fetchedAt: Date.now(),
  };
  globalFxState.__globalTwinFxCache = unavailable;
  return {
    ratesToInr: unavailable.ratesToInr,
    source: unavailable.source,
    date: unavailable.date,
  };
}

/**
 * Convert between any two supported currencies using live cross-rates.
 */
export async function getExchangeRate(
  fromCurrency: string,
  toCurrency: string
): Promise<{ rate: number; source: 'frankfurter' | 'open_er' | 'unavailable'; date: string } | null> {
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  const fx = await getExchangeRates();
  if (from === to) {
    return { rate: 1, source: fx.source, date: fx.date };
  }
  const fromToInr = fx.ratesToInr[from];
  const toToInr = fx.ratesToInr[to];
  if (!fromToInr || !toToInr) return null;
  const cross = fromToInr / toToInr;
  return {
    rate: cross < 1 ? Number(cross.toFixed(4)) : Number(cross.toFixed(4)),
    source: fx.source,
    date: fx.date,
  };
}

function getForeignTaxInfo(region?: string | null): {
  rate: number;
  label: string;
} {
  const upper = (region ?? '').toUpperCase();
  if (upper === 'US') {
    return {
      rate: 0.085,
      label: '+8.5% est. US sales tax (US sticker price is pre-tax)',
    };
  }
  if (upper === 'CA') {
    return {
      rate: 0.1,
      label: '+10% est. Canada GST/HST (shelf price is pre-tax)',
    };
  }
  return {
    rate: 0,
    label: '0% added (shelf price typically includes VAT/GST/consumption tax)',
  };
}

/**
 * Step C: Normalize raw foreign sticker price into tax-adjusted INR.
 */
export async function normalizePricing(
  indiaMrpInr: number | null,
  globalTwin: GlobalCounterpart | null,
  category: ProductCategory
): Promise<PriceNormalization> {
  const categoryMeta = getCategoryMeta(category);
  const fx = await getExchangeRates();

  const taxInfo = getForeignTaxInfo(globalTwin?.region);
  const currCode: CurrencyCode | null = globalTwin
    ? globalTwin.currency.toUpperCase()
    : null;
  const fxRateToInr = currCode ? fx.ratesToInr[currCode] ?? null : null;

  if (!globalTwin || globalTwin.priceOriginal === null || fxRateToInr === null) {
    return {
      indiaMrpInr,
      indiaIncludesGst: true,
      estimatedGstRate: categoryMeta.defaultGstRate,
      globalRawPrice: globalTwin?.priceOriginal ?? null,
      globalCurrency: currCode,
      fxRateToInr,
      fxSource: fx.source,
      fxDate: fx.date,
      globalRawInr: null,
      estimatedForeignTaxRate: taxInfo.rate,
      foreignTaxLabel: taxInfo.label,
      globalTaxAdjustedInr: null,
      deltaInr: null,
      deltaPercent: null,
    };
  }

  const globalRawInr = Math.round(globalTwin.priceOriginal * fxRateToInr);
  const globalTaxAdjustedInr = Math.round(globalRawInr * (1 + taxInfo.rate));

  let deltaInr: number | null = null;
  let deltaPercent: number | null = null;
  if (indiaMrpInr !== null && indiaMrpInr > 0 && globalTaxAdjustedInr > 0) {
    deltaInr = Math.round(indiaMrpInr - globalTaxAdjustedInr);
    deltaPercent = Math.round((deltaInr / globalTaxAdjustedInr) * 100);
  }

  return {
    indiaMrpInr,
    indiaIncludesGst: true,
    estimatedGstRate: categoryMeta.defaultGstRate,
    globalRawPrice: globalTwin.priceOriginal,
    globalCurrency: currCode,
    fxRateToInr,
    fxSource: fx.source,
    fxDate: fx.date,
    globalRawInr,
    estimatedForeignTaxRate: taxInfo.rate,
    foreignTaxLabel: taxInfo.label,
    globalTaxAdjustedInr,
    deltaInr,
    deltaPercent,
  };
}

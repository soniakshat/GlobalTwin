import {
  getLiveMinWageForRegion,
  getWorldBankPppContext,
  STANDARD_WORKDAY_HOURS,
  type LiveMinWageResult,
} from '@/lib/services/min-wage';
import type {
  CachedMinWageEntry,
  GlobalCounterpart,
  PriceNormalization,
  QualityDelta,
  ValueVerdict,
  WageAffordabilityComparison,
  WageAffordabilitySide,
} from '@/types/global-twin';

function round1(n: number): number {
  return Number(n.toFixed(1));
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function buildSide(
  wage: LiveMinWageResult,
  priceNative: number
): WageAffordabilitySide {
  const safePrice = Number(priceNative.toFixed(2));
  return {
    region: wage.region,
    regionLabel: wage.regionLabel,
    currency: wage.currency,
    productPriceNative: safePrice,
    hourlyMinWage: wage.hourlyLocal,
    dailyMinWage: wage.dailyLocal,
    workdayHours: STANDARD_WORKDAY_HOURS,
    workweekHours: wage.workweekHours,
    hoursRequired: round1(safePrice / wage.hourlyLocal),
    daysRequired: round2(safePrice / wage.dailyLocal),
    percentOfHourlyWage: round1((safePrice / wage.hourlyLocal) * 100),
    percentOfDailyWage: round1((safePrice / wage.dailyLocal) * 100),
    benchmarkLabel: wage.benchmarkLabel,
    source: wage.source,
  };
}

export interface ComputeWageAffordabilityParams {
  pricing: PriceNormalization;
  globalTwin: GlobalCounterpart | null;
  qualityDelta: QualityDelta;
  valueVerdict: ValueVerdict;
  clientMinWages?: Record<string, CachedMinWageEntry>;
}

export interface ComputeWageAffordabilityResult {
  affordability: WageAffordabilityComparison | null;
  warnings: string[];
}

/**
 * Computes minimum-wage affordability (% of 1-hour and standard 8-hour day
 * minimum wage) using Gemini AI daily-cached current urban/statutory wages
 * (browser localStorage + server memory) and World Bank Open Data PPP factors.
 */
export async function computeWageAffordability(
  params: ComputeWageAffordabilityParams
): Promise<ComputeWageAffordabilityResult> {
  const { pricing, globalTwin, qualityDelta, valueVerdict, clientMinWages } = params;
  const warnings: string[] = [];

  const hasIndiaPrice = pricing.indiaMrpInr !== null && pricing.indiaMrpInr > 0;
  const hasGlobalPrice =
    Boolean(globalTwin) &&
    pricing.globalRawPrice !== null &&
    pricing.globalRawPrice > 0;

  if (!hasIndiaPrice && !hasGlobalPrice) {
    return { affordability: null, warnings };
  }

  const globalCurrency = (
    pricing.globalCurrency ??
    globalTwin?.currency ??
    ''
  ).toUpperCase();

  const [inWage, glWage, pppContext] = await Promise.all([
    hasIndiaPrice
      ? getLiveMinWageForRegion('IN', 'INR', clientMinWages)
      : Promise.resolve(null),
    hasGlobalPrice && globalTwin && globalCurrency
      ? getLiveMinWageForRegion(globalTwin.region, globalCurrency, clientMinWages)
      : Promise.resolve(null),
    globalTwin && globalCurrency
      ? getWorldBankPppContext(globalTwin.region, globalCurrency)
      : Promise.resolve(null),
  ]);

  const india =
    hasIndiaPrice && inWage ? buildSide(inWage, pricing.indiaMrpInr!) : null;

  let global: WageAffordabilitySide | null = null;
  if (hasGlobalPrice && glWage && pricing.globalRawPrice !== null) {
    const nativeTaxAdjPrice = Number(
      (pricing.globalRawPrice * (1 + pricing.estimatedForeignTaxRate)).toFixed(2)
    );
    if (nativeTaxAdjPrice > 0) {
      global = buildSide(glWage, nativeTaxAdjPrice);
    }
  }

  if (!india && !global) {
    warnings.push(
      'Current minimum wage data could not be fetched for this market.'
    );
    return { affordability: null, warnings };
  }

  if (hasGlobalPrice && !glWage && globalTwin) {
    warnings.push(
      `Current minimum wage data was unavailable for ${globalTwin.region}.`
    );
  }

  // Compute ratio directly from unrounded hours required so hourly and 8h-daily
  // effort ratios are always mathematically identical (zero rounding drift).
  const indiaExactHours =
    hasIndiaPrice && inWage && inWage.hourlyLocal > 0
      ? pricing.indiaMrpInr! / inWage.hourlyLocal
      : null;
  const globalExactHours =
    global && glWage && glWage.hourlyLocal > 0
      ? global.productPriceNative / glWage.hourlyLocal
      : null;

  const effortRatio =
    indiaExactHours !== null && globalExactHours !== null && globalExactHours > 0
      ? round1(indiaExactHours / globalExactHours)
      : null;

  let headline = '';
  let contextInsight = '';

  if (india && global && effortRatio !== null) {
    if (effortRatio >= 1.5) {
      headline = `Takes ${effortRatio}× more of a day's min. wage in India`;
      if (
        qualityDelta === 'significantly_downgraded' ||
        qualityDelta === 'slightly_downgraded'
      ) {
        contextInsight = `Even when the sticker price is lower in India, buying it still takes ${india.percentOfDailyWage}% of a day's minimum wage in India vs ${global.percentOfDailyWage}% in ${global.regionLabel}. That purchasing-power gap is why brands often use cheaper ingredients or materials in India to keep products accessible—though better-value local options may still exist below.`;
      } else if (
        valueVerdict === 'overpaying_skip' &&
        (pricing.deltaPercent ?? 0) > 5
      ) {
        contextInsight = `Double hit on affordability: not only is the INR sticker price higher than ${global.regionLabel}, it also demands ${effortRatio}× more daily minimum-wage effort (${india.percentOfDailyWage}% vs ${global.percentOfDailyWage}% of a day's wage).`;
      } else {
        contextInsight = `Even where specs and converted prices look similar, this product absorbs ${india.percentOfDailyWage}% of a day's minimum wage in India vs ${global.percentOfDailyWage}% in ${global.regionLabel} (${effortRatio}× the work time).`;
      }
    } else if (effortRatio <= 0.85) {
      headline = 'More affordable on local min. wage in India';
      contextInsight = `This item takes a smaller share of a day's minimum wage in India (${india.percentOfDailyWage}%) than in ${global.regionLabel} (${global.percentOfDailyWage}%).`;
    } else {
      headline = 'Similar share of daily min. wage in both markets';
      contextInsight = `Purchasing-power effort is broadly comparable across both markets (${india.percentOfDailyWage}% of a day's minimum wage in India vs ${global.percentOfDailyWage}% in ${global.regionLabel}).`;
    }
  } else if (india) {
    headline = `Costs ${india.percentOfDailyWage}% of a day's min. wage in India`;
    contextInsight = `Based on current Indian urban minimum wage (${india.benchmarkLabel}), this takes about ${india.hoursRequired} hours of work (${india.percentOfHourlyWage}% of 1 hour's wage).`;
  } else if (global) {
    headline = `Costs ${global.percentOfDailyWage}% of a day's min. wage in ${global.regionLabel}`;
    contextInsight = `Based on current ${global.regionLabel} minimum wage (${global.benchmarkLabel}), this takes about ${global.hoursRequired} hours of work (${global.percentOfHourlyWage}% of 1 hour's wage).`;
  }

  return {
    affordability: {
      workdayHours: STANDARD_WORKDAY_HOURS,
      india,
      global,
      effortRatio,
      headline,
      contextInsight,
      source: 'Gemini AI (current urban/statutory min. wage)',
      pppContext,
    },
    warnings,
  };
}

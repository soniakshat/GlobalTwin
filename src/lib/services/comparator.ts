import {
  canonicalizeIngredient,
  extractHumanOilBase,
} from '@/lib/services/ingredient-normalizer';
import type {
  AnalysisMode,
  ComparisonResult,
  DifferenceSeverity,
  ExtractedProduct,
  GlobalCounterpart,
  HealthOrQualityAssessment,
  HealthOrQualityMetric,
  IndiaAlternative,
  IngredientComparison,
  MatchTier,
  MatchType,
  OverallRating5,
  OverallScaleRating,
  PriceNormalization,
  ProductDifference,
  QualityDelta,
  StandardsAndDriversAnalysis,
  ValueVerdict,
} from '@/types/global-twin';

function formatCurrencySymbol(currency: string): string {
  if (currency === 'USD') return '$';
  if (currency === 'CAD') return 'C$';
  if (currency === 'EUR') return '€';
  if (currency === 'GBP') return '£';
  if (currency === 'JPY') return '¥';
  if (currency === 'AUD') return 'A$';
  if (currency === 'SGD') return 'S$';
  if (currency === 'KRW') return '₩';
  if (currency === 'CHF') return 'CHF ';
  return `${currency} `;
}

function parseWeightGrams(value?: string | null): number | null {
  if (!value) return null;
  const m = value.match(/(\d+(?:\.\d+)?)\s*(g|ml|kg|l)\b/i);
  if (!m) return null;
  const num = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (!Number.isFinite(num) || num <= 0) return null;
  if (unit === 'kg' || unit === 'l') return num * 1000;
  return num;
}

function extractNumber(value?: string | null): number | null {
  if (!value) return null;
  const m = value.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function extractPercent(text: string, fiber: string): number | null {
  const re = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*%\\s*(?:[a-z-]+\\s+){0,3}${fiber}`, 'i');
  const m = text.match(re);
  return m ? Number(m[1]) : null;
}

const NOT_FOUND = 'Not Found';

function isMissingValue(val?: string | null): boolean {
  if (!val) return true;
  const cleaned = val.trim().toLowerCase();
  return (
    !cleaned ||
    cleaned === 'not found' ||
    cleaned === 'not listed' ||
    cleaned === 'not specified' ||
    cleaned === 'not extracted' ||
    cleaned === 'unknown' ||
    cleaned === 'n/a' ||
    cleaned === 'na' ||
    cleaned === 'none' ||
    cleaned === 'null' ||
    cleaned === '—' ||
    cleaned === '-'
  );
}

interface FormulaEvaluation {
  winner: 'india' | 'global' | 'tie';
  severity: DifferenceSeverity;
  reason: string;
}

const HFCS_REGEX = /\b(high fructose corn syrup|hfcs|glucose[- ]fructose)\b/i;
const CANE_SUGAR_REGEX = /\b(cane sugar|sugar|sucrose)\b/i;
const CLEAN_OIL_REGEX = /(sunflower|rapeseed|canola|olive|coconut oil|avocado oil|rice bran)/i;
const CHEAP_OIL_REGEX = /\b(palm(?:olein|olin|onil)?|hydrogenated|interesterified|vanaspati)\b/i;
const ADDITIVE_REGEX =
  /(artificial|synthetic|ins\s*\d+|e\d{3}|sodium benzoate|potassium sorbate|tbhq|bha|bht|msg|monosodium|fragrance|parfum|paraben|colorant|colour)/i;

function evaluateIngredientListDifference(
  indiaList: string[],
  globalList: string[],
  globalRegion: string
): FormulaEvaluation {
  const hasIn = indiaList.length > 0 && !indiaList.every((v) => isMissingValue(v));
  const hasGl = globalList.length > 0 && !globalList.every((v) => isMissingValue(v));

  if (hasIn && !hasGl) {
    return {
      winner: 'india',
      severity: 'positive',
      reason: `India listing provides verified ingredients/specs while the ${globalRegion} listing does not disclose them.`,
    };
  }
  if (!hasIn && hasGl) {
    return {
      winner: 'global',
      severity: 'neutral',
      reason: `${globalRegion} listing provides verified ingredients/specs while the Indian listing does not disclose them.`,
    };
  }
  if (!hasIn && !hasGl) {
    return {
      winner: 'tie',
      severity: 'neutral',
      reason: 'Full ingredients/material details are not disclosed for either market yet.',
    };
  }

  const inText = indiaList.join(', ');
  const glText = globalList.join(', ');

  // 1. Sweetener check: Cane Sugar / Sucrose vs High Fructose Corn Syrup (HFCS)
  const inHasHfcs = HFCS_REGEX.test(inText);
  const glHasHfcs = HFCS_REGEX.test(glText);
  const inHasSugar = !inHasHfcs && CANE_SUGAR_REGEX.test(inText);
  const glHasSugar = !glHasHfcs && CANE_SUGAR_REGEX.test(glText);

  if (inHasSugar && glHasHfcs) {
    return {
      winner: 'india',
      severity: 'positive',
      reason: `India uses regular sugar/sucrose while ${globalRegion} uses High Fructose Corn Syrup (HFCS) — cane sugar is less processed and generally preferred over HFCS.`,
    };
  }
  if (glHasSugar && inHasHfcs) {
    return {
      winner: 'global',
      severity: 'warning',
      reason: `${globalRegion} uses regular sugar/sucrose while India uses High Fructose Corn Syrup (HFCS) — cane sugar is less processed and generally preferred over HFCS.`,
    };
  }

  // 2. Cooking Oil / Fat base check
  const inHasCleanOil = CLEAN_OIL_REGEX.test(inText);
  const glHasCleanOil = CLEAN_OIL_REGEX.test(glText);
  const inHasCheapOil = CHEAP_OIL_REGEX.test(inText);
  const glHasCheapOil = CHEAP_OIL_REGEX.test(glText);

  if (inHasCleanOil && glHasCheapOil) {
    return {
      winner: 'india',
      severity: 'positive',
      reason: `India uses a cleaner oil base (e.g. sunflower/olive/coconut oil) while ${globalRegion} uses palm/hydrogenated fat.`,
    };
  }
  if (glHasCleanOil && inHasCheapOil) {
    return {
      winner: 'global',
      severity: 'critical',
      reason: `${globalRegion} uses a cleaner oil base (e.g. sunflower/rapeseed/olive oil) while the Indian pack uses palm/hydrogenated fat.`,
    };
  }

  // 3. Flagged additives / preservatives / artificial ingredients (ONLY count additives unique by canonical key)
  const inCanonKeys = new Set(
    indiaList.map((item) => canonicalizeIngredient(item).key).filter(Boolean)
  );
  const glCanonKeys = new Set(
    globalList.map((item) => canonicalizeIngredient(item).key).filter(Boolean)
  );
  const inUniqueAdditives = indiaList.filter((item) => {
    const key = canonicalizeIngredient(item).key;
    return key && !glCanonKeys.has(key) && ADDITIVE_REGEX.test(item);
  }).length;
  const glUniqueAdditives = globalList.filter((item) => {
    const key = canonicalizeIngredient(item).key;
    return key && !inCanonKeys.has(key) && ADDITIVE_REGEX.test(item);
  }).length;
  if (inUniqueAdditives < glUniqueAdditives) {
    return {
      winner: 'india',
      severity: 'positive',
      reason: `Indian list has fewer unique additives/artificial ingredients than the ${globalRegion} version.`,
    };
  }
  if (glUniqueAdditives < inUniqueAdditives) {
    return {
      winner: 'global',
      severity: 'warning',
      reason: `${globalRegion} list has fewer unique additives/artificial ingredients than the Indian version.`,
    };
  }

  // 4. Effectively matching primary composition (semantic canonical key match)
  const inCore = indiaList
    .slice(0, 3)
    .map((item) => canonicalizeIngredient(item).key)
    .join('|');
  const glCore = globalList
    .slice(0, 3)
    .map((item) => canonicalizeIngredient(item).key)
    .join('|');
  if (inCore && inCore === glCore) {
    return {
      winner: 'tie',
      severity: 'neutral',
      reason: 'Primary composition matches closely across both markets.',
    };
  }

  return {
    winner: 'tie',
    severity: 'neutral',
    reason: `Both lists are broadly comparable with minor regional naming or ingredient differences (highlighted above).`,
  };
}

export interface BuildVerdictParams {
  id: string;
  cacheKey: string;
  mode: AnalysisMode;
  scannedSide: 'india' | 'global';
  matchTier?: MatchTier;
  indiaVariantNotSold?: boolean;
  isSimilarSubstitute?: boolean;
  similarityDisclaimer?: string | null;
  extractionSource: ComparisonResult['extractionSource'];
  extracted: ExtractedProduct;
  globalTwin: GlobalCounterpart | null;
  pricing: PriceNormalization;
  indiaAlternatives: IndiaAlternative[];
  standardsAndDrivers?: StandardsAndDriversAnalysis | null;
  upstreamWarnings: string[];
}

/**
 * Step D: Multi-category comparison engine supporting:
 * - FMCG & Food (oil base, saturated fat, sodium, sugar -> Health Impact)
 * - Skincare (actives, fragrance-free vs fragranced -> Skin Safety & Actives)
 * - Clothing (GSM, denim oz, cotton % vs polyester, yarn ply / thread count)
 * - Electronics (chipset/SoC, battery, charging, warranty, in-box accessories)
 */
export function buildComparisonVerdict(params: BuildVerdictParams): ComparisonResult {
  const {
    id,
    cacheKey,
    mode,
    scannedSide,
    matchTier: inputMatchTier,
    indiaVariantNotSold = false,
    isSimilarSubstitute = false,
    similarityDisclaimer = null,
    extractionSource,
    extracted,
    globalTwin,
    pricing,
    indiaAlternatives,
    standardsAndDrivers = null,
    upstreamWarnings,
  } = params;

  const warnings: string[] = [...upstreamWarnings];
  const differences: ProductDifference[] = [];
  const healthMetrics: HealthOrQualityMetric[] = [];

  const dimensionLabel =
    extracted.category === 'packaged_food'
      ? 'Health & Ingredient Impact'
      : extracted.category === 'skincare'
        ? 'Skin Safety & Actives'
        : extracted.category === 'apparel'
          ? 'Fabric, GSM & Build Quality'
          : extracted.category === 'electronics'
            ? 'Hardware & Spec Parity'
            : 'Quality Comparison';

  if (indiaVariantNotSold && globalTwin) {
    const inrNote =
      pricing.globalTaxAdjustedInr !== null
        ? ` Estimated tax-adjusted cost is ~₹${pricing.globalTaxAdjustedInr.toLocaleString(
            'en-IN'
          )} (${formatCurrencySymbol(globalTwin.currency)}${globalTwin.priceOriginal?.toFixed(
            2
          )} in ${globalTwin.region}).`
        : '';

    return {
      id,
      cacheKey,
      cached: false,
      analyzedAt: new Date().toISOString(),
      mode,
      scannedSide,
      extractionSource,
      extracted,
      globalTwin,
      pricing,
      matchType: 'no_match',
      matchTier: inputMatchTier ?? 'no_match',
      overallScaleRating: 'fair',
      overallRating5: 'global_parity',
      qualityDelta: 'unknown',
      valueVerdict: 'fair_trade_off',
      verdictHeadline: 'Not Sold in India — Foreign Product',
      verdictSummary: `We identified this ${globalTwin.region} product (${globalTwin.brand} ${globalTwin.productName}), which does not appear to have an official Indian retail counterpart.${inrNote} Check comparable Indian alternatives below.`,
      healthOrQuality: {
        dimensionLabel,
        standing: 'unknown',
        badgeLabel: 'Foreign Product Only',
        summary:
          'No official Indian SKU found for direct spec comparison. Review alternatives available in India below.',
        keyMetrics: [],
      },
      differences: [],
      wageAffordability: null,
      standardsAndDrivers,
      indiaAlternatives,
      transparencyWarnings: Array.from(new Set(warnings)),
    };
  }

  if (!globalTwin) {
    warnings.push('No global retail counterpart could be confidently matched for this product.');
    if (!extracted.mrpInr) warnings.push('Indian MRP (₹) is missing — price parity cannot be calculated.');

    return {
      id,
      cacheKey,
      cached: false,
      analyzedAt: new Date().toISOString(),
      mode,
      scannedSide,
      extractionSource,
      extracted,
      globalTwin: null,
      pricing,
      matchType: 'no_match',
      matchTier: 'no_match',
      overallScaleRating: 'fair',
      overallRating5: 'global_parity',
      qualityDelta: 'unknown',
      valueVerdict: 'fair_trade_off',
      verdictHeadline: 'Insufficient Match Data',
      verdictSummary:
        'We captured the Indian product details, but could not verify a direct international retail twin yet. Try adding a barcode or brand + product name.',
      healthOrQuality: {
        dimensionLabel,
        standing: 'unknown',
        badgeLabel: 'Needs More Data',
        summary: 'Add ingredients, fabric GSM/blend, or chipset specs to score quality.',
        keyMetrics: [],
      },
      differences: [],
      wageAffordability: null,
      standardsAndDrivers,
      indiaAlternatives,
      transparencyWarnings: Array.from(new Set(warnings)),
    };
  }

  // 1. Match Type
  const indiaSku = extracted.skuOrBarcode?.replace(/\s+/g, '').toLowerCase();
  const globalSku = globalTwin.skuOrBarcode?.replace(/\s+/g, '').toLowerCase();
  const matchType: MatchType = isSimilarSubstitute
    ? 'similar_substitute'
    : indiaSku && globalSku && indiaSku === globalSku
      ? 'exact_sku'
      : 'closest_equivalent';

  if (matchType === 'similar_substitute') {
    warnings.push(
      similarityDisclaimer ||
        `Similar Product Comparison: Exact same product is not sold in ${globalTwin.region}. Comparing against a similar-spec alternative (${globalTwin.brand} ${globalTwin.productName}).`
    );
  } else if (matchType === 'closest_equivalent') {
    warnings.push(
      `Closest Global Equivalent: SKUs differ (${
        extracted.skuOrBarcode || 'no IN barcode'
      } vs ${globalTwin.skuOrBarcode || 'no global SKU'}). Regional specs and packs may vary.`
    );
  }

  // 2. Tax-Adjusted Price comparison
  if (pricing.indiaMrpInr !== null && pricing.globalTaxAdjustedInr !== null) {
    const rawStr =
      pricing.globalRawPrice !== null && pricing.globalCurrency
        ? `${formatCurrencySymbol(pricing.globalCurrency)}${pricing.globalRawPrice.toFixed(
            2
          )} → ₹${pricing.globalTaxAdjustedInr.toLocaleString('en-IN')}`
        : `₹${pricing.globalTaxAdjustedInr.toLocaleString('en-IN')}`;
    const pct = pricing.deltaPercent ?? 0;

    differences.push({
      attribute: 'Tax-Adjusted Price',
      indiaValue: `₹${pricing.indiaMrpInr.toLocaleString('en-IN')} (MRP incl. GST)`,
      globalValue: `${rawStr} (${globalTwin.region})`,
      impactSummary:
        pct < -10
          ? `India sticker is ${Math.abs(pct)}% cheaper after FX & tax normalization.`
          : pct > 10
            ? `India sticker is ${pct}% more expensive than the ${globalTwin.region} twin.`
            : `Nearly price-matched (${pct >= 0 ? '+' : ''}${pct}% variance).`,
      severity: pct <= -5 ? 'positive' : pct > 18 ? 'critical' : pct > 5 ? 'warning' : 'neutral',
    });
  } else {
    warnings.push(
      pricing.indiaMrpInr === null
        ? 'Indian MRP (₹) not provided — price verdict relies on quality/specs only.'
        : `Live ${globalTwin.region} shelf price unavailable — price comparison omitted.`
    );
  }

  // 3. Per-100g / Per-100ml Unit Price Check (FMCG & Skincare)
  const indiaPackGrams =
    parseWeightGrams(extracted.keySpecs['Net Weight'] ?? extracted.keySpecs['Volume']) ??
    parseWeightGrams(extracted.productName);
  const globalPackGrams =
    parseWeightGrams(
      globalTwin.packSize ?? globalTwin.keySpecs['Net Weight'] ?? globalTwin.keySpecs['Volume']
    ) ?? parseWeightGrams(globalTwin.productName);

  let unitDeltaPercent: number | null = null;
  if (
    indiaPackGrams &&
    globalPackGrams &&
    pricing.indiaMrpInr !== null &&
    pricing.globalTaxAdjustedInr !== null
  ) {
    const inPer100 = (pricing.indiaMrpInr / indiaPackGrams) * 100;
    const glPer100 = (pricing.globalTaxAdjustedInr / globalPackGrams) * 100;
    unitDeltaPercent = Math.round(((inPer100 - glPer100) / glPer100) * 100);
    if (Math.abs(indiaPackGrams - globalPackGrams) >= 20) {
      differences.push({
        attribute: 'Unit Price (per 100g/ml)',
        indiaValue: `₹${Math.round(inPer100)} (${indiaPackGrams}g/ml pack)`,
        globalValue: `₹${Math.round(glPer100)} (${globalPackGrams}g/ml pack)`,
        impactSummary:
          unitDeltaPercent > 15
            ? `Indian pack costs ${unitDeltaPercent}% more per 100g/ml once pack size is normalized.`
            : unitDeltaPercent < -15
              ? `Indian pack is ${Math.abs(unitDeltaPercent)}% cheaper per 100g/ml.`
              : 'Comparable unit pricing across pack sizes.',
        severity:
          unitDeltaPercent > 25 ? 'critical' : unitDeltaPercent > 10 ? 'warning' : 'positive',
      });
    }
  }

  // 4. Category-Specific Quality / Health / GSM / Hardware Scoring
  let downgradeScore = 0;
  let upgradeScore = 0;
  const inAllText = `${extracted.materialsOrIngredients.join(' ')} ${JSON.stringify(extracted.keySpecs)}`.toLowerCase();
  const glAllText = `${globalTwin.materialsOrIngredients.join(' ')} ${JSON.stringify(globalTwin.keySpecs)}`.toLowerCase();

  // --- FMCG & FOOD ---
  if (extracted.category === 'packaged_food') {
    const inOilSpec =
      extracted.keySpecs['Cooking Oil / Fat Base']?.trim() ||
      extracted.keySpecs['Cooking Oil']?.trim() ||
      '';
    const glOilSpec =
      globalTwin.keySpecs['Cooking Oil / Fat Base']?.trim() ||
      globalTwin.keySpecs['Cooking Oil']?.trim() ||
      '';
    const inOil = extractHumanOilBase(inOilSpec, inAllText);
    const glOil = extractHumanOilBase(glOilSpec, glAllText);
    const inOilLabel = inOil?.label ?? NOT_FOUND;
    const glOilLabel = glOil?.label ?? NOT_FOUND;

    if (inOil && glOil && inOil.tier === 'cheap' && glOil.tier === 'clean') {
      downgradeScore += 2;
      differences.push({
        attribute: 'Cooking Oil / Fat Base',
        indiaValue: inOilLabel,
        globalValue: glOilLabel,
        impactSummary: `${globalTwin.region} uses a lower saturated-fat oil (${glOilLabel}); India uses ${inOilLabel}.`,
        severity: 'critical',
        winner: 'global',
      });
      healthMetrics.push({
        label: 'Oil Base',
        indiaValue: inOilLabel,
        globalValue: glOilLabel,
        verdict: 'worse',
      });
    } else if (inOil && glOil && inOil.tier === 'clean' && glOil.tier === 'cheap') {
      upgradeScore += 1;
      differences.push({
        attribute: 'Cooking Oil / Fat Base',
        indiaValue: inOilLabel,
        globalValue: glOilLabel,
        impactSummary: `India uses a cleaner oil base (${inOilLabel}) compared to ${glOilLabel} in ${globalTwin.region}.`,
        severity: 'positive',
        winner: 'india',
      });
      healthMetrics.push({
        label: 'Oil Base',
        indiaValue: inOilLabel,
        globalValue: glOilLabel,
        verdict: 'better',
      });
    } else if (inOil && glOil && inOilLabel.toLowerCase() === glOilLabel.toLowerCase()) {
      differences.push({
        attribute: 'Cooking Oil / Fat Base',
        indiaValue: inOilLabel,
        globalValue: glOilLabel,
        impactSummary: `Both markets use the same oil / fat base (${inOilLabel}).`,
        severity: 'neutral',
        winner: 'tie',
      });
      healthMetrics.push({
        label: 'Oil Base',
        indiaValue: inOilLabel,
        globalValue: glOilLabel,
        verdict: 'same',
      });
    } else {
      differences.push({
        attribute: 'Cooking Oil / Fat Base',
        indiaValue: inOilLabel,
        globalValue: glOilLabel,
        impactSummary:
          !inOil && !glOil
            ? 'Oil / fat base not found on either label.'
            : !inOil || !glOil
              ? `Oil / fat base detected on only one market label (${inOil ? inOilLabel : glOilLabel}).`
              : 'Oil / fat base differs between regional recipes.',
        severity: 'neutral',
        winner: inOil && !glOil ? 'india' : !inOil && glOil ? 'global' : 'tie',
      });
    }

    const inSatFat = extractNumber(extracted.keySpecs['Saturated Fat / 100g']);
    const glSatFat = extractNumber(globalTwin.keySpecs['Saturated Fat / 100g']);
    if (inSatFat !== null && glSatFat !== null) {
      if (Math.abs(inSatFat - glSatFat) >= 2) {
        if (inSatFat > glSatFat * 1.8) downgradeScore += 2;
        if (inSatFat < glSatFat * 0.7) upgradeScore += 1;
        differences.push({
          attribute: 'Saturated Fat / 100g',
          indiaValue: `${inSatFat} g`,
          globalValue: `${glSatFat} g`,
          impactSummary:
            inSatFat > glSatFat
              ? `Indian pack has ${(inSatFat / Math.max(glSatFat, 0.1)).toFixed(1)}× more saturated fat per 100g.`
              : 'Indian pack has less saturated fat per 100g.',
          severity: inSatFat > glSatFat + 5 ? 'critical' : inSatFat > glSatFat ? 'warning' : 'positive',
          winner: inSatFat > glSatFat ? 'global' : 'india',
        });
      }
      healthMetrics.push({
        label: 'Sat. Fat / 100g',
        indiaValue: `${inSatFat} g`,
        globalValue: `${glSatFat} g`,
        verdict: inSatFat > glSatFat + 1.5 ? 'worse' : inSatFat < glSatFat - 1.5 ? 'better' : 'same',
      });
    }

    const inSodium = extractNumber(extracted.keySpecs['Sodium / 100g']);
    const glSodium = extractNumber(globalTwin.keySpecs['Sodium / 100g']);
    if (inSodium !== null && glSodium !== null) {
      const sodDiff = inSodium - glSodium;
      if (Math.abs(sodDiff) >= 80) {
        if (sodDiff > 100) downgradeScore += 1;
        if (sodDiff < -100) upgradeScore += 1;
      }
      differences.push({
        attribute: 'Sodium / 100g',
        indiaValue: `${inSodium} mg`,
        globalValue: `${glSodium} mg`,
        impactSummary:
          Math.abs(sodDiff) < 60
            ? 'Similar sodium level per 100g across both markets.'
            : sodDiff > 0
              ? `Indian pack contains ${Math.round((sodDiff / Math.max(glSodium, 1)) * 100)}% more sodium.`
              : 'Indian pack contains less sodium.',
        severity: sodDiff > 100 ? 'warning' : sodDiff < -60 ? 'positive' : 'neutral',
        winner: sodDiff > 60 ? 'global' : sodDiff < -60 ? 'india' : 'tie',
      });
      healthMetrics.push({
        label: 'Sodium / 100g',
        indiaValue: `${inSodium} mg`,
        globalValue: `${glSodium} mg`,
        verdict: sodDiff > 60 ? 'worse' : sodDiff < -60 ? 'better' : 'same',
      });
    } else {
      differences.push({
        attribute: 'Sodium / 100g',
        indiaValue: inSodium !== null ? `${inSodium} mg` : NOT_FOUND,
        globalValue: glSodium !== null ? `${glSodium} mg` : NOT_FOUND,
        impactSummary:
          inSodium === null && glSodium === null
            ? 'Sodium / 100g not found on either label.'
            : 'Sodium / 100g is available on only one market label.',
        severity: 'neutral',
        winner: inSodium !== null ? 'india' : glSodium !== null ? 'global' : 'tie',
      });
    }

    // FOSS Open Food Facts Nutri-Score comparison
    const inNutri = extracted.keySpecs['Nutri-Score']?.match(/Grade\s*([A-E])/i)?.[1]?.toUpperCase();
    const glNutri = globalTwin.keySpecs['Nutri-Score']?.match(/Grade\s*([A-E])/i)?.[1]?.toUpperCase();
    if (inNutri && glNutri) {
      const rank: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5 };
      const diffRank = rank[inNutri] - rank[glNutri];
      if (diffRank !== 0) {
        if (diffRank >= 2) downgradeScore += 1;
        if (diffRank <= -2) upgradeScore += 1;
        differences.push({
          attribute: 'Nutri-Score (Open Food Facts)',
          indiaValue: `Grade ${inNutri}`,
          globalValue: `Grade ${glNutri}`,
          impactSummary:
            diffRank > 0
              ? `Indian pack scores worse on Nutri-Score (${inNutri} vs ${glNutri}).`
              : `Indian pack scores better on Nutri-Score (${inNutri} vs ${glNutri}).`,
          severity: diffRank >= 2 ? 'critical' : diffRank > 0 ? 'warning' : 'positive',
        });
      }
      healthMetrics.push({
        label: 'Nutri-Score',
        indiaValue: `Grade ${inNutri}`,
        globalValue: `Grade ${glNutri}`,
        verdict: diffRank > 0 ? 'worse' : diffRank < 0 ? 'better' : 'same',
      });
    }

    // FOSS Open Food Facts NOVA Processing comparison
    const inNova = extracted.keySpecs['NOVA Processing']?.match(/Group\s*([1-4])/i)?.[1];
    const glNova = globalTwin.keySpecs['NOVA Processing']?.match(/Group\s*([1-4])/i)?.[1];
    if (inNova && glNova) {
      const nDiff = Number(inNova) - Number(glNova);
      if (nDiff !== 0) {
        differences.push({
          attribute: 'NOVA Processing Level',
          indiaValue: extracted.keySpecs['NOVA Processing'],
          globalValue: globalTwin.keySpecs['NOVA Processing'],
          impactSummary:
            nDiff > 0
              ? 'Indian version is more heavily processed on the NOVA scale.'
              : 'Indian version is less processed on the NOVA scale.',
          severity: nDiff > 0 ? 'warning' : 'positive',
        });
      }
      healthMetrics.push({
        label: 'NOVA Group',
        indiaValue: `Group ${inNova}`,
        globalValue: `Group ${glNova}`,
        verdict: nDiff > 0 ? 'worse' : nDiff < 0 ? 'better' : 'same',
      });
    }

    // Sugar / 100g comparison (mandatory for FMCG)
    const inSugar = extractNumber(extracted.keySpecs['Sugar / 100g']);
    const glSugar = extractNumber(globalTwin.keySpecs['Sugar / 100g']);
    if (inSugar !== null && glSugar !== null) {
      const sugarDiff = inSugar - glSugar;
      if (sugarDiff >= 6) downgradeScore += 2;
      else if (sugarDiff >= 2) downgradeScore += 1;
      else if (sugarDiff <= -4) upgradeScore += 1;
      differences.push({
        attribute: 'Sugar / 100g',
        indiaValue: `${inSugar} g`,
        globalValue: `${glSugar} g`,
        impactSummary:
          Math.abs(sugarDiff) < 2
            ? 'Similar sugar content per 100g across both markets.'
            : sugarDiff > 0
              ? `Indian pack has ${sugarDiff.toFixed(1)} g more sugar per 100g.`
              : `Indian pack has ${Math.abs(sugarDiff).toFixed(1)} g less sugar per 100g.`,
        severity:
          sugarDiff >= 6
            ? 'critical'
            : sugarDiff >= 2
              ? 'warning'
              : sugarDiff <= -2
                ? 'positive'
                : 'neutral',
        winner: sugarDiff >= 2 ? 'global' : sugarDiff <= -2 ? 'india' : 'tie',
      });
      healthMetrics.push({
        label: 'Sugar / 100g',
        indiaValue: `${inSugar} g`,
        globalValue: `${glSugar} g`,
        verdict:
          sugarDiff >= 2
            ? 'worse'
            : sugarDiff <= -2
              ? 'better'
              : 'same',
      });
    } else {
      differences.push({
        attribute: 'Sugar / 100g',
        indiaValue: inSugar !== null ? `${inSugar} g` : NOT_FOUND,
        globalValue: glSugar !== null ? `${glSugar} g` : NOT_FOUND,
        impactSummary:
          inSugar === null && glSugar === null
            ? 'Sugar / 100g not found on either label.'
            : 'Sugar / 100g is available on only one market label.',
        severity: 'neutral',
        winner: inSugar !== null ? 'india' : glSugar !== null ? 'global' : 'tie',
      });
    }

    // Protein / 100g comparison
    const inProtein = extractNumber(extracted.keySpecs['Protein / 100g']);
    const glProtein = extractNumber(globalTwin.keySpecs['Protein / 100g']);
    if (inProtein !== null && glProtein !== null) {
      if (Math.abs(inProtein - glProtein) >= 1.5) {
        if (inProtein <= glProtein - 1.5) downgradeScore += 1;
        else if (inProtein >= glProtein + 2) upgradeScore += 1;
        differences.push({
          attribute: 'Protein / 100g',
          indiaValue: `${inProtein} g`,
          globalValue: `${glProtein} g`,
          impactSummary:
            inProtein < glProtein
              ? `Indian pack provides ${(glProtein - inProtein).toFixed(1)} g less protein per 100g.`
              : `Indian pack provides ${(inProtein - glProtein).toFixed(1)} g more protein per 100g.`,
          severity: inProtein < glProtein ? 'warning' : 'positive',
        });
      }
      healthMetrics.push({
        label: 'Protein / 100g',
        indiaValue: `${inProtein} g`,
        globalValue: `${glProtein} g`,
        verdict:
          inProtein <= glProtein - 1.5
            ? 'worse'
            : inProtein >= glProtein + 1.5
              ? 'better'
              : 'same',
      });
    }

    // Total Fat / 100g comparison
    const inFat = extractNumber(extracted.keySpecs['Total Fat / 100g']);
    const glFat = extractNumber(globalTwin.keySpecs['Total Fat / 100g']);
    if (inFat !== null && glFat !== null && Math.abs(inFat - glFat) >= 3) {
      differences.push({
        attribute: 'Total Fat / 100g',
        indiaValue: `${inFat} g`,
        globalValue: `${glFat} g`,
        impactSummary:
          inFat > glFat
            ? `Indian pack has ${(inFat - glFat).toFixed(1)} g more total fat per 100g.`
            : `Indian pack has ${(glFat - inFat).toFixed(1)} g less total fat per 100g.`,
        severity: inFat > glFat ? 'warning' : 'positive',
      });
    }
  }

  // --- SKINCARE ---
  if (extracted.category === 'skincare') {
    const inFragranceSpec = extracted.keySpecs['Fragrance']?.trim() || '';
    const glFragranceSpec = globalTwin.keySpecs['Fragrance']?.trim() || '';
    const inFragranceFree = /fragrance[- ]free/i.test(inAllText);
    const glFragranceFree = /fragrance[- ]free/i.test(glAllText);
    if (!inFragranceFree && glFragranceFree && inAllText.includes('fragrance')) {
      downgradeScore += 1;
      differences.push({
        attribute: 'Fragrance / Sensitizers',
        indiaValue: !isMissingValue(inFragranceSpec) ? inFragranceSpec : 'Contains added fragrance',
        globalValue: 'Fragrance-Free',
        impactSummary:
          'Global version avoids fragrance, making it gentler for sensitive skin.',
        severity: 'warning',
        winner: 'global',
      });
      healthMetrics.push({
        label: 'Fragrance',
        indiaValue: 'Added Fragrance',
        globalValue: 'Fragrance-Free',
        verdict: 'worse',
      });
    } else if (inFragranceFree && glFragranceFree) {
      differences.push({
        attribute: 'Fragrance / Sensitizers',
        indiaValue: 'Fragrance-Free',
        globalValue: 'Fragrance-Free',
        impactSummary: 'Both versions are fragrance-free.',
        severity: 'neutral',
        winner: 'tie',
      });
      healthMetrics.push({
        label: 'Fragrance',
        indiaValue: 'Fragrance-Free',
        globalValue: 'Fragrance-Free',
        verdict: 'same',
      });
    } else {
      const inFragVal = !isMissingValue(inFragranceSpec) ? inFragranceSpec : NOT_FOUND;
      const glFragVal = !isMissingValue(glFragranceSpec) ? glFragranceSpec : NOT_FOUND;
      differences.push({
        attribute: 'Fragrance / Sensitizers',
        indiaValue: inFragVal,
        globalValue: glFragVal,
        impactSummary:
          inFragVal === NOT_FOUND && glFragVal === NOT_FOUND
            ? 'Fragrance / sensitizer info not found on either label.'
            : 'Fragrance details differ or are only verified on one label.',
        severity: 'neutral',
        winner:
          inFragVal !== NOT_FOUND && glFragVal === NOT_FOUND
            ? 'india'
            : inFragVal === NOT_FOUND && glFragVal !== NOT_FOUND
              ? 'global'
              : 'tie',
      });
    }

    const inActivesSpec = extracted.keySpecs['Key Actives']?.trim() || '';
    const glActivesSpec = globalTwin.keySpecs['Key Actives']?.trim() || '';
    const inHasCeramides = /ceramide/.test(inAllText);
    const glHasCeramides = /ceramide/.test(glAllText);
    if (inHasCeramides && glHasCeramides) {
      differences.push({
        attribute: 'Key Actives',
        indiaValue: !isMissingValue(inActivesSpec) ? inActivesSpec : 'Ceramide complex',
        globalValue: !isMissingValue(glActivesSpec) ? glActivesSpec : 'Ceramide complex',
        impactSummary: 'Core active ingredients match across India and global versions.',
        severity: 'neutral',
        winner: 'tie',
      });
      healthMetrics.push({
        label: 'Key Actives',
        indiaValue: 'Ceramides Match',
        globalValue: 'Ceramides Match',
        verdict: 'same',
      });
    } else {
      const inActVal = !isMissingValue(inActivesSpec) ? inActivesSpec : NOT_FOUND;
      const glActVal = !isMissingValue(glActivesSpec) ? glActivesSpec : NOT_FOUND;
      differences.push({
        attribute: 'Key Actives',
        indiaValue: inActVal,
        globalValue: glActVal,
        impactSummary:
          inActVal === NOT_FOUND && glActVal === NOT_FOUND
            ? 'Key actives not found on either label.'
            : inActVal === NOT_FOUND || glActVal === NOT_FOUND
              ? 'Key actives verified on only one market label.'
              : inActVal.toLowerCase() === glActVal.toLowerCase()
                ? 'Matching active ingredients across both markets.'
                : 'Active ingredients differ between regional formulas.',
        severity: 'neutral',
        winner:
          inActVal !== NOT_FOUND && glActVal === NOT_FOUND
            ? 'india'
            : inActVal === NOT_FOUND && glActVal !== NOT_FOUND
              ? 'global'
              : 'tie',
      });
    }
  }

  // --- CLOTHING (Mandatory: Fabric Blend %, GSM, Country of Origin) ---
  if (extracted.category === 'apparel') {
    const inGsm =
      extractNumber(extracted.keySpecs['Fabric GSM']) ??
      (extracted.materialsOrIngredients.join(' ').match(/(\d{3})\s*gsm/i)?.[1]
        ? Number(extracted.materialsOrIngredients.join(' ').match(/(\d{3})\s*gsm/i)?.[1])
        : null);
    const glGsm =
      extractNumber(globalTwin.keySpecs['Fabric GSM']) ??
      (globalTwin.materialsOrIngredients.join(' ').match(/(\d{3})\s*gsm/i)?.[1]
        ? Number(globalTwin.materialsOrIngredients.join(' ').match(/(\d{3})\s*gsm/i)?.[1])
        : null);

    if (inGsm !== null && glGsm !== null) {
      if (inGsm < glGsm - 15) downgradeScore += 2;
      if (inGsm > glGsm + 15) upgradeScore += 1;
      const gsmWinner: 'india' | 'global' | 'tie' =
        inGsm > glGsm + 10 ? 'india' : inGsm < glGsm - 10 ? 'global' : 'tie';
      differences.push({
        attribute: 'Fabric GSM (Weight)',
        indiaValue: `${inGsm} GSM`,
        globalValue: `${glGsm} GSM`,
        impactSummary:
          inGsm < glGsm - 10
            ? `Indian garment is ${glGsm - inGsm} GSM thinner — less opaque, faster wear & collar sag.`
            : inGsm > glGsm + 10
              ? `Indian garment is ${inGsm - glGsm} GSM thicker.`
              : 'Equivalent fabric weight across both markets.',
        severity:
          inGsm < glGsm - 30
            ? 'critical'
            : inGsm < glGsm - 10
              ? 'warning'
              : inGsm > glGsm + 10
                ? 'positive'
                : 'neutral',
        winner: gsmWinner,
      });
      healthMetrics.push({
        label: 'Fabric GSM',
        indiaValue: `${inGsm} GSM`,
        globalValue: `${glGsm} GSM`,
        verdict: inGsm < glGsm - 15 ? 'worse' : inGsm > glGsm + 15 ? 'better' : 'same',
      });
    } else {
      differences.push({
        attribute: 'Fabric GSM (Weight)',
        indiaValue: inGsm !== null ? `${inGsm} GSM` : NOT_FOUND,
        globalValue: glGsm !== null ? `${glGsm} GSM` : NOT_FOUND,
        impactSummary:
          inGsm === null && glGsm === null
            ? 'Fabric GSM not found on either listing.'
            : 'Fabric GSM is verified on only one market listing.',
        severity: 'neutral',
        winner: inGsm !== null ? 'india' : glGsm !== null ? 'global' : 'tie',
      });
    }

    const inCotton = extractPercent(inAllText, 'cotton');
    const glCotton = extractPercent(glAllText, 'cotton');
    const inBlendSpec = extracted.keySpecs['Fabric Blend']?.trim() || '';
    const glBlendSpec = globalTwin.keySpecs['Fabric Blend']?.trim() || '';

    if (inCotton !== null && glCotton !== null) {
      const diff = inCotton - glCotton;
      if (diff < -10) downgradeScore += 2;
      if (diff > 10) upgradeScore += 1;
      const cottonWinner: 'india' | 'global' | 'tie' =
        Math.abs(diff) <= 2 ? 'tie' : diff > 2 ? 'india' : 'global';
      const cottonSeverity: DifferenceSeverity =
        Math.abs(diff) <= 2
          ? 'neutral'
          : diff > 2
            ? 'positive'
            : diff < -15
              ? 'critical'
              : 'warning';
      differences.push({
        attribute: 'Fabric Blend (Cotton / Fiber %)',
        indiaValue: !isMissingValue(inBlendSpec) ? inBlendSpec : `${inCotton}% Cotton`,
        globalValue: !isMissingValue(glBlendSpec) ? glBlendSpec : `${glCotton}% Cotton`,
        impactSummary:
          Math.abs(diff) <= 2
            ? 'Identical natural fiber percentage across both markets.'
            : diff > 2
              ? `India has ${diff}% more natural cotton than ${globalTwin.region}.`
              : `India has ${Math.abs(diff)}% less natural cotton (more synthetic blend) than ${globalTwin.region}.`,
        severity: cottonSeverity,
        winner: cottonWinner,
      });
      healthMetrics.push({
        label: 'Cotton %',
        indiaValue: `${inCotton}% Cotton`,
        globalValue: `${glCotton}% Cotton`,
        verdict: diff < -10 ? 'worse' : diff > 10 ? 'better' : 'same',
      });
    } else {
      const inBlendVal = !isMissingValue(inBlendSpec)
        ? inBlendSpec
        : inCotton !== null
          ? `${inCotton}% Cotton`
          : NOT_FOUND;
      const glBlendVal = !isMissingValue(glBlendSpec)
        ? glBlendSpec
        : glCotton !== null
          ? `${glCotton}% Cotton`
          : NOT_FOUND;
      differences.push({
        attribute: 'Fabric Blend (Cotton / Fiber %)',
        indiaValue: inBlendVal,
        globalValue: glBlendVal,
        impactSummary:
          inBlendVal === NOT_FOUND && glBlendVal === NOT_FOUND
            ? 'Exact fabric blend % not found on either listing — upload a care-tag or composition screenshot for exact comparison.'
            : inBlendVal === NOT_FOUND || glBlendVal === NOT_FOUND
              ? 'Fabric blend is verified on only one market listing.'
              : 'Fabric blend percentages could not be compared directly — verify the composition labels.',
        severity: 'neutral',
        winner:
          inBlendVal !== NOT_FOUND && glBlendVal === NOT_FOUND
            ? 'india'
            : inBlendVal === NOT_FOUND && glBlendVal !== NOT_FOUND
              ? 'global'
              : 'tie',
      });
    }

    const inYarn = extracted.keySpecs['Thread Count / Yarn'];
    const glYarn = globalTwin.keySpecs['Thread Count / Yarn'];
    if (inYarn || glYarn) {
      const inIs1Ply = /1-ply|single/i.test(inYarn || inAllText);
      const glIs2Ply = /2-ply|double/i.test(glYarn || glAllText);
      if (inIs1Ply && glIs2Ply) downgradeScore += 1;
      differences.push({
        attribute: 'Thread Count / Yarn Ply',
        indiaValue: inYarn || NOT_FOUND,
        globalValue: glYarn || NOT_FOUND,
        impactSummary:
          inIs1Ply && glIs2Ply
            ? 'Global twin uses tighter 2-ply combed yarn for smoother feel and longer wash life.'
            : 'Compare yarn ply and twist for durability.',
        severity: inIs1Ply && glIs2Ply ? 'warning' : 'neutral',
        winner: inIs1Ply && glIs2Ply ? 'global' : 'tie',
      });
      healthMetrics.push({
        label: 'Yarn / Ply',
        indiaValue: inYarn || NOT_FOUND,
        globalValue: glYarn || NOT_FOUND,
        verdict: inIs1Ply && glIs2Ply ? 'worse' : 'same',
      });
    }

    if (extracted.keySpecs['Collar Build'] || globalTwin.keySpecs['Collar Build']) {
      differences.push({
        attribute: 'Stitching & Collar Build',
        indiaValue: extracted.keySpecs['Collar Build'] || NOT_FOUND,
        globalValue: globalTwin.keySpecs['Collar Build'] || NOT_FOUND,
        impactSummary:
          /single/i.test(extracted.keySpecs['Collar Build'] || '') &&
          /double/i.test(globalTwin.keySpecs['Collar Build'] || '')
            ? 'Single-stitched collar loses shape ("bacon neck") sooner than double-ribbed global collar.'
            : 'Compare stitching and collar construction.',
        severity:
          /single/i.test(extracted.keySpecs['Collar Build'] || '') &&
          /double/i.test(globalTwin.keySpecs['Collar Build'] || '')
            ? 'warning'
            : 'neutral',
      });
    }
  }

  // --- ELECTRONICS (Mandatory: Chipset, RAM/Storage, Body Material, Battery) ---
  if (extracted.category === 'electronics') {
    const inChip = extracted.keySpecs['Chipset / SoC']?.trim() || '';
    const glChip = globalTwin.keySpecs['Chipset / SoC']?.trim() || '';
    if (!isMissingValue(inChip) && !isMissingValue(glChip)) {
      const exynosVsSnapdragon =
        /exynos/i.test(inChip) && /snapdragon/i.test(glChip);
      if (exynosVsSnapdragon) downgradeScore += 3;
      differences.push({
        attribute: 'Chipset / SoC',
        indiaValue: inChip,
        globalValue: glChip,
        impactSummary: exynosVsSnapdragon
          ? 'Major hardware downgrade: US gets Qualcomm Snapdragon 8 Gen 3 with superior 5G modem efficiency & sustained thermals; India gets Exynos 2400.'
          : 'Equivalent processor tier across both regions.',
        severity: exynosVsSnapdragon ? 'critical' : 'neutral',
        winner: exynosVsSnapdragon ? 'global' : 'tie',
      });
      healthMetrics.push({
        label: 'Processor / SoC',
        indiaValue: inChip,
        globalValue: glChip,
        verdict: exynosVsSnapdragon ? 'worse' : 'same',
      });
    } else {
      differences.push({
        attribute: 'Chipset / SoC',
        indiaValue: !isMissingValue(inChip) ? inChip : NOT_FOUND,
        globalValue: !isMissingValue(glChip) ? glChip : NOT_FOUND,
        impactSummary:
          isMissingValue(inChip) && isMissingValue(glChip)
            ? 'Chipset / SoC not found on either listing.'
            : 'Chipset / SoC verified on only one market listing.',
        severity: 'neutral',
        winner:
          !isMissingValue(inChip) && isMissingValue(glChip)
            ? 'india'
            : isMissingValue(inChip) && !isMissingValue(glChip)
              ? 'global'
              : 'tie',
      });
    }

    const inRam = extracted.keySpecs['RAM / Storage']?.trim() || '';
    const glRam = globalTwin.keySpecs['RAM / Storage']?.trim() || '';
    const inRamVal = !isMissingValue(inRam) ? inRam : NOT_FOUND;
    const glRamVal = !isMissingValue(glRam) ? glRam : NOT_FOUND;
    differences.push({
      attribute: 'RAM / Storage',
      indiaValue: inRamVal,
      globalValue: glRamVal,
      impactSummary:
        inRamVal === NOT_FOUND && glRamVal === NOT_FOUND
          ? 'RAM / Storage not found on either listing.'
          : inRamVal === NOT_FOUND || glRamVal === NOT_FOUND
            ? 'RAM / Storage verified on only one market listing.'
            : inRamVal.toLowerCase() === glRamVal.toLowerCase()
              ? 'Same RAM / Storage configuration across both markets.'
              : 'Memory or storage configuration differs between regional variants.',
      severity: 'neutral',
      winner:
        inRamVal !== NOT_FOUND && glRamVal === NOT_FOUND
          ? 'india'
          : inRamVal === NOT_FOUND && glRamVal !== NOT_FOUND
            ? 'global'
            : 'tie',
    });

    const inThermals = extracted.keySpecs['Modem / Thermals'];
    const glThermals = globalTwin.keySpecs['Modem / Thermals'];
    if (inThermals && glThermals) {
      differences.push({
        attribute: 'Modem & Thermal Efficiency',
        indiaValue: inThermals,
        globalValue: glThermals,
        impactSummary:
          'Impacts real-world 5G battery life and heat during Indian summers.',
        severity: /higher idle/i.test(inThermals) ? 'warning' : 'neutral',
      });
      healthMetrics.push({
        label: '5G / Thermals',
        indiaValue: inThermals,
        globalValue: glThermals,
        verdict: /higher idle/i.test(inThermals) ? 'worse' : 'same',
      });
    }

    const inBattery = extracted.keySpecs['Battery / Charging']?.trim() || '';
    const glBattery = globalTwin.keySpecs['Battery / Charging']?.trim() || '';
    differences.push({
      attribute: 'Battery / Charging',
      indiaValue: !isMissingValue(inBattery) ? inBattery : NOT_FOUND,
      globalValue: !isMissingValue(glBattery) ? glBattery : NOT_FOUND,
      impactSummary:
        isMissingValue(inBattery) && isMissingValue(glBattery)
          ? 'Battery / Charging details not found on either listing.'
          : 'Check whether a fast charger brick is bundled or sold separately.',
      severity: 'neutral',
    });

    // Body / Build Material comparison (plastic/polycarbonate vs aluminum/titanium/glass)
    const inBody = extracted.keySpecs['Body / Build Material']?.trim() || '';
    const glBody = globalTwin.keySpecs['Body / Build Material']?.trim() || '';
    if (!isMissingValue(inBody) && !isMissingValue(glBody)) {
      const sameBody =
        inBody.toLowerCase().replace(/\s+/g, '') ===
        glBody.toLowerCase().replace(/\s+/g, '');
      const plasticDowngrade =
        !sameBody &&
        /(plastic|polycarbonate)/i.test(inBody) &&
        /(aluminum|aluminium|metal|titanium|stainless|glass)/i.test(glBody);
      if (plasticDowngrade) downgradeScore += 2;
      differences.push({
        attribute: 'Body / Build Material',
        indiaValue: inBody,
        globalValue: glBody,
        impactSummary: plasticDowngrade
          ? 'Build compromise: India variant uses plastic/polycarbonate while the global version uses a metal/glass/titanium chassis.'
          : sameBody
            ? 'Identical chassis and build materials across both markets.'
            : 'Body or frame material differs between regional variants.',
        severity: plasticDowngrade ? 'critical' : sameBody ? 'neutral' : 'warning',
        winner: plasticDowngrade ? 'global' : 'tie',
      });
      healthMetrics.push({
        label: 'Body Material',
        indiaValue: inBody,
        globalValue: glBody,
        verdict: plasticDowngrade ? 'worse' : 'same',
      });
    } else {
      differences.push({
        attribute: 'Body / Build Material',
        indiaValue: !isMissingValue(inBody) ? inBody : NOT_FOUND,
        globalValue: !isMissingValue(glBody) ? glBody : NOT_FOUND,
        impactSummary:
          isMissingValue(inBody) && isMissingValue(glBody)
            ? 'Body / Build Material not found on either listing.'
            : 'Body / Build Material verified on only one market listing.',
        severity: 'neutral',
      });
    }
  }

  // 5. Country of Origin (ALWAYS emitted across all categories)
  {
    const inOrig = !isMissingValue(extracted.countryOfOrigin)
      ? extracted.countryOfOrigin!.trim()
      : NOT_FOUND;
    const glOrig = !isMissingValue(globalTwin.countryOfOrigin)
      ? globalTwin.countryOfOrigin!.trim()
      : NOT_FOUND;
    const bothKnown = inOrig !== NOT_FOUND && glOrig !== NOT_FOUND;
    const originsDiffer =
      bothKnown && inOrig.toLowerCase() !== glOrig.toLowerCase();
    differences.push({
      attribute: 'Country of Origin',
      indiaValue: inOrig,
      globalValue: glOrig,
      impactSummary:
        !bothKnown
          ? inOrig === NOT_FOUND && glOrig === NOT_FOUND
            ? 'Country of origin not found on either listing.'
            : 'Country of origin verified on only one market listing.'
          : originsDiffer
            ? `Manufactured in different countries (${inOrig} vs ${glOrig}).`
            : 'Manufactured in the same country.',
      severity: originsDiffer && extracted.category === 'apparel' ? 'warning' : 'neutral',
      winner: 'tie',
    });
  }

  // 6. Additional Category Specs (dynamic union so Fabric GSM/Blend, Nutrients,
  // Chipset/RAM/Storage/Display/Warranty, Actives/SPF, etc. always display)
  const coveredSpecKeys = new Set([
    'cooking oil',
    'cooking oil / fat base',
    'saturated fat / 100g',
    'sodium / 100g',
    'sugar / 100g',
    'protein / 100g',
    'total fat / 100g',
    'nutri-score',
    'nova processing',
    'fragrance',
    'key actives',
    'fabric gsm',
    'fabric blend',
    'thread count / yarn',
    'collar build',
    'chipset / soc',
    'ram / storage',
    'modem / thermals',
    'battery / charging',
    'body / build material',
  ]);
  const specMap = new Map<string, { label: string; inVal?: string; glVal?: string }>();
  for (const [k, v] of Object.entries(extracted.keySpecs)) {
    const lk = k.trim().toLowerCase();
    if (coveredSpecKeys.has(lk) || !v?.trim()) continue;
    specMap.set(lk, { label: k.trim(), inVal: v.trim() });
  }
  for (const [k, v] of Object.entries(globalTwin.keySpecs)) {
    const lk = k.trim().toLowerCase();
    if (coveredSpecKeys.has(lk) || !v?.trim()) continue;
    const existing = specMap.get(lk);
    if (existing) {
      existing.glVal = v.trim();
    } else {
      specMap.set(lk, { label: k.trim(), glVal: v.trim() });
    }
  }
  let dynamicRowsAdded = 0;
  for (const entry of specMap.values()) {
    if (dynamicRowsAdded >= 8) break;
    const inHas = Boolean(entry.inVal && !isMissingValue(entry.inVal));
    const glHas = Boolean(entry.glVal && !isMissingValue(entry.glVal));
    const inStr = inHas ? entry.inVal! : NOT_FOUND;
    const glStr = glHas ? entry.glVal! : NOT_FOUND;
    const bothPresent = inHas && glHas;
    const sameVal =
      bothPresent &&
      inStr.toLowerCase().replace(/\s+/g, '') ===
        glStr.toLowerCase().replace(/\s+/g, '');

    let rowSeverity: DifferenceSeverity = 'neutral';
    let rowWinner: 'india' | 'global' | 'tie' = 'tie';
    let rowReason = '';

    if (!bothPresent) {
      rowWinner = inHas ? 'india' : glHas ? 'global' : 'tie';
      rowSeverity = 'neutral';
      rowReason = inHas
        ? `India listing provides verified ${entry.label} info while ${globalTwin.region} is Not Found.`
        : glHas
          ? `${globalTwin.region} listing provides verified ${entry.label} info while India is Not Found.`
          : `${entry.label} not found on either market label.`;
    } else if (sameVal) {
      rowWinner = 'tie';
      rowSeverity = 'neutral';
      rowReason = 'Matches the global counterpart spec.';
    } else if (/(energy|calori|kcal)/i.test(entry.label)) {
      const inNum = extractNumber(inStr);
      const glNum = extractNumber(glStr);
      if (inNum !== null && glNum !== null) {
        const diff = Math.abs(inNum - glNum);
        const pct = (diff / Math.max(inNum, glNum, 1)) * 100;
        if (diff <= 5 || pct < 5) {
          rowWinner = 'tie';
          rowSeverity = 'neutral';
          rowReason = `Nearly identical calorie content (${inNum} vs ${glNum} kcal — negligible difference).`;
        } else {
          rowWinner = inNum < glNum ? 'india' : 'global';
          rowSeverity = inNum < glNum ? 'positive' : 'warning';
          rowReason = `${
            inNum < glNum ? 'India' : globalTwin.region
          } has lower calories (${Math.min(inNum, glNum)} vs ${Math.max(inNum, glNum)} kcal).`;
        }
      } else {
        rowWinner = 'tie';
        rowSeverity = 'neutral';
        rowReason = 'Energy values differ slightly between regional labels.';
      }
    } else {
      rowWinner = 'tie';
      rowSeverity = 'neutral';
      rowReason = `${entry.label} differs between regional variants (differences highlighted above).`;
    }

    differences.push({
      attribute: entry.label,
      indiaValue: inStr,
      globalValue: glStr,
      impactSummary: rowReason,
      severity: rowSeverity,
      winner: rowWinner,
    });
    dynamicRowsAdded++;
  }

  // 7. Top Materials / Ingredients / Specs Summary Row (ALWAYS emitted)
  const formulaEval = evaluateIngredientListDifference(
    extracted.materialsOrIngredients,
    globalTwin.materialsOrIngredients,
    globalTwin.region
  );

  differences.push({
    attribute:
      extracted.category === 'skincare'
        ? 'Top INCI Ingredients'
        : extracted.category === 'apparel'
          ? 'Material Spec List'
          : extracted.category === 'electronics'
            ? 'Core Hardware List'
            : extracted.category === 'packaged_food'
              ? 'Top Ingredients'
              : 'Materials / Composition',
    indiaValue:
      extracted.materialsOrIngredients.slice(0, 5).join(', ') || NOT_FOUND,
    globalValue:
      globalTwin.materialsOrIngredients.slice(0, 5).join(', ') || NOT_FOUND,
    impactSummary: formulaEval.reason,
    severity: formulaEval.severity,
    winner: formulaEval.winner,
  });

  // 7b. Quality Delta determination (strict: only 'match' when verified substantive data exists on BOTH sides)
  const hasVerifiedComparisonData = (() => {
    const inMats = extracted.materialsOrIngredients.filter(
      (m) => !isMissingValue(m)
    );
    const glMats = globalTwin.materialsOrIngredients.filter(
      (m) => !isMissingValue(m)
    );
    if (extracted.category === 'apparel') {
      const inHasPct = /\d+\s*%/.test(inAllText);
      const glHasPct = /\d+\s*%/.test(glAllText);
      const inHasGsm =
        extractNumber(extracted.keySpecs['Fabric GSM']) !== null;
      const glHasGsm =
        extractNumber(globalTwin.keySpecs['Fabric GSM']) !== null;
      return (inHasPct && glHasPct) || (inHasGsm && glHasGsm);
    }
    if (
      extracted.category === 'packaged_food' ||
      extracted.category === 'skincare'
    ) {
      return inMats.length >= 2 && glMats.length >= 2;
    }
    if (extracted.category === 'electronics') {
      const keys = ['Chipset / SoC', 'Body / Build Material', 'RAM / Storage'];
      return keys.some(
        (k) =>
          !isMissingValue(extracted.keySpecs[k]) &&
          !isMissingValue(globalTwin.keySpecs[k])
      );
    }
    return inMats.length > 0 && glMats.length > 0;
  })();

  let qualityDelta: QualityDelta = 'unknown';
  if (downgradeScore >= 3) {
    qualityDelta = 'significantly_downgraded';
  } else if (downgradeScore >= 1) {
    qualityDelta = 'slightly_downgraded';
  } else if (hasVerifiedComparisonData) {
    qualityDelta = 'match';
  }

  // 8. Build Health / Quality Assessment Object
  let healthOrQuality: HealthOrQualityAssessment;
  if (qualityDelta === 'significantly_downgraded') {
    healthOrQuality = {
      dimensionLabel,
      standing: 'unhealthier_or_worse',
      badgeLabel:
        extracted.category === 'packaged_food'
          ? 'Unhealthier in India'
          : extracted.category === 'apparel'
            ? 'Weaker Fabric / Lower GSM'
            : extracted.category === 'electronics'
              ? 'Inferior Hardware Spec'
              : 'Lower Formula Quality',
      summary:
        extracted.category === 'packaged_food'
          ? 'Significantly worse nutritional/ingredient profile than the global twin (higher saturated fat/sodium or cheaper palm oil base).'
          : extracted.category === 'apparel'
            ? 'Lower GSM weight, higher synthetic polyester ratio, or lighter yarn ply compared to the global version.'
            : extracted.category === 'electronics'
              ? 'Key internal silicon or component downgrade compared to the global counterpart sold at a comparable or lower price.'
              : 'Notable quality downgrade relative to the global version.',
      keyMetrics: healthMetrics,
    };
  } else if (qualityDelta === 'slightly_downgraded') {
    healthOrQuality = {
      dimensionLabel,
      standing: 'compromised',
      badgeLabel:
        extracted.category === 'packaged_food'
          ? 'Slightly Less Healthy'
          : 'Minor Quality Compromise',
      summary:
        'A few compromises exist in formulation, fiber blend, or component spec versus the global counterpart.',
      keyMetrics: healthMetrics,
    };
  } else if (upgradeScore > 0) {
    healthOrQuality = {
      dimensionLabel,
      standing: 'healthier_or_better',
      badgeLabel: 'Better in India',
      summary: 'Indian variant actually scores ahead on one or more quality metrics.',
      keyMetrics: healthMetrics,
    };
  } else if (qualityDelta === 'match') {
    healthOrQuality = {
      dimensionLabel,
      standing: 'equivalent',
      badgeLabel:
        extracted.category === 'packaged_food'
          ? 'Same Health Profile'
          : 'Same Global Quality',
      summary: 'Core ingredients, fabric specs, or hardware match the global benchmark.',
      keyMetrics: healthMetrics,
    };
  } else {
    healthOrQuality = {
      dimensionLabel,
      standing: 'unknown',
      badgeLabel: 'Partial Data',
      summary:
        'Add exact ingredients, fabric GSM/cotton %, or chipset specs to unlock a full health/quality score.',
      keyMetrics: healthMetrics,
    };
  }

  // 9. Value & Quality Rating determination (aligned with 5-level spectrum)
  const effectivePriceDelta = unitDeltaPercent ?? pricing.deltaPercent;
  let valueVerdict: ValueVerdict = 'fair_trade_off';
  let verdictHeadline = 'Regional Difference — Compare What Matters';
  let verdictSummary = '';

  if (
    qualityDelta === 'match' &&
    (effectivePriceDelta === null || effectivePriceDelta <= 12)
  ) {
    valueVerdict = 'great_deal';
    verdictHeadline =
      effectivePriceDelta !== null && effectivePriceDelta <= -10
        ? 'Better Value in India'
        : 'Global Quality & Price Parity';
    verdictSummary =
      effectivePriceDelta !== null && effectivePriceDelta < 0
        ? `Same core quality as the ${globalTwin.region} twin at ~${Math.abs(
            effectivePriceDelta
          )}% less after tax adjustment.`
        : `Equivalent quality to the ${globalTwin.region} twin at closely aligned Indian retail pricing.`;
  } else if (
    (effectivePriceDelta !== null && effectivePriceDelta >= 20) ||
    (qualityDelta === 'significantly_downgraded' &&
      effectivePriceDelta !== null &&
      effectivePriceDelta > -10)
  ) {
    valueVerdict = 'overpaying_skip';
    verdictHeadline = 'Overpriced Gap — Paying More for Less';
    verdictSummary =
      qualityDelta === 'significantly_downgraded' &&
      effectivePriceDelta !== null &&
      effectivePriceDelta > 0
        ? `Double gap: ~${effectivePriceDelta}% higher price than the ${globalTwin.region} twin alongside downgraded ${
            extracted.category === 'apparel'
              ? 'fabric GSM & blend'
              : extracted.category === 'electronics'
                ? 'hardware/chipset'
                : 'ingredients'
          }. Check stronger Indian alternatives below.`
        : effectivePriceDelta !== null && effectivePriceDelta >= 20
          ? `About ${effectivePriceDelta}% pricier than the ${globalTwin.region} counterpart without a quality upgrade. See better Indian picks below.`
          : `Downgraded relative to the ${globalTwin.region} twin without a matching discount.`;
  } else if (qualityDelta === 'significantly_downgraded') {
    valueVerdict = 'fair_trade_off';
    verdictHeadline = 'Value-Tuned — Lower Price, Different Spec';
    verdictSummary = `Lower sticker price in India paired with a different ${
      extracted.category === 'packaged_food' ? 'recipe & ingredient profile' : 'build spec'
    } vs the ${globalTwin.region} twin. Check cleaner Indian alternatives below.`;
  } else if (qualityDelta === 'slightly_downgraded') {
    valueVerdict = 'fair_trade_off';
    verdictHeadline =
      effectivePriceDelta !== null && effectivePriceDelta <= -5
        ? 'Value-Tuned — Minor Regional Tweaks'
        : 'Regional Difference — Compare Both Sides';
    verdictSummary = `Minor regional differences versus the ${globalTwin.region} twin; see which side wins on each spec below.`;
  } else {
    valueVerdict =
      effectivePriceDelta !== null && effectivePriceDelta <= -10
        ? 'great_deal'
        : effectivePriceDelta !== null && effectivePriceDelta > 20
          ? 'overpaying_skip'
          : 'fair_trade_off';
    verdictHeadline =
      valueVerdict === 'great_deal'
        ? 'Better Value in India — Strong Local Price'
        : valueVerdict === 'overpaying_skip'
          ? 'Overpriced Gap vs Global Twin'
          : 'Regional Difference — Partial Data Match';
    verdictSummary = `Evaluated against the ${globalTwin.region} reference listing. See better-value Indian options below.`;
  }

  if (globalTwin.region === 'US') {
    warnings.push(
      'US retail price is typically pre-tax; an estimated 8.5% US sales tax is added for apples-to-apples comparison with GST-inclusive Indian MRP.'
    );
  } else if (globalTwin.region === 'CA') {
    warnings.push(
      'Canada retail price is typically pre-tax; an estimated 10% GST/HST is added for apples-to-apples comparison with GST-inclusive Indian MRP.'
    );
  }
  if (pricing.fxSource === 'unavailable') {
    warnings.push(
      'Live FX exchange rate APIs were unreachable — foreign price conversion is Not Found.'
    );
  }

  // Priority-sort differences: keep price rows first, then critical -> warning -> positive -> neutral
  const severityRank: Record<DifferenceSeverity, number> = {
    critical: 1,
    warning: 2,
    positive: 3,
    neutral: 4,
  };
  const sortedDifferences = [...differences]
    .map((d) => {
      const inMissing = isMissingValue(d.indiaValue);
      const glMissing = isMissingValue(d.globalValue);
      const inNorm = d.indiaValue.toLowerCase().replace(/\s+/g, '');
      const glNorm = d.globalValue.toLowerCase().replace(/\s+/g, '');
      const valuesIdentical = !inMissing && !glMissing && inNorm === glNorm;

      let derivedWinner: 'india' | 'global' | 'tie' = d.winner ?? 'tie';
      let derivedSeverity: DifferenceSeverity = d.severity;

      if (valuesIdentical) {
        derivedWinner = 'tie';
        if (derivedSeverity === 'positive') {
          derivedSeverity = 'neutral';
        }
      } else if (!d.winner) {
        if (!inMissing && glMissing) derivedWinner = 'india';
        else if (inMissing && !glMissing) derivedWinner = 'global';
        else if (d.severity === 'positive') derivedWinner = 'india';
        else if (d.severity === 'critical') derivedWinner = 'global';
        else derivedWinner = 'tie';
      }
      return { ...d, severity: derivedSeverity, winner: derivedWinner };
    })
    .sort((a, b) => {
      const aIsPrice = /tax-adjusted price|unit price/i.test(a.attribute);
      const bIsPrice = /tax-adjusted price|unit price/i.test(b.attribute);
      if (aIsPrice && !bIsPrice) return -1;
      if (!aIsPrice && bIsPrice) return 1;
      return severityRank[a.severity] - severityRank[b.severity];
    });

  // Build full side-by-side ingredient comparison using human-friendly canonical keys
  const indiaIngredients = extracted.materialsOrIngredients.filter(
    (item) => !isMissingValue(item)
  );
  const globalIngredients = globalTwin.materialsOrIngredients.filter(
    (item) => !isMissingValue(item)
  );
  let ingredientComparison: IngredientComparison | null = null;

  if (
    extracted.category === 'packaged_food' ||
    extracted.category === 'skincare' ||
    extracted.category === 'apparel' ||
    indiaIngredients.length > 0 ||
    globalIngredients.length > 0
  ) {
    const inNormSet = new Set(
      indiaIngredients.map((ing) => canonicalizeIngredient(ing).key).filter(Boolean)
    );
    const glNormSet = new Set(
      globalIngredients.map((ing) => canonicalizeIngredient(ing).key).filter(Boolean)
    );
    const indiaOnly = indiaIngredients.filter((ing) => {
      const n = canonicalizeIngredient(ing).key;
      return n && !glNormSet.has(n);
    });
    const globalOnly = globalIngredients.filter((ing) => {
      const n = canonicalizeIngredient(ing).key;
      return n && !inNormSet.has(n);
    });

    const betterSide: 'india' | 'global' | 'equal' =
      formulaEval.winner === 'india'
        ? 'india'
        : formulaEval.winner === 'global'
          ? 'global'
          : upgradeScore > downgradeScore
            ? 'india'
            : downgradeScore > upgradeScore
              ? 'global'
              : 'equal';

    const winnerReason =
      formulaEval.winner !== 'tie'
        ? formulaEval.reason
        : upgradeScore > downgradeScore
          ? 'Indian formulation scores better overall on key nutritional or active metrics.'
          : downgradeScore > upgradeScore
            ? `${globalTwin.region} formulation scores better overall on key nutritional or active metrics.`
            : formulaEval.reason;

    ingredientComparison = {
      indiaIngredients,
      globalIngredients,
      indiaOnly,
      globalOnly,
      betterSide,
      winnerReason,
    };
  }

  const overallScaleRating: OverallScaleRating =
    valueVerdict === 'overpaying_skip'
      ? 'loot'
      : valueVerdict === 'great_deal' && qualityDelta === 'match'
        ? 'same'
        : 'fair';

  const isDowngraded =
    qualityDelta === 'slightly_downgraded' ||
    qualityDelta === 'significantly_downgraded';

  const overallRating5: OverallRating5 = (() => {
    if (
      valueVerdict === 'overpaying_skip' ||
      (isDowngraded && effectivePriceDelta !== null && effectivePriceDelta > 15) ||
      (effectivePriceDelta !== null && effectivePriceDelta > 25)
    ) {
      return 'overpriced_gap';
    }
    if (
      qualityDelta === 'match' &&
      effectivePriceDelta !== null &&
      effectivePriceDelta <= -10
    ) {
      return 'better_in_india';
    }
    if (
      qualityDelta === 'match' &&
      (effectivePriceDelta === null ||
        (effectivePriceDelta > -10 && effectivePriceDelta <= 10))
    ) {
      return 'global_parity';
    }
    if (isDowngraded && effectivePriceDelta !== null && effectivePriceDelta <= -5) {
      return 'budget_tradeoff';
    }
    return 'spec_compromise';
  })();

  const resolvedMatchTier: MatchTier =
    inputMatchTier ??
    (matchType === 'exact_sku' || matchType === 'closest_equivalent'
      ? 'same_product'
      : matchType === 'similar_substitute'
        ? extracted.brand.trim().toLowerCase() ===
          globalTwin.brand.trim().toLowerCase()
          ? 'same_brand_similar'
          : 'other_brand_same_quality'
        : 'no_match');

  const hasSubstantiveQualityData = (() => {
    if (qualityDelta !== 'unknown' || healthMetrics.length > 0) return true;
    const inMats = extracted.materialsOrIngredients.filter(
      (m) => !isMissingValue(m)
    );
    const glMats = globalTwin.materialsOrIngredients.filter(
      (m) => !isMissingValue(m)
    );
    if (
      extracted.category === 'packaged_food' ||
      extracted.category === 'skincare'
    ) {
      return inMats.length >= 2 && glMats.length >= 2;
    }
    if (extracted.category === 'apparel') {
      const inHasBlend = !isMissingValue(extracted.keySpecs['Fabric Blend']);
      const glHasBlend = !isMissingValue(globalTwin.keySpecs['Fabric Blend']);
      const inHasGsm = !isMissingValue(extracted.keySpecs['Fabric GSM']);
      const glHasGsm = !isMissingValue(globalTwin.keySpecs['Fabric GSM']);
      return (inHasBlend && glHasBlend) || (inHasGsm && glHasGsm);
    }
    if (extracted.category === 'electronics') {
      const keys = ['Chipset / SoC', 'Body / Build Material', 'RAM / Storage'];
      return keys.some(
        (k) =>
          !isMissingValue(extracted.keySpecs[k]) &&
          !isMissingValue(globalTwin.keySpecs[k])
      );
    }
    return inMats.length > 0 && glMats.length > 0;
  })();

  const hasAnyPrice =
    pricing.indiaMrpInr !== null || pricing.globalRawPrice !== null;

  const comparisonUnavailable = !hasSubstantiveQualityData;
  const unavailableReason = comparisonUnavailable
    ? hasAnyPrice
      ? 'Only price information was found — without verified ingredients, fabric blend, or product specs for both markets, Global Twin cannot accurately rate whether quality is better, worse, or the same.'
      : 'No verified price, ingredient, or material/spec data was found for both markets to run an accurate comparison.'
    : null;

  if (comparisonUnavailable && unavailableReason) {
    verdictHeadline = 'No Comparison Found';
    verdictSummary = unavailableReason;
  }

  return {
    id,
    cacheKey,
    cached: false,
    analyzedAt: new Date().toISOString(),
    mode,
    scannedSide,
    extractionSource,
    extracted,
    globalTwin,
    pricing,
    matchType,
    matchTier: resolvedMatchTier,
    overallScaleRating,
    overallRating5,
    similarityDisclaimer: matchType === 'similar_substitute' ? similarityDisclaimer : null,
    qualityDelta,
    valueVerdict,
    verdictHeadline,
    verdictSummary,
    comparisonUnavailable,
    unavailableReason,
    healthOrQuality,
    ingredientComparison,
    differences: sortedDifferences,
    wageAffordability: null,
    standardsAndDrivers,
    indiaAlternatives,
    transparencyWarnings: Array.from(new Set(warnings)),
  };
}

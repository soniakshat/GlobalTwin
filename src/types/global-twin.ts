export type ProductCategory =
  | 'packaged_food'
  | 'skincare'
  | 'electronics'
  | 'apparel'
  | 'other';

export type RegionCode =
  | 'US'
  | 'CA'
  | 'UK'
  | 'DE'
  | 'FR'
  | 'EU'
  | 'JP'
  | 'AU'
  | 'KR'
  | 'SG'
  | 'CH'
  | (string & {});

export type CurrencyCode =
  | 'USD'
  | 'CAD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'AUD'
  | 'KRW'
  | 'SGD'
  | 'CHF'
  | (string & {});

export type AnyCurrencyCode = 'INR' | CurrencyCode;

export type SourceRegion = 'IN' | RegionCode | 'OTHER';

export type MatchType =
  | 'exact_sku'
  | 'closest_equivalent'
  | 'similar_substitute'
  | 'no_match';

export type MatchTier =
  | 'same_product'
  | 'same_brand_similar'
  | 'other_brand_same_quality'
  | 'no_match';

export type OverallScaleRating = 'same' | 'fair' | 'loot';

export type OverallRating5 =
  | 'better_in_india'
  | 'global_parity'
  | 'budget_tradeoff'
  | 'spec_compromise'
  | 'overpriced_gap';

export interface PurchaseLink {
  store: string;
  url: string;
}

export type QualityDelta =
  | 'match'
  | 'slightly_downgraded'
  | 'significantly_downgraded'
  | 'unknown';

export type QualityDriverType =
  | 'regulatory_gap'
  | 'price_sensitivity'
  | 'both'
  | 'parity_or_better';

export interface StandardsProgressItem {
  initiative: string;
  body: string;
  summary: string;
}

export interface StandardsAndDriversAnalysis {
  primaryDriver: QualityDriverType;
  driverBadge: string;
  regulatoryBody: string;
  whyQualityDiffers: string;
  priceDifferenceReason?: string | null;
  whySameReason?: string | null;
  standardsGapDetail: string | null;
  marketPricingDetail: string | null;
  progressTitle: string;
  ongoingReforms: StandardsProgressItem[];
  priceGapActions?: StandardsProgressItem[];
  affordabilityActions?: StandardsProgressItem[];
  tentativeParityYear: string;
  parityOutlookNote: string;
}

export type ValueVerdict = 'great_deal' | 'fair_trade_off' | 'overpaying_skip';

export type DifferenceSeverity = 'positive' | 'neutral' | 'warning' | 'critical';

export type AnalysisMode = 'live' | 'hybrid';

export type SearchInputMode = 'photo' | 'url' | 'barcode' | 'manual';

export interface HealthOrQualityMetric {
  label: string;
  indiaValue: string;
  globalValue: string;
  verdict: 'better' | 'same' | 'worse';
}

export interface HealthOrQualityAssessment {
  dimensionLabel: string;
  standing:
    | 'healthier_or_better'
    | 'equivalent'
    | 'compromised'
    | 'unhealthier_or_worse'
    | 'unknown';
  badgeLabel: string;
  summary: string;
  keyMetrics: HealthOrQualityMetric[];
}

export interface IndiaAlternative {
  brand: string;
  productName: string;
  category: ProductCategory;
  approxPriceInr: number;
  priceComparisonLabel: string;
  qualityAdvantage: string;
  whyBetterThanCurrent: string;
  whereToBuyIndia: string;
  purchaseLinks?: PurchaseLink[];
  isIndianOrMicroBrand?: boolean;
  brandTypeBadge?: string | null;
  beatsGlobalOn?: string | null;
  source: 'gemini_suggested' | 'search_provider';
  searchUrl: string;
}

/**
 * Step A output: structured product facts extracted from the photo/tag/barcode/URL
 * via live Gemini AI.
 */
export interface ExtractedProduct {
  brand: string;
  productName: string;
  skuOrBarcode: string | null;
  category: ProductCategory;
  countryOfOrigin: string | null;
  materialsOrIngredients: string[];
  keySpecs: Record<string, string>;
  mrpInr: number | null;
  sourceRegion?: SourceRegion;
  sourcePriceOriginal?: number | null;
  sourceCurrency?: AnyCurrencyCode | null;
  mrpSource?: 'user_input' | 'label_or_url' | 'ai_estimated' | null;
  sourceUrl?: string | null;
  sourceStore?: string | null;
  imageUrl?: string | null;
}

/**
 * Step B output: US/UK/EU retail counterpart discovered via
 * Open Food Facts, SerpAPI / Brave Search, or live Gemini AI.
 */
export interface GlobalCounterpart {
  brand: string;
  productName: string;
  region: RegionCode;
  skuOrBarcode: string | null;
  source: string;
  sourceUrl?: string;
  imageUrl?: string | null;
  priceOriginal: number | null;
  currency: CurrencyCode;
  countryOfOrigin: string | null;
  materialsOrIngredients: string[];
  keySpecs: Record<string, string>;
  packSize?: string;
  isSimilarSubstitute?: boolean;
  similarityDisclaimer?: string | null;
  lastModifiedAt?: number | null;
  isOutdated?: boolean;
}

/**
 * Step C output: currency conversion & GST/VAT/sales-tax normalization.
 */
export interface PriceNormalization {
  indiaMrpInr: number | null;
  indiaIncludesGst: true;
  estimatedGstRate: number;
  globalRawPrice: number | null;
  globalCurrency: CurrencyCode | null;
  fxRateToInr: number | null;
  fxSource: 'frankfurter' | 'open_er' | 'unavailable';
  fxDate: string;
  globalRawInr: number | null;
  estimatedForeignTaxRate: number;
  foreignTaxLabel: string;
  globalTaxAdjustedInr: number | null;
  deltaInr: number | null;
  deltaPercent: number | null;
}

export interface IngredientComparison {
  indiaIngredients: string[];
  globalIngredients: string[];
  indiaOnly: string[];
  globalOnly: string[];
  betterSide: 'india' | 'global' | 'equal';
  winnerReason: string;
}

export interface ProductDifference {
  attribute: string;
  indiaValue: string;
  globalValue: string;
  impactSummary: string;
  severity: DifferenceSeverity;
  winner?: 'india' | 'global' | 'tie';
}

export interface PppContext {
  indiaPppPerIntlDollar: number;
  globalPppPerIntlDollar: number;
  impliedInrPerGlobalUnit: number;
  globalCurrency: string;
  year: string;
  source: string;
}

export interface WageAffordabilitySide {
  region: 'IN' | RegionCode;
  regionLabel: string;
  currency: AnyCurrencyCode;
  productPriceNative: number;
  hourlyMinWage: number;
  dailyMinWage: number;
  workdayHours: number;
  workweekHours: number;
  hoursRequired: number;
  daysRequired: number;
  percentOfHourlyWage: number;
  percentOfDailyWage: number;
  benchmarkLabel: string;
  source: string;
  sourceUrl?: string;
}

export interface CachedMinWageEntry {
  region: string;
  regionLabel: string;
  currency: string;
  hourlyLocal: number;
  dailyLocal: number;
  workdayHours: number;
  benchmarkLabel: string;
  source: string;
  fetchedAt: number;
}

export interface WageAffordabilityComparison {
  workdayHours: number;
  india: WageAffordabilitySide | null;
  global: WageAffordabilitySide | null;
  effortRatio: number | null;
  headline: string;
  contextInsight: string;
  source: string;
  sourceUrl?: string;
  pppContext?: PppContext | null;
}

/**
 * Step D output: complete comparison verdict returned by /api/analyze.
 */
export interface ComparisonResult {
  id: string;
  cacheKey: string;
  cached: boolean;
  analyzedAt: string;
  mode: AnalysisMode;
  scannedSide: 'india' | 'global';
  extractionSource: 'gemini-live' | 'url+gemini-live';
  extracted: ExtractedProduct;
  globalTwin: GlobalCounterpart | null;
  pricing: PriceNormalization;
  matchType: MatchType;
  matchTier?: MatchTier;
  overallScaleRating?: OverallScaleRating;
  overallRating5?: OverallRating5;
  similarityDisclaimer?: string | null;
  qualityDelta: QualityDelta;
  valueVerdict: ValueVerdict;
  verdictHeadline: string;
  verdictSummary: string;
  comparisonUnavailable?: boolean;
  unavailableReason?: string | null;
  healthOrQuality: HealthOrQualityAssessment;
  ingredientComparison?: IngredientComparison | null;
  differences: ProductDifference[];
  wageAffordability: WageAffordabilityComparison | null;
  standardsAndDrivers: StandardsAndDriversAnalysis | null;
  indiaAlternatives: IndiaAlternative[];
  transparencyWarnings: string[];
}

export interface ManualInputPayload {
  brand?: string;
  productName?: string;
  skuOrBarcode?: string;
  category?: ProductCategory;
  targetMarket?: string;
  mrpInr?: number | null;
  ingredientsText?: string;
  productUrl?: string;
}

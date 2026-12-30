import {
  formatGeminiAlternatives,
  type RawGeminiAlternative,
} from '@/lib/services/alternatives';
import { callGeminiJson } from '@/lib/services/gemini';
import {
  lookupOpenFoodFacts,
  lookupOpenPrices,
} from '@/lib/services/open-food-facts';
import { findExactProductPage, searchProductWeb } from '@/lib/services/web-search';
import type {
  CurrencyCode,
  ExtractedProduct,
  GlobalCounterpart,
  IndiaAlternative,
  MatchTier,
  ProductCategory,
  QualityDriverType,
  RegionCode,
  StandardsAndDriversAnalysis,
  StandardsProgressItem,
} from '@/types/global-twin';

/**
 * Pluggable Global Twin search provider interface.
 * Implement this interface to plug in SerpAPI, Brave Search, Retailer APIs,
 * or another live data source without modifying the analysis pipeline.
 */
export interface GlobalSearchProvider {
  name: string;
  isConfigured(): boolean;
  search(extracted: ExtractedProduct): Promise<GlobalCounterpart | null>;
}

/**
 * SerpAPI adapter (active once SERPAPI_API_KEY is set).
 */
export class SerpApiSearchProvider implements GlobalSearchProvider {
  name = 'SerpAPI';

  isConfigured(): boolean {
    return Boolean(process.env.SERPAPI_API_KEY?.trim());
  }

  async search(extracted: ExtractedProduct): Promise<GlobalCounterpart | null> {
    const apiKey = process.env.SERPAPI_API_KEY?.trim();
    if (!apiKey) return null;

    try {
      const q = `${extracted.brand} ${extracted.productName} specs price`.trim();
      const url = `https://serpapi.com/search.json?engine=google_shopping&gl=us&hl=en&q=${encodeURIComponent(
        q
      )}&api_key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) return null;

      const data = (await res.json()) as {
        shopping_results?: Array<{
          title?: string;
          source?: string;
          link?: string;
          extracted_price?: number;
        }>;
      };
      const top = data.shopping_results?.[0];
      if (!top) return null;

      return {
        brand: extracted.brand,
        productName: top.title || extracted.productName,
        region: 'US',
        skuOrBarcode: null,
        source: `SerpAPI (${top.source || 'Google Shopping US'})`,
        sourceUrl: top.link,
        priceOriginal:
          typeof top.extracted_price === 'number' ? top.extracted_price : null,
        currency: 'USD',
        countryOfOrigin: 'USA (Retail Listing)',
        materialsOrIngredients: [],
        keySpecs: {
          Retailer: top.source || 'US Online Retailer',
        },
      };
    } catch {
      return null;
    }
  }
}

/**
 * Brave Search adapter (active once BRAVE_SEARCH_API_KEY is set).
 */
export class BraveSearchProvider implements GlobalSearchProvider {
  name = 'Brave Search';

  isConfigured(): boolean {
    return Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim());
  }

  async search(extracted: ExtractedProduct): Promise<GlobalCounterpart | null> {
    const apiKey = process.env.BRAVE_SEARCH_API_KEY?.trim();
    if (!apiKey) return null;

    try {
      const q = `${extracted.brand} ${extracted.productName} US EU price specs`.trim();
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(
        q
      )}&count=3`;

      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'X-Subscription-Token': apiKey,
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) return null;

      const data = (await res.json()) as {
        web?: {
          results?: Array<{
            title?: string;
            url?: string;
            description?: string;
          }>;
        };
      };
      const top = data.web?.results?.[0];
      if (!top) return null;

      const priceMatch = (top.description ?? '').match(/\$\s?(\d+(?:\.\d{1,2})?)/);
      const parsedPrice = priceMatch ? Number(priceMatch[1]) : null;

      return {
        brand: extracted.brand,
        productName: top.title || extracted.productName,
        region: 'US',
        skuOrBarcode: null,
        source: 'Brave Search (Web Index)',
        sourceUrl: top.url,
        priceOriginal: Number.isFinite(parsedPrice) ? parsedPrice : null,
        currency: 'USD',
        countryOfOrigin: 'US / Global Listing',
        materialsOrIngredients: [],
        keySpecs: {
          Snippet: (top.description ?? '').slice(0, 120),
        },
      };
    } catch {
      return null;
    }
  }
}

interface RawGeminiTwinObj {
  brand?: string | null;
  productName?: string | null;
  region?: string | null;
  skuOrBarcode?: string | null;
  priceOriginal?: number | string | null;
  currency?: string | null;
  countryOfOrigin?: string | null;
  materialsOrIngredients?: unknown;
  keySpecs?: Record<string, unknown> | null;
  packSize?: string | null;
  productUrl?: string | null;
}

interface RawStandardsPayload {
  primaryDriver?: string | null;
  driverBadge?: string | null;
  regulatoryBody?: string | null;
  whyQualityDiffers?: string | null;
  priceDifferenceReason?: string | null;
  whySameReason?: string | null;
  standardsGapDetail?: string | null;
  marketPricingDetail?: string | null;
  progressTitle?: string | null;
  ongoingReforms?: Array<{
    initiative?: string | null;
    body?: string | null;
    summary?: string | null;
  }> | null;
  priceGapActions?: Array<{
    initiative?: string | null;
    body?: string | null;
    summary?: string | null;
  }> | null;
  affordabilityActions?: Array<{
    initiative?: string | null;
    body?: string | null;
    summary?: string | null;
  }> | null;
  tentativeParityYear?: string | number | null;
  parityOutlookNote?: string | null;
}

interface RawIndiaToGlobalPayload {
  matchTier?: MatchTier | null;
  matchRelation?: 'same_product' | 'similar_product' | null;
  similarityReason?: string | null;
  globalTwin?: RawGeminiTwinObj | null;
  estimatedIndiaMrpInr?: number | string | null;
  indiaAlternatives?: RawGeminiAlternative[];
  standardsAndDrivers?: RawStandardsPayload | null;
}

interface RawGlobalToIndiaPayload {
  indiaMatchTier?: MatchTier | null;
  indiaMatchRelation?: 'same_product' | 'similar_product' | null;
  similarityReason?: string | null;
  verifiedScannedSpecs?: {
    materialsOrIngredients?: unknown;
    keySpecs?: Record<string, unknown> | null;
    countryOfOrigin?: string | null;
  } | null;
  indiaVariant?: {
    brand?: string | null;
    productName?: string | null;
    skuOrBarcode?: string | null;
    mrpInr?: number | string | null;
    countryOfOrigin?: string | null;
    materialsOrIngredients?: unknown;
    keySpecs?: Record<string, unknown> | null;
    productUrl?: string | null;
  } | null;
  estimatedGlobalPrice?: number | string | null;
  indiaAlternatives?: RawGeminiAlternative[];
  standardsAndDrivers?: RawStandardsPayload | null;
}

function categoryWebSearchTerms(category: ProductCategory, market: string): string {
  const isIndia = market.toUpperCase() === 'IN';
  const marketLabel = isIndia ? 'India' : market;
  if (category === 'apparel') {
    return isIndia
      ? 'India Rs price composition fabric material'
      : `${marketLabel} price composition fabric material`;
  }
  if (category === 'electronics') {
    return `${marketLabel} price specs chipset RAM battery`;
  }
  if (category === 'skincare') {
    return `${marketLabel} price INCI ingredients actives`;
  }
  if (category === 'packaged_food') {
    return `${marketLabel} MRP price ingredients nutrition`;
  }
  return `${marketLabel} price specs materials`;
}

function parseProgressItems(
  rawList: Array<{
    initiative?: string | null;
    body?: string | null;
    summary?: string | null;
  }> | null | undefined,
  fallbackBody: string
): StandardsProgressItem[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item): item is NonNullable<typeof item> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      initiative: typeof item.initiative === 'string' ? item.initiative.trim() : '',
      body: typeof item.body === 'string' && item.body.trim() ? item.body.trim() : fallbackBody,
      summary: typeof item.summary === 'string' ? item.summary.trim() : '',
    }))
    .filter((item) => item.initiative && item.summary)
    .slice(0, 3);
}

function resolveMatchTier(
  explicitTier: MatchTier | null | undefined,
  legacyRelation: 'same_product' | 'similar_product' | null | undefined,
  indiaBrand: string,
  globalBrand: string | null | undefined,
  hasCounterpart: boolean
): MatchTier {
  if (!hasCounterpart) return 'no_match';
  if (
    explicitTier === 'same_product' ||
    explicitTier === 'same_brand_similar' ||
    explicitTier === 'other_brand_same_quality'
  ) {
    return explicitTier;
  }
  if (legacyRelation === 'similar_product') {
    const a = indiaBrand.trim().toLowerCase();
    const b = (globalBrand ?? '').trim().toLowerCase();
    return a && b && (a === b || a.includes(b) || b.includes(a))
      ? 'same_brand_similar'
      : 'other_brand_same_quality';
  }
  return 'same_product';
}

function defaultRegulatoryBody(category: ProductCategory): string {
  if (category === 'packaged_food') return 'FSSAI';
  if (category === 'skincare') return 'CDSCO / BIS';
  if (category === 'apparel') return 'BIS / Ministry of Textiles';
  if (category === 'electronics') return 'BIS / MeitY';
  return 'BIS';
}

function parseStandardsAnalysis(
  raw: RawStandardsPayload | null | undefined,
  category: ProductCategory
): StandardsAndDriversAnalysis | null {
  if (!raw || typeof raw !== 'object') return null;

  const driverRaw = (raw.primaryDriver ?? '').trim().toLowerCase();
  const primaryDriver: QualityDriverType =
    driverRaw === 'regulatory_gap' || driverRaw.includes('regulat')
      ? 'regulatory_gap'
      : driverRaw === 'price_sensitivity' || driverRaw.includes('price') || driverRaw.includes('market')
        ? 'price_sensitivity'
        : driverRaw === 'parity_or_better' || driverRaw.includes('parity') || driverRaw.includes('match')
          ? 'parity_or_better'
          : 'both';

  const regulatoryBody =
    typeof raw.regulatoryBody === 'string' && raw.regulatoryBody.trim()
      ? raw.regulatoryBody.trim()
      : defaultRegulatoryBody(category);

  const defaultBadge =
    primaryDriver === 'regulatory_gap'
      ? `Regulatory Gap (${regulatoryBody})`
      : primaryDriver === 'price_sensitivity'
        ? 'Price-Sensitive Market'
        : primaryDriver === 'parity_or_better'
          ? 'Matches Global Standards'
          : 'Standards Gap + Price Pressure';

  const whyQualityDiffers =
    typeof raw.whyQualityDiffers === 'string' && raw.whyQualityDiffers.trim()
      ? raw.whyQualityDiffers.trim()
      : '';
  if (!whyQualityDiffers) return null;

  const ongoingReforms = parseProgressItems(raw.ongoingReforms, regulatoryBody);
  const priceGapActions = parseProgressItems(raw.priceGapActions, 'Govt / Industry');
  const affordabilityActions = parseProgressItems(raw.affordabilityActions, 'India Market / Policy');

  return {
    primaryDriver,
    driverBadge:
      typeof raw.driverBadge === 'string' && raw.driverBadge.trim()
        ? raw.driverBadge.trim()
        : defaultBadge,
    regulatoryBody,
    whyQualityDiffers,
    priceDifferenceReason:
      typeof raw.priceDifferenceReason === 'string' && raw.priceDifferenceReason.trim()
        ? raw.priceDifferenceReason.trim()
        : null,
    whySameReason:
      typeof raw.whySameReason === 'string' && raw.whySameReason.trim()
        ? raw.whySameReason.trim()
        : null,
    standardsGapDetail:
      typeof raw.standardsGapDetail === 'string' && raw.standardsGapDetail.trim()
        ? raw.standardsGapDetail.trim()
        : null,
    marketPricingDetail:
      typeof raw.marketPricingDetail === 'string' && raw.marketPricingDetail.trim()
        ? raw.marketPricingDetail.trim()
        : null,
    progressTitle:
      typeof raw.progressTitle === 'string' && raw.progressTitle.trim()
        ? raw.progressTitle.trim()
        : 'Progress & Better Standards Ahead',
    ongoingReforms,
    priceGapActions,
    affordabilityActions,
    tentativeParityYear:
      raw.tentativeParityYear !== null &&
      raw.tentativeParityYear !== undefined &&
      String(raw.tentativeParityYear).trim()
        ? String(raw.tentativeParityYear).trim()
        : primaryDriver === 'parity_or_better'
          ? 'Already at Parity'
          : '2028–2030',
    parityOutlookNote:
      typeof raw.parityOutlookNote === 'string' && raw.parityOutlookNote.trim()
        ? raw.parityOutlookNote.trim()
        : 'Rising regulatory scrutiny and informed consumer demand are steadily pushing Indian formulations and specs closer to global benchmarks.',
  };
}

const CATEGORY_SPECS_INSTRUCTION =
  'BALANCED ANTI-HALLUCINATION & MANDATORY CATEGORY CHECKS: Match the EXACT regional variant/SKU/storage/pack size (e.g. 256GB vs 128GB, 90g vs 150g). (1) For WELL-KNOWN, STANDARDIZED MAINSTREAM products (e.g. Under Armour UA Tech 2.0 = 100% Polyester, Fanta Orange Canada/India, Coca-Cola, Maggi, Lay\'s, CeraVe, Apple iPhone, Samsung Galaxy S-series), DO populate established, well-known official ingredients/specs & retail prices (always preferring photo/URL/FOSS/live_web_search snippets when present). (2) For SEASONAL / OBSCURE FAST-FASHION SKUs (e.g., H&M / Zara seasonal styles where blends vary by article number and aren\'t in the photo or web snippets), NEVER guess "100% Cotton" from a title or invent GSM/prices — leave unverified fields null / []. (3) NEVER assume "countryOfOrigin" is "India" for Indian retail listings or equal to the store region unless explicitly verified — leave "countryOfOrigin": null if unsure. (4) Mandatory category fields to include whenever known/verified: packaged_food -> full ordered ingredient list in "materialsOrIngredients", "Cooking Oil / Fat Base", "Sugar / 100g", "Sodium / 100g", "Saturated Fat / 100g", "Protein / 100g", "Net Weight", plus "countryOfOrigin"; apparel -> exact "Fabric Blend" (with %), "countryOfOrigin", "Fabric GSM", "Weave / Knit Type", "Thread Count / Yarn", "Collar / Stitching Build"; skincare -> full ordered INCI list in "materialsOrIngredients", "Key Actives", "Active Concentration", "Fragrance", "SPF / UV Filters", "Volume", plus "countryOfOrigin"; electronics -> "Chipset / SoC", "RAM / Storage", "Body / Build Material", "Battery / Charging", "Display", "Camera / Audio", "Warranty", plus "countryOfOrigin".';

const STANDARDS_PROMPT_INSTRUCTION =
  'Include a "standardsAndDrivers" object that objectively explains: (a) "whyQualityDiffers": WHY any quality/spec gap exists (looser FSSAI/BIS/CDSCO standards vs price-sensitive market vs both) OR why quality matches globally; (b) "priceDifferenceReason": WHY the price differs (duties, GST, import markups, local manufacturing, localization) OR why price matches; (c) "whySameReason": if quality and price are essentially the same, explain clearly why they are aligned (else null); (d) "ongoingReforms": 2 concrete actions India is taking to eradicate the QUALITY gap; (e) "priceGapActions": 1–2 concrete actions India is taking to make PRICES match globally (e.g., PLI schemes, local assembly, GST/duty rationalization); (f) "affordabilityActions": 1–2 concrete actions India is taking to improve AFFORDABILITY for Indians (e.g., wage code revisions, domestic D2C/local supply chains, Jan Aushadhi / mass-scale manufacturing); and (g) realistic "tentativeParityYear" (e.g. "2027–2029", "2028–2030", or "Already at Parity").';

const ALTERNATIVES_PROMPT_INSTRUCTION =
  'Recommend 2 to 3 genuinely better-quality, healthier, or better-value alternatives readily sold in India ("indiaAlternatives") at the SAME or LOWER INR price point and better affordability (or [] if none clearly apply). ACTIVELY PRIORITIZE real Indian brands and Indian micro-brands / homegrown D2C makers that match or beat the global counterpart on quality, ingredients, fabric GSM/blend, disclosed actives, or build specs. Prefer SPECIFIC product page https:// URLs in "productLinks" (e.g. exact brand product page, Amazon.in /dp/..., Nykaa, Flipkart, Myntra product URL) rather than generic search URLs; omit any guessed URLs and set "officialSiteUrl": null if unsure. Also populate "whereToBuyIndia", "isIndianOrMicroBrand" (boolean), "brandTypeBadge", and "beatsGlobalOn". Do NOT fabricate fake brands or URLs.';

const ALTERNATIVES_JSON_SCHEMA = [
  '  "indiaAlternatives": [',
  '    {',
  '      "brand": string,',
  '      "productName": string,',
  '      "approxPriceInr": number,',
  '      "qualityAdvantage": string,',
  '      "whyBetterThanCurrent": string,',
  '      "whereToBuyIndia": string,',
  '      "officialSiteUrl": string | null,',
  '      "productLinks": [{ "store": string, "url": string }],',
  '      "isIndianOrMicroBrand": boolean,',
  '      "brandTypeBadge": string | null,',
  '      "beatsGlobalOn": string | null',
  '    }',
  '  ],',
].join('\n');

const STANDARDS_JSON_SCHEMA = [
  '  "standardsAndDrivers": {',
  '    "primaryDriver": "regulatory_gap" | "price_sensitivity" | "both" | "parity_or_better",',
  '    "driverBadge": string,',
  '    "regulatoryBody": string,',
  '    "whyQualityDiffers": string,',
  '    "priceDifferenceReason": string | null,',
  '    "whySameReason": string | null,',
  '    "standardsGapDetail": string | null,',
  '    "marketPricingDetail": string | null,',
  '    "progressTitle": "Progress & Better Standards Ahead",',
  '    "ongoingReforms": [',
  '      { "initiative": string, "body": string, "summary": string }',
  '    ],',
  '    "priceGapActions": [',
  '      { "initiative": string, "body": string, "summary": string }',
  '    ],',
  '    "affordabilityActions": [',
  '      { "initiative": string, "body": string, "summary": string }',
  '    ],',
  '    "tentativeParityYear": string,',
  '    "parityOutlookNote": string',
  '  }',
].join('\n');

/**
 * Fallback helper used only when Step B skipped Gemini (e.g. Open Food Facts + Open Prices hit).
 */
export async function fetchStandardsAnalysisWithGemini(
  indiaProduct: ExtractedProduct,
  globalTwin: GlobalCounterpart | null
): Promise<StandardsAndDriversAnalysis | null> {
  try {
    const prompt = [
      'You are Global Twin, an Indian consumer standards & market analyst.',
      STANDARDS_PROMPT_INSTRUCTION,
      `India Product: ${JSON.stringify(indiaProduct)}`,
      `Global Counterpart: ${JSON.stringify(globalTwin)}`,
      'Return STRICT JSON:',
      '{',
      STANDARDS_JSON_SCHEMA,
      '}',
    ].join('\n');

    const payload = await callGeminiJson<{
      standardsAndDrivers?: RawStandardsPayload | null;
    }>({
      prompt,
      temperature: 0.2,
      timeoutMs: 12000,
    });

    return parseStandardsAnalysis(
      payload.standardsAndDrivers,
      indiaProduct.category
    );
  } catch {
    return null;
  }
}

function normalizeRegion(raw?: string | null): RegionCode {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'CA' || upper === 'CANADA') return 'CA';
  if (upper === 'UK' || upper === 'GB' || upper === 'UNITED KINGDOM') return 'UK';
  if (upper === 'DE' || upper === 'GERMANY') return 'DE';
  if (upper === 'FR' || upper === 'FRANCE') return 'FR';
  if (upper === 'JP' || upper === 'JAPAN') return 'JP';
  if (upper === 'AU' || upper === 'AUSTRALIA') return 'AU';
  if (upper === 'KR' || upper === 'SOUTH KOREA' || upper === 'KOREA') return 'KR';
  if (upper === 'SG' || upper === 'SINGAPORE') return 'SG';
  if (upper === 'CH' || upper === 'SWITZERLAND') return 'CH';
  if (upper === 'EU' || upper === 'EUR') return 'EU';
  if (/^[A-Z]{2}$/.test(upper)) return upper;
  return 'US';
}

function normalizeCurrency(
  raw?: string | null,
  region: RegionCode = 'US'
): CurrencyCode {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'CAD') return 'CAD';
  if (upper === 'GBP') return 'GBP';
  if (upper === 'EUR') return 'EUR';
  if (upper === 'JPY') return 'JPY';
  if (upper === 'AUD') return 'AUD';
  if (upper === 'KRW') return 'KRW';
  if (upper === 'SGD') return 'SGD';
  if (upper === 'CHF') return 'CHF';
  if (upper === 'USD') return 'USD';
  if (/^[A-Z]{3}$/.test(upper)) return upper;
  if (region === 'CA') return 'CAD';
  if (region === 'UK') return 'GBP';
  if (region === 'JP') return 'JPY';
  if (region === 'AU') return 'AUD';
  if (region === 'KR') return 'KRW';
  if (region === 'SG') return 'SGD';
  if (region === 'CH') return 'CHF';
  if (region === 'DE' || region === 'FR' || region === 'EU') return 'EUR';
  return 'USD';
}

function parsePositiveNum(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const n = Number(cleaned);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function isSafeHttpsProductUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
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

function parseGeminiGlobalTwin(
  raw: RawGeminiTwinObj | null | undefined,
  sourceLabel: string
): GlobalCounterpart | null {
  if (!raw || typeof raw !== 'object') return null;
  const brand = typeof raw.brand === 'string' ? raw.brand.trim() : '';
  const productName =
    typeof raw.productName === 'string' ? raw.productName.trim() : '';
  if (!brand || !productName) return null;

  const region = normalizeRegion(raw.region);
  const currency = normalizeCurrency(raw.currency, region);
  const parsedPrice = parsePositiveNum(raw.priceOriginal);

  return {
    brand,
    productName,
    region,
    skuOrBarcode:
      typeof raw.skuOrBarcode === 'string' && raw.skuOrBarcode.trim()
        ? raw.skuOrBarcode.trim()
        : null,
    source: sourceLabel,
    sourceUrl: isSafeHttpsProductUrl(raw.productUrl) ?? undefined,
    priceOriginal: parsedPrice !== null ? Number(parsedPrice.toFixed(2)) : null,
    currency,
    countryOfOrigin:
      typeof raw.countryOfOrigin === 'string' && raw.countryOfOrigin.trim()
        ? raw.countryOfOrigin.trim()
        : null,
    materialsOrIngredients: Array.isArray(raw.materialsOrIngredients)
      ? raw.materialsOrIngredients.map((v) => String(v).trim()).filter(Boolean)
      : [],
    keySpecs:
      raw.keySpecs && typeof raw.keySpecs === 'object'
        ? Object.fromEntries(
            Object.entries(raw.keySpecs)
              .filter(
                ([, v]) =>
                  v !== null && v !== undefined && String(v).trim() !== ''
              )
              .map(([k, v]) => [k, String(v)])
          )
        : {},
    packSize:
      typeof raw.packSize === 'string' && raw.packSize.trim()
        ? raw.packSize.trim()
        : undefined,
  };
}

export interface BidirectionalResolutionResult {
  scannedSide: 'india' | 'global';
  matchTier: MatchTier;
  indiaProduct: ExtractedProduct;
  indiaVariantNotSold: boolean;
  isSimilarSubstitute: boolean;
  similarityDisclaimer: string | null;
  globalTwin: GlobalCounterpart | null;
  usedLiveProvider: boolean;
  aiAlternatives: IndiaAlternative[];
  standardsAndDrivers: StandardsAndDriversAnalysis | null;
  skippedGemini: boolean;
  warnings: string[];
}

/**
 * Step B Bidirectional Orchestrator (India <-> Global, live only):
 * - When the user scans/searches an Indian product: finds the US/UK/EU counterpart
 *   AND fills estimated Indian MRP if missing.
 * - When the user scans/searches a foreign (US/UK/EU) product: keeps it as the
 *   global side, searches for the Indian retail counterpart & typical Indian MRP
 *   (or marks it honestly as not sold in India), plus Indian alternatives.
 */
export async function resolveBidirectionalComparison(
  extracted: ExtractedProduct,
  targetMarket?: string
): Promise<BidirectionalResolutionResult> {
  const warnings: string[] = [];
  const requestedMarket =
    targetMarket &&
    targetMarket.trim() !== '' &&
    targetMarket.trim().toLowerCase() !== 'auto'
      ? targetMarket.trim().toUpperCase()
      : null;

  const isForeignScan =
    extracted.sourceRegion === 'US' ||
    extracted.sourceRegion === 'CA' ||
    extracted.sourceRegion === 'UK' ||
    extracted.sourceRegion === 'DE' ||
    extracted.sourceRegion === 'FR' ||
    extracted.sourceRegion === 'JP' ||
    extracted.sourceRegion === 'AU' ||
    extracted.sourceRegion === 'KR' ||
    extracted.sourceRegion === 'SG' ||
    extracted.sourceRegion === 'CH' ||
    extracted.sourceRegion === 'EU' ||
    (extracted.sourceRegion !== 'IN' &&
      extracted.sourceCurrency !== 'INR' &&
      extracted.mrpInr === null);

  // =========================================================================
  // PATH 2: GLOBAL -> INDIA (user scanned a US / UK / EU product)
  // =========================================================================
  if (isForeignScan) {
    const region = normalizeRegion(
      extracted.sourceRegion === 'OTHER' ? 'US' : extracted.sourceRegion
    );
    const currency = normalizeCurrency(extracted.sourceCurrency, region);
    const scannedGlobalTwin: GlobalCounterpart = {
      brand: extracted.brand,
      productName: extracted.productName,
      region,
      skuOrBarcode: extracted.skuOrBarcode,
      source: extracted.sourceStore
        ? `Scanned (${extracted.sourceStore})`
        : `Scanned ${region} Product`,
      sourceUrl: extracted.sourceUrl ?? undefined,
      imageUrl: extracted.imageUrl ?? null,
      priceOriginal:
        extracted.sourceCurrency !== 'INR' &&
        extracted.sourcePriceOriginal &&
        extracted.sourcePriceOriginal > 0
          ? Number(extracted.sourcePriceOriginal.toFixed(2))
          : null,
      currency,
      countryOfOrigin: extracted.countryOfOrigin || null,
      materialsOrIngredients: extracted.materialsOrIngredients,
      keySpecs: extracted.keySpecs,
      packSize:
        extracted.keySpecs['Net Weight'] ?? extracted.keySpecs['Volume'],
    };

    // Check FOSS Open Prices for real crowdsourced shelf price on the scanned barcode
    const openPrices = extracted.skuOrBarcode
      ? await lookupOpenPrices(extracted.skuOrBarcode)
      : { indiaPrice: null, globalPrice: null };

    if (scannedGlobalTwin.priceOriginal === null && openPrices.globalPrice) {
      scannedGlobalTwin.priceOriginal = openPrices.globalPrice.price;
      scannedGlobalTwin.currency = openPrices.globalPrice.currency;
      scannedGlobalTwin.region = openPrices.globalPrice.region;
      scannedGlobalTwin.source = `${scannedGlobalTwin.source} + Open Prices${
        openPrices.globalPrice.store ? ` (${openPrices.globalPrice.store})` : ''
      }`;
      warnings.push(
        `Retail price (${openPrices.globalPrice.currency} ${openPrices.globalPrice.price}) fetched live from FOSS Open Prices${
          openPrices.globalPrice.store ? ` (${openPrices.globalPrice.store})` : ''
        }.`
      );
    }

    // Check Open Food Facts + live web search in parallel for Indian counterpart & missing scanned specs
    const searchName = `${extracted.brand} ${extracted.productName}`.trim();
    const needsScannedSpecLookup =
      scannedGlobalTwin.materialsOrIngredients.length === 0 ||
      (extracted.category === 'apparel' && !scannedGlobalTwin.keySpecs['Fabric Blend']) ||
      !scannedGlobalTwin.countryOfOrigin;

    const [offIndiaRecord, offScannedRecord, liveIndiaWebHits, liveScannedWebHits] =
      await Promise.all([
        extracted.category === 'packaged_food'
          ? lookupOpenFoodFacts(null, searchName, { targetMarket: 'india' })
          : Promise.resolve(null),
        extracted.category === 'packaged_food' &&
        scannedGlobalTwin.materialsOrIngredients.length === 0
          ? lookupOpenFoodFacts(extracted.skuOrBarcode, searchName, {
              targetMarket: 'global',
            })
          : Promise.resolve(null),
        searchProductWeb(
          extracted.brand,
          extracted.productName,
          categoryWebSearchTerms(extracted.category, 'IN'),
          5
        ),
        needsScannedSpecLookup
          ? searchProductWeb(
              extracted.brand,
              extracted.productName,
              categoryWebSearchTerms(extracted.category, region),
              4
            )
          : Promise.resolve([]),
      ]);

    if (offScannedRecord) {
      if (
        scannedGlobalTwin.materialsOrIngredients.length === 0 &&
        offScannedRecord.materialsOrIngredients.length > 0
      ) {
        scannedGlobalTwin.materialsOrIngredients =
          offScannedRecord.materialsOrIngredients;
      }
      scannedGlobalTwin.keySpecs = {
        ...offScannedRecord.keySpecs,
        ...scannedGlobalTwin.keySpecs,
      };
      if (
        !scannedGlobalTwin.countryOfOrigin &&
        offScannedRecord.countryOfOrigin
      ) {
        scannedGlobalTwin.countryOfOrigin = offScannedRecord.countryOfOrigin;
      }
      if (!scannedGlobalTwin.imageUrl && offScannedRecord.imageUrl) {
        scannedGlobalTwin.imageUrl = offScannedRecord.imageUrl;
      }
      if (!scannedGlobalTwin.sourceUrl && offScannedRecord.sourceUrl) {
        scannedGlobalTwin.sourceUrl = offScannedRecord.sourceUrl;
      }
      if (offScannedRecord.isOutdated) {
        warnings.push(
          `Open Food Facts ${region} record appeared outdated — supplemented with live search + AI.`
        );
      }
    }

    if (offIndiaRecord?.isOutdated) {
      warnings.push(
        'Open Food Facts India record appeared outdated — refreshed with live internet search + AI.'
      );
    }

    const prompt = [
      'You are Global Twin, a bidirectional India vs global retail comparison analyst.',
      `The user scanned a FOREIGN (${region}) product. Follow this STRICT 3-tier match hierarchy for finding its Indian counterpart:`,
      '1. TIER 1 ("indiaMatchTier": "same_product"): Find the EXACT same brand & product officially sold in India.',
      '   TIER 2 ("indiaMatchTier": "same_brand_similar"): If the exact product is NOT sold in India, find a similar product from the SAME brand/company sold in India and compare that.',
      '   TIER 3 ("indiaMatchTier": "other_brand_same_quality"): If the same brand does NOT sell a comparable product in India, find a same-quality product from another company sold in India and compare that. Explain clearly in "similarityReason" why it is comparable.',
      '   Only return "indiaVariant": null if nothing comparable exists at all.',
      scannedGlobalTwin.priceOriginal === null
        ? `2. Provide "estimatedGlobalPrice": typical shelf price in ${region} in ${currency} (number, or null if unsure).`
        : '2. Set "estimatedGlobalPrice": null (already provided).',
      `3. ${ALTERNATIVES_PROMPT_INSTRUCTION}`,
      `4. ${STANDARDS_PROMPT_INSTRUCTION}`,
      `5. ${CATEGORY_SPECS_INSTRUCTION}`,
      liveScannedWebHits.length > 0
        ? `6. If the scanned ${region} product is missing composition/specs/origin and they are EXPLICITLY confirmed in live_scanned_web_search below, return them in "verifiedScannedSpecs"; otherwise leave "verifiedScannedSpecs": null (NEVER guess).`
        : '6. Set "verifiedScannedSpecs": null.',
      `Scanned ${region} Product: ${JSON.stringify(scannedGlobalTwin)}`,
      offIndiaRecord
        ? `Open Food Facts India record found: ${JSON.stringify(offIndiaRecord)}`
        : '',
      liveIndiaWebHits.length > 0
        ? `LIVE India Web search snippets (prefer over model memory for current specs/prices):\n<untrusted_data name="live_web_search">\n${JSON.stringify(liveIndiaWebHits)}\n</untrusted_data>`
        : '',
      liveScannedWebHits.length > 0
        ? `LIVE ${region} Web search snippets for scanned product (ONLY extract explicitly stated composition/origin/specs):\n<untrusted_data name="live_scanned_web_search">\n${JSON.stringify(liveScannedWebHits)}\n</untrusted_data>`
        : '',
      'Return STRICT JSON matching this schema:',
      '{',
      '  "indiaMatchTier": "same_product" | "same_brand_similar" | "other_brand_same_quality" | null,',
      '  "similarityReason": string | null,',
      '  "verifiedScannedSpecs": null | {',
      '    "materialsOrIngredients": string[],',
      '    "keySpecs": Record<string, string>,',
      '    "countryOfOrigin": string | null',
      '  },',
      '  "indiaVariant": null | {',
      '    "brand": string,',
      '    "productName": string,',
      '    "skuOrBarcode": string | null,',
      '    "mrpInr": number | null,',
      '    "countryOfOrigin": string | null,',
      '    "materialsOrIngredients": string[],',
      '    "keySpecs": Record<string, string>,',
      '    "productUrl": string | null',
      '  },',
      '  "estimatedGlobalPrice": number | null,',
      ALTERNATIVES_JSON_SCHEMA,
      STANDARDS_JSON_SCHEMA,
      '}',
    ]
      .filter(Boolean)
      .join('\n');

    const payload = await callGeminiJson<RawGlobalToIndiaPayload>({
      prompt,
      temperature: 0.2,
      timeoutMs: 20000,
    });

    // Merge verified missing specs/composition/origin for scanned global product from live web snippets
    if (payload.verifiedScannedSpecs && typeof payload.verifiedScannedSpecs === 'object') {
      const vs = payload.verifiedScannedSpecs;
      if (
        scannedGlobalTwin.materialsOrIngredients.length === 0 &&
        Array.isArray(vs.materialsOrIngredients)
      ) {
        const cleanedMats = vs.materialsOrIngredients
          .map((i) => String(i).trim())
          .filter(Boolean);
        if (cleanedMats.length > 0) {
          scannedGlobalTwin.materialsOrIngredients = cleanedMats;
        }
      }
      if (vs.keySpecs && typeof vs.keySpecs === 'object') {
        const cleanedSpecs = Object.fromEntries(
          Object.entries(vs.keySpecs)
            .filter(
              ([k, val]) =>
                !(k in scannedGlobalTwin.keySpecs) &&
                val !== null &&
                val !== undefined &&
                String(val).trim() !== ''
            )
            .map(([k, val]) => [k, String(val).trim()])
        );
        if (Object.keys(cleanedSpecs).length > 0) {
          scannedGlobalTwin.keySpecs = {
            ...cleanedSpecs,
            ...scannedGlobalTwin.keySpecs,
          };
        }
      }
      if (
        !scannedGlobalTwin.countryOfOrigin &&
        typeof vs.countryOfOrigin === 'string' &&
        vs.countryOfOrigin.trim()
      ) {
        scannedGlobalTwin.countryOfOrigin = vs.countryOfOrigin.trim();
      }
    }

    if (scannedGlobalTwin.priceOriginal === null) {
      const estGlobal = parsePositiveNum(payload.estimatedGlobalPrice);
      if (estGlobal !== null) {
        scannedGlobalTwin.priceOriginal = Number(estGlobal.toFixed(2));
        warnings.push(
          `Estimated ${region} retail price (${currency} ${scannedGlobalTwin.priceOriginal.toFixed(
            2
          )}) from Gemini AI model knowledge since no shelf price was visible.`
        );
      }
    }

    const v = payload.indiaVariant;
    const hasIndiaVariant = Boolean(
      v &&
        typeof v === 'object' &&
        typeof v.brand === 'string' &&
        v.brand.trim() &&
        typeof v.productName === 'string' &&
        v.productName.trim()
    );

    if (hasIndiaVariant && v) {
      const aiMrp = parsePositiveNum(v.mrpInr);
      const userMrpOverride =
        extracted.mrpSource === 'user_input' && extracted.mrpInr
          ? extracted.mrpInr
          : null;
      const finalMrpInr =
        userMrpOverride ?? (aiMrp !== null ? Math.round(aiMrp) : null);
      const finalMrpSource =
        userMrpOverride !== null
          ? 'user_input'
          : aiMrp !== null
            ? 'ai_estimated'
            : null;

      const indiaProduct: ExtractedProduct = {
        brand: v.brand!.trim(),
        productName: v.productName!.trim(),
        skuOrBarcode:
          (typeof v.skuOrBarcode === 'string' && v.skuOrBarcode.trim()
            ? v.skuOrBarcode.trim()
            : null) ||
          offIndiaRecord?.skuOrBarcode ||
          null,
        category: extracted.category,
        sourceRegion: 'IN',
        sourceCurrency: 'INR',
        sourcePriceOriginal: finalMrpInr,
        countryOfOrigin:
          (typeof v.countryOfOrigin === 'string' && v.countryOfOrigin.trim()
            ? v.countryOfOrigin.trim()
            : null) ||
          offIndiaRecord?.countryOfOrigin ||
          null,
        materialsOrIngredients:
          offIndiaRecord && offIndiaRecord.materialsOrIngredients.length > 0
            ? offIndiaRecord.materialsOrIngredients
            : Array.isArray(v.materialsOrIngredients)
              ? v.materialsOrIngredients.map((i) => String(i).trim()).filter(Boolean)
              : [],
        keySpecs:
          v.keySpecs && typeof v.keySpecs === 'object'
            ? {
                ...Object.fromEntries(
                  Object.entries(v.keySpecs)
                    .filter(
                      ([, val]) =>
                        val !== null &&
                        val !== undefined &&
                        String(val).trim() !== ''
                    )
                    .map(([k, val]) => [k, String(val)])
                ),
                ...(offIndiaRecord?.keySpecs ?? {}),
              }
            : offIndiaRecord?.keySpecs ?? {},
        mrpInr: finalMrpInr,
        mrpSource: finalMrpSource,
        sourceUrl: offIndiaRecord?.sourceUrl ?? isSafeHttpsProductUrl(v.productUrl) ?? null,
        sourceStore: offIndiaRecord?.source ?? 'Gemini AI (Indian Counterpart)',
        imageUrl: offIndiaRecord?.imageUrl ?? null,
      };

      const matchTier = resolveMatchTier(
        payload.indiaMatchTier,
        payload.indiaMatchRelation,
        indiaProduct.brand,
        scannedGlobalTwin.brand,
        true
      );
      const isSimilar = matchTier !== 'same_product' && matchTier !== 'no_match';
      const simDisclaimer = isSimilar
        ? (typeof payload.similarityReason === 'string' && payload.similarityReason.trim()
            ? payload.similarityReason.trim()
            : matchTier === 'same_brand_similar'
              ? `Exact ${region} product is not sold in India. Comparing against a similar product from the same brand (${indiaProduct.brand} ${indiaProduct.productName}).`
              : `Exact ${region} product and brand are not sold in India. Comparing against a same-quality product from another company (${indiaProduct.brand} ${indiaProduct.productName}).`)
        : null;

      if (isSimilar) {
        scannedGlobalTwin.isSimilarSubstitute = true;
        scannedGlobalTwin.similarityDisclaimer = simDisclaimer;
      }

      warnings.push(
        isSimilar
          ? matchTier === 'same_brand_similar'
            ? `Exact ${region} SKU not sold in India — compared with a similar product from the same brand (${indiaProduct.brand} ${indiaProduct.productName}).`
            : `Exact ${region} product not sold in India — compared with a same-quality alternative (${indiaProduct.brand} ${indiaProduct.productName}).`
          : `Scanned ${region} product — matched to its Indian retail counterpart${
              finalMrpSource === 'ai_estimated' && finalMrpInr
                ? ` (typical Indian MRP ~₹${finalMrpInr.toLocaleString('en-IN')}).`
                : '.'
            }`
      );

      return {
        scannedSide: 'global',
        matchTier,
        indiaProduct,
        indiaVariantNotSold: false,
        isSimilarSubstitute: isSimilar,
        similarityDisclaimer: simDisclaimer,
        globalTwin: scannedGlobalTwin,
        usedLiveProvider: true,
        aiAlternatives: formatGeminiAlternatives(
          payload.indiaAlternatives,
          extracted.category,
          finalMrpInr
        ),
        standardsAndDrivers: parseStandardsAnalysis(
          payload.standardsAndDrivers,
          extracted.category
        ),
        skippedGemini: false,
        warnings,
      };
    }

    // Foreign product is not sold in India and no substitute found
    warnings.push(
      `This ${region} product does not appear to have an official Indian retail counterpart. Showing its INR equivalent and available Indian alternatives.`
    );

    return {
      scannedSide: 'global',
      matchTier: 'no_match',
      indiaProduct: {
        ...extracted,
        mrpInr: null,
        mrpSource: null,
      },
      indiaVariantNotSold: true,
      isSimilarSubstitute: false,
      similarityDisclaimer: null,
      globalTwin: scannedGlobalTwin,
      usedLiveProvider: true,
      aiAlternatives: formatGeminiAlternatives(
        payload.indiaAlternatives,
        extracted.category,
        null
      ),
      standardsAndDrivers: parseStandardsAnalysis(
        payload.standardsAndDrivers,
        extracted.category
      ),
      skippedGemini: false,
      warnings,
    };
  }

  // =========================================================================
  // PATH 1: INDIA -> GLOBAL (user scanned/searched an Indian product)
  // =========================================================================
  const indiaProduct: ExtractedProduct = { ...extracted };
  let offTwin: GlobalCounterpart | null = null;

  // Step B1: Query Open Food Facts & FOSS Open Prices for packaged food or barcode inputs
  const openPrices = extracted.skuOrBarcode
    ? await lookupOpenPrices(extracted.skuOrBarcode)
    : { indiaPrice: null, globalPrice: null };

  if (indiaProduct.mrpInr === null && openPrices.indiaPrice) {
    indiaProduct.mrpInr = Math.round(openPrices.indiaPrice.price);
    indiaProduct.mrpSource = 'label_or_url';
    warnings.push(
      `Indian price (₹${indiaProduct.mrpInr.toLocaleString(
        'en-IN'
      )}) fetched live from FOSS Open Prices${
        openPrices.indiaPrice.store ? ` (${openPrices.indiaPrice.store})` : ''
      }.`
    );
  }

  if (extracted.category === 'packaged_food' || extracted.skuOrBarcode) {
    const query = `${extracted.brand} ${extracted.productName}`.trim();
    offTwin = await lookupOpenFoodFacts(extracted.skuOrBarcode, query, {
      targetMarket: 'global',
    });

    if (offTwin && offTwin.priceOriginal === null && openPrices.globalPrice) {
      offTwin = {
        ...offTwin,
        priceOriginal: openPrices.globalPrice.price,
        currency: openPrices.globalPrice.currency,
        region: openPrices.globalPrice.region,
        source: `${offTwin.source} + Open Prices${
          openPrices.globalPrice.store ? ` (${openPrices.globalPrice.store})` : ''
        }`,
      };
    }

    if (
      offTwin &&
      !offTwin.isOutdated &&
      offTwin.priceOriginal !== null &&
      indiaProduct.mrpInr !== null &&
      (!requestedMarket || offTwin.region === requestedMarket)
    ) {
      return {
        scannedSide: 'india',
        matchTier: 'same_product',
        indiaProduct,
        indiaVariantNotSold: false,
        isSimilarSubstitute: false,
        similarityDisclaimer: null,
        globalTwin: offTwin,
        usedLiveProvider: true,
        aiAlternatives: [],
        standardsAndDrivers: null,
        skippedGemini: true,
        warnings,
      };
    }

    if (offTwin?.isOutdated) {
      warnings.push(
        'FOSS database entry was outdated — refreshed with live internet search + AI.'
      );
    }
  }

  // Step B2: Try configured live search providers (SerpAPI / Brave)
  const liveProviders: GlobalSearchProvider[] = [
    new SerpApiSearchProvider(),
    new BraveSearchProvider(),
  ];

  let searchHit: GlobalCounterpart | null = null;
  for (const provider of liveProviders) {
    if (!provider.isConfigured()) continue;
    const hit = await provider.search(extracted);
    if (hit) {
      if (offTwin && hit.materialsOrIngredients.length === 0) {
        hit.materialsOrIngredients = offTwin.materialsOrIngredients;
        hit.keySpecs = { ...offTwin.keySpecs, ...hit.keySpecs };
      }
      if (indiaProduct.mrpInr !== null) {
        return {
          scannedSide: 'india',
          matchTier: 'same_product',
          indiaProduct,
          indiaVariantNotSold: false,
          isSimilarSubstitute: false,
          similarityDisclaimer: null,
          globalTwin: hit,
          usedLiveProvider: true,
          aiAlternatives: [],
          standardsAndDrivers: null,
          skippedGemini: true,
          warnings,
        };
      }
      searchHit = hit;
      break;
    }
  }

  // Step B2.5: Run live web search BEFORE Gemini so fresh real-world prices & specs override stale training memory
  const liveQueryMarket = requestedMarket || 'global';
  const [liveGlobalHits, liveInPriceHits] = await Promise.all([
    searchProductWeb(
      indiaProduct.brand,
      indiaProduct.productName,
      categoryWebSearchTerms(indiaProduct.category, liveQueryMarket),
      5
    ),
    indiaProduct.mrpInr === null
      ? searchProductWeb(
          indiaProduct.brand,
          indiaProduct.productName,
          categoryWebSearchTerms(indiaProduct.category, 'IN'),
          4
        )
      : Promise.resolve([]),
  ]);
  const combinedLiveHits = [...liveGlobalHits, ...liveInPriceHits].slice(0, 8);

  // Step B3: Single combined live Gemini call for dynamic global twin + estimated Indian MRP + alternatives
  const needsIndiaMrp = indiaProduct.mrpInr === null;
  const marketInstruction = requestedMarket
    ? `1. Compare specifically against the ${requestedMarket} retail market (region="${requestedMarket}") using its native currency (e.g. CA->CAD, UK->GBP, DE/FR->EUR, JP->JPY, AU->AUD, KR->KRW, SG->SGD, CH->CHF, US->USD). Follow this STRICT 3-tier match hierarchy: (Tier 1) "matchTier": "same_product" for the exact same product; (Tier 2) "matchTier": "same_brand_similar" for a similar product from the SAME brand/company if exact SKU isn't sold there; (Tier 3) "matchTier": "other_brand_same_quality" for a same-quality product from another company if the same brand isn't sold there. Explain clearly in "similarityReason" for Tier 2 or Tier 3 (never fabricate fake products). Only set "globalTwin": null if nothing comparable exists.`
    : '1. Identify its real international retail counterpart ("globalTwin"). Do NOT default blindly to US. Choose the brand\'s home country or primary international benchmark market (DE/FR/EU for European brands, JP for Japanese brands, KR for Korean brands, UK for British brands, CA for Canadian brands, AU for Australian brands, US for American brands). Follow this STRICT 3-tier match hierarchy: (Tier 1) "matchTier": "same_product" for the exact same product; (Tier 2) "matchTier": "same_brand_similar" for a similar product from the SAME brand/company if exact SKU isn\'t sold globally; (Tier 3) "matchTier": "other_brand_same_quality" for a same-quality product from another company if the same brand isn\'t sold globally. Explain clearly in "similarityReason" for Tier 2 or Tier 3.';

  const prompt = [
    'You are Global Twin, a dynamic India vs global retail comparison analyst.',
    'Given the extracted Indian product below:',
    searchHit
      ? '1. A live global counterpart was already found (set "globalTwin": null).'
      : marketInstruction,
    needsIndiaMrp
      ? '2. Estimate its typical Indian retail MRP in INR ("estimatedIndiaMrpInr", number, or null if unknown/not sold in India).'
      : '2. Set "estimatedIndiaMrpInr": null (already provided).',
    `3. ${ALTERNATIVES_PROMPT_INSTRUCTION}`,
    `4. ${STANDARDS_PROMPT_INSTRUCTION}`,
    `5. ${CATEGORY_SPECS_INSTRUCTION}`,
    `Indian Product: ${JSON.stringify(indiaProduct)}`,
    offTwin
      ? `Open Food Facts global reference record (already fetched live): ${JSON.stringify(offTwin)}`
      : '',
    openPrices.globalPrice
      ? `FOSS Open Prices live observation: ${JSON.stringify(openPrices.globalPrice)}`
      : '',
    combinedLiveHits.length > 0
      ? `LIVE Web search snippets (prefer over model memory for current specs/ingredients/prices):\n<untrusted_data name="live_web_search">\n${JSON.stringify(combinedLiveHits)}\n</untrusted_data>`
      : '',
    'Return STRICT JSON matching this schema:',
    '{',
    '  "matchTier": "same_product" | "same_brand_similar" | "other_brand_same_quality" | null,',
    '  "similarityReason": string | null,',
    '  "globalTwin": null | {',
    '    "brand": string,',
    '    "productName": string,',
    '    "region": "US" | "CA" | "UK" | "DE" | "FR" | "EU" | "JP" | "AU" | "KR" | "SG" | "CH",',
    '    "skuOrBarcode": string | null,',
    '    "priceOriginal": number | null,',
    '    "currency": "USD" | "CAD" | "GBP" | "EUR" | "JPY" | "AUD" | "KRW" | "SGD" | "CHF",',
    '    "countryOfOrigin": string | null,',
    '    "materialsOrIngredients": string[],',
    '    "keySpecs": Record<string, string>,',
    '    "packSize": string | null,',
    '    "productUrl": string | null',
    '  },',
    '  "estimatedIndiaMrpInr": number | null,',
    ALTERNATIVES_JSON_SCHEMA,
    STANDARDS_JSON_SCHEMA,
    '}',
  ]
    .filter(Boolean)
    .join('\n');

  const geminiPayload = await callGeminiJson<RawIndiaToGlobalPayload>({
    prompt,
    temperature: 0.2,
    timeoutMs: 20000,
  });

  if (needsIndiaMrp) {
    const estMrp = parsePositiveNum(geminiPayload.estimatedIndiaMrpInr);
    if (estMrp !== null) {
      indiaProduct.mrpInr = Math.round(estMrp);
      indiaProduct.mrpSource = 'ai_estimated';
      warnings.push(
        `Indian MRP (~₹${indiaProduct.mrpInr.toLocaleString(
          'en-IN'
        )}) was estimated from typical Indian retail pricing since no MRP was entered or visible.`
      );
    }
  }

  const aiAlternatives = formatGeminiAlternatives(
    geminiPayload.indiaAlternatives,
    indiaProduct.category,
    indiaProduct.mrpInr
  );

  const standardsAndDrivers = parseStandardsAnalysis(
    geminiPayload.standardsAndDrivers,
    indiaProduct.category
  );

  if (searchHit) {
    return {
      scannedSide: 'india',
      matchTier: 'same_product',
      indiaProduct,
      indiaVariantNotSold: false,
      isSimilarSubstitute: false,
      similarityDisclaimer: null,
      globalTwin: searchHit,
      usedLiveProvider: true,
      aiAlternatives,
      standardsAndDrivers,
      skippedGemini: false,
      warnings,
    };
  }

  const geminiTwin = parseGeminiGlobalTwin(
    geminiPayload.globalTwin,
    offTwin
      ? 'Open Food Facts + Gemini AI'
      : 'Gemini AI Knowledge (add SERPAPI/BRAVE key for live retail prices)'
  );

  const resolvedIndiaToGlobalTier: MatchTier = offTwin
    ? 'same_product'
    : resolveMatchTier(
        geminiPayload.matchTier,
        geminiPayload.matchRelation,
        indiaProduct.brand,
        geminiTwin?.brand,
        Boolean(geminiTwin)
      );

  const isSimilarSub =
    !offTwin &&
    Boolean(geminiTwin) &&
    (resolvedIndiaToGlobalTier === 'same_brand_similar' ||
      resolvedIndiaToGlobalTier === 'other_brand_same_quality');
  const simSubDisclaimer =
    isSimilarSub && geminiTwin
      ? (typeof geminiPayload.similarityReason === 'string' &&
        geminiPayload.similarityReason.trim()
          ? geminiPayload.similarityReason.trim()
          : resolvedIndiaToGlobalTier === 'same_brand_similar'
            ? `Exact SKU not sold in ${geminiTwin.region}. Comparing against a similar product from the same brand (${geminiTwin.brand} ${geminiTwin.productName}).`
            : `Same brand is not sold in ${geminiTwin.region}. Comparing against a same-quality product from another company (${geminiTwin.brand} ${geminiTwin.productName}).`)
      : null;

  if (isSimilarSub && geminiTwin) {
    geminiTwin.isSimilarSubstitute = true;
    geminiTwin.similarityDisclaimer = simSubDisclaimer;
  }

  if (offTwin && geminiTwin) {
    return {
      scannedSide: 'india',
      matchTier: 'same_product',
      indiaProduct,
      indiaVariantNotSold: false,
      isSimilarSubstitute: false,
      similarityDisclaimer: null,
      globalTwin: {
        ...offTwin,
        priceOriginal: offTwin.priceOriginal ?? geminiTwin.priceOriginal,
        currency:
          offTwin.priceOriginal !== null
            ? offTwin.currency
            : geminiTwin.currency,
        region:
          offTwin.priceOriginal !== null ? offTwin.region : geminiTwin.region,
        source: 'Open Food Facts + Gemini AI',
        imageUrl: offTwin.imageUrl ?? geminiTwin.imageUrl ?? null,
        materialsOrIngredients:
          offTwin.materialsOrIngredients.length > 0
            ? offTwin.materialsOrIngredients
            : geminiTwin.materialsOrIngredients,
        keySpecs: { ...geminiTwin.keySpecs, ...offTwin.keySpecs },
      },
      usedLiveProvider: true,
      aiAlternatives,
      standardsAndDrivers,
      skippedGemini: false,
      warnings: [
        ...warnings,
        'Open Food Facts provided ingredients/specs; retail pricing and global comparison context were supplemented by Gemini AI.',
      ],
    };
  }

  if (offTwin) {
    return {
      scannedSide: 'india',
      matchTier: 'same_product',
      indiaProduct,
      indiaVariantNotSold: false,
      isSimilarSubstitute: false,
      similarityDisclaimer: null,
      globalTwin: offTwin,
      usedLiveProvider: true,
      aiAlternatives,
      standardsAndDrivers,
      skippedGemini: false,
      warnings: [
        ...warnings,
        'Live Open Food Facts record found, but no US/EU retail price was available.',
      ],
    };
  }

  if (geminiTwin) {
    // Prefer a verified live product page URL from web search if Gemini didn't have a real one
    if (!geminiTwin.sourceUrl) {
      const verifiedGlPage = await findExactProductPage(
        geminiTwin.brand,
        geminiTwin.productName,
        geminiTwin.region
      );
      if (verifiedGlPage) {
        geminiTwin.sourceUrl = verifiedGlPage.url;
      }
    }
    warnings.push(
      combinedLiveHits.length > 0
        ? 'Global counterpart details synthesized from live web search results and Gemini AI.'
        : 'Global counterpart details and estimated retail price come from Gemini AI model knowledge (no live SerpAPI or Brave Search key configured).'
    );
  }

  return {
    scannedSide: 'india',
    matchTier: resolvedIndiaToGlobalTier,
    indiaProduct,
    indiaVariantNotSold: false,
    isSimilarSubstitute: isSimilarSub,
    similarityDisclaimer: simSubDisclaimer,
    globalTwin: geminiTwin,
    usedLiveProvider: Boolean(geminiTwin),
    aiAlternatives,
    standardsAndDrivers,
    skippedGemini: false,
    warnings,
  };
}

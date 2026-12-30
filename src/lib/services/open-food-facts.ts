import type {
  CurrencyCode,
  GlobalCounterpart,
  ProductCategory,
  RegionCode,
  SourceRegion,
} from '@/types/global-twin';

interface OffProduct {
  code?: string;
  product_name?: string;
  product_name_en?: string;
  brands?: string;
  quantity?: string;
  ingredients_text?: string;
  ingredients_text_en?: string;
  origins?: string;
  countries_tags?: string[];
  image_front_small_url?: string;
  nutriscore_grade?: string;
  nova_group?: number;
  ecoscore_grade?: string;
  additives_tags?: string[];
  nutrient_levels?: Record<string, string>;
  last_modified_t?: number;
  nutriments?: {
    energy_kcal_100g?: number;
    'saturated-fat_100g'?: number;
    sugars_100g?: number;
    sodium_100g?: number;
    salt_100g?: number;
  };
}

interface UpcItem {
  ean?: string;
  upc?: string;
  title?: string;
  description?: string;
  brand?: string;
  category?: string;
  model?: string;
  offers?: Array<{
    merchant?: string;
    domain?: string;
    price?: number;
    currency?: string;
  }>;
}

export interface BarcodeLookupRecord {
  brand: string;
  productName: string;
  skuOrBarcode: string;
  marketRegion: SourceRegion;
  source: string;
  sourceUrl?: string;
  imageUrl?: string | null;
  countryOfOrigin: string | null;
  materialsOrIngredients: string[];
  keySpecs: Record<string, string>;
  packSize?: string;
  categoryHint?: ProductCategory;
  priceOriginal?: number | null;
  currency?: 'INR' | CurrencyCode | null;
  lastModifiedAt?: number | null;
  isOutdated?: boolean;
}

const FOSS_MAX_AGE_MS = 540 * 24 * 60 * 60 * 1000; // ~18 months

export function detectMarketRegion(
  countriesTags?: string[],
  barcode?: string | null
): SourceRegion {
  const tags = (countriesTags ?? []).map((t) => t.toLowerCase());
  const hasIndia = tags.some((t) => t.includes('india'));
  const hasUs = tags.some((t) => t.includes('united-states') || t.includes('usa'));
  const hasCa = tags.some((t) => t.includes('canada'));
  const hasUk = tags.some((t) => t.includes('united-kingdom') || t.includes('uk'));
  const hasDe = tags.some((t) => t.includes('germany'));
  const hasFr = tags.some((t) => t.includes('france'));
  const hasJp = tags.some((t) => t.includes('japan'));
  const hasAu = tags.some((t) => t.includes('australia'));
  const hasKr = tags.some((t) => t.includes('south-korea') || t.includes('korea'));
  const hasSg = tags.some((t) => t.includes('singapore'));
  const hasCh = tags.some((t) => t.includes('switzerland'));
  const hasEu = tags.some((t) =>
    /(netherlands|spain|italy|belgium|europe|austria|poland|sweden|ireland|portugal)/.test(t)
  );

  // If tagged solely as India, classify strictly as India
  if (
    hasIndia &&
    !hasUs &&
    !hasCa &&
    !hasUk &&
    !hasDe &&
    !hasFr &&
    !hasJp &&
    !hasAu &&
    !hasKr &&
    !hasSg &&
    !hasCh &&
    !hasEu
  ) {
    return 'IN';
  }
  if (hasJp) return 'JP';
  if (hasKr) return 'KR';
  if (hasAu) return 'AU';
  if (hasSg) return 'SG';
  if (hasCh) return 'CH';
  if (hasDe) return 'DE';
  if (hasFr) return 'FR';
  if (hasCa) return 'CA';
  if (hasUk) return 'UK';
  if (hasUs) return 'US';
  if (hasEu) return 'EU';
  if (hasIndia) return 'IN';

  // Fallback: GS1 EAN-13 barcode prefix heuristics
  const code = (barcode ?? '').trim();
  if (/^890\d{7,11}$/.test(code)) return 'IN';
  if (/^(45|49)\d{10,11}$/.test(code)) return 'JP';
  if (/^880\d{9,10}$/.test(code)) return 'KR';
  if (/^93\d{10,11}$/.test(code)) return 'AU';
  if (/^76\d{10,11}$/.test(code)) return 'CH';
  if (/^50\d{10,11}$/.test(code)) return 'UK';
  if (/^(4[0-4])\d{10,11}$/.test(code)) return 'DE';
  if (/^(3[0-7])\d{10,11}$/.test(code)) return 'FR';
  if (/^(0\d|1[0-3])\d{10,12}$/.test(code)) return 'US';
  if (/^87\d{10,11}$/.test(code)) return 'EU';
  return 'OTHER';
}

function toGlobalRegionCurrency(region: SourceRegion): {
  region: RegionCode;
  currency: CurrencyCode;
} {
  if (region === 'US') return { region: 'US', currency: 'USD' };
  if (region === 'CA') return { region: 'CA', currency: 'CAD' };
  if (region === 'UK') return { region: 'UK', currency: 'GBP' };
  if (region === 'JP') return { region: 'JP', currency: 'JPY' };
  if (region === 'AU') return { region: 'AU', currency: 'AUD' };
  if (region === 'KR') return { region: 'KR', currency: 'KRW' };
  if (region === 'SG') return { region: 'SG', currency: 'SGD' };
  if (region === 'CH') return { region: 'CH', currency: 'CHF' };
  if (region === 'DE' || region === 'FR') return { region, currency: 'EUR' };
  return { region: 'EU', currency: 'EUR' };
}

function normalizeOffToRecord(
  product: OffProduct,
  sourceLabel: string,
  baseUrl: string,
  categoryHint?: ProductCategory
): BarcodeLookupRecord | null {
  const name = product.product_name_en || product.product_name;
  const brand = product.brands?.split(',')[0]?.trim();
  if (!name && !brand) return null;

  const marketRegion = detectMarketRegion(product.countries_tags, product.code);
  const rawIngredients =
    product.ingredients_text_en || product.ingredients_text || '';
  const ingredients = rawIngredients
    .split(/[,;]+/)
    .map((item) => item.replace(/_/g, '').trim())
    .filter(Boolean)
    .slice(0, 18);

  const keySpecs: Record<string, string> = {};
  if (product.quantity) keySpecs['Net Weight'] = product.quantity;
  const n = product.nutriments;
  if (typeof n?.['saturated-fat_100g'] === 'number') {
    keySpecs['Saturated Fat / 100g'] = `${n['saturated-fat_100g'].toFixed(1)} g`;
  }
  if (typeof n?.sugars_100g === 'number') {
    keySpecs['Sugar / 100g'] = `${n.sugars_100g.toFixed(1)} g`;
  }
  if (typeof n?.sodium_100g === 'number') {
    keySpecs['Sodium / 100g'] = `${Math.round(n.sodium_100g * 1000)} mg`;
  } else if (typeof n?.salt_100g === 'number') {
    keySpecs['Salt / 100g'] = `${n.salt_100g.toFixed(2)} g`;
  }
  if (typeof n?.energy_kcal_100g === 'number') {
    keySpecs['Energy / 100g'] = `${Math.round(n.energy_kcal_100g)} kcal`;
  }
  if (
    typeof product.nutriscore_grade === 'string' &&
    /^[a-e]$/i.test(product.nutriscore_grade.trim())
  ) {
    keySpecs['Nutri-Score'] = `Grade ${product.nutriscore_grade.trim().toUpperCase()}`;
  }
  if (typeof product.nova_group === 'number' && [1, 2, 3, 4].includes(product.nova_group)) {
    const novaLabels: Record<number, string> = {
      1: 'Group 1 (Unprocessed)',
      2: 'Group 2 (Culinary)',
      3: 'Group 3 (Processed)',
      4: 'Group 4 (Ultra-processed)',
    };
    keySpecs['NOVA Processing'] = novaLabels[product.nova_group];
  }
  if (
    typeof product.ecoscore_grade === 'string' &&
    /^[a-e]$/i.test(product.ecoscore_grade.trim())
  ) {
    keySpecs['Eco-Score'] = `Grade ${product.ecoscore_grade.trim().toUpperCase()}`;
  }
  if (Array.isArray(product.additives_tags) && product.additives_tags.length > 0) {
    const formatted = product.additives_tags
      .slice(0, 4)
      .map((tag) => tag.replace(/^en:/i, '').toUpperCase());
    keySpecs['Additives'] = `${product.additives_tags.length} (${formatted.join(', ')})`;
  }

  const lastModifiedAt =
    typeof product.last_modified_t === 'number' && product.last_modified_t > 0
      ? product.last_modified_t * 1000
      : null;
  const isOutdated =
    (lastModifiedAt !== null && Date.now() - lastModifiedAt > FOSS_MAX_AGE_MS) ||
    (lastModifiedAt === null && ingredients.length === 0);

  return {
    brand: brand || name || 'Unknown',
    productName: name || brand || 'Unknown',
    skuOrBarcode: product.code || '',
    marketRegion,
    source: sourceLabel,
    sourceUrl: product.code
      ? `${baseUrl}/product/${encodeURIComponent(product.code)}`
      : undefined,
    imageUrl:
      typeof product.image_front_small_url === 'string' &&
      product.image_front_small_url.startsWith('https://')
        ? product.image_front_small_url
        : null,
    countryOfOrigin: product.origins || null,
    materialsOrIngredients: ingredients,
    keySpecs,
    packSize: product.quantity,
    categoryHint,
    lastModifiedAt,
    isOutdated,
  };
}

function recordToGlobalCounterpart(
  record: BarcodeLookupRecord
): GlobalCounterpart {
  const { region, currency } = toGlobalRegionCurrency(record.marketRegion);
  return {
    brand: record.brand,
    productName: record.productName,
    region,
    skuOrBarcode: record.skuOrBarcode || null,
    source: record.source,
    sourceUrl: record.sourceUrl,
    imageUrl: record.imageUrl ?? null,
    priceOriginal:
      record.currency && record.currency !== 'INR' && record.priceOriginal
        ? record.priceOriginal
        : null,
    currency,
    countryOfOrigin: record.countryOfOrigin || `${region} (${record.source})`,
    materialsOrIngredients: record.materialsOrIngredients,
    keySpecs: record.keySpecs,
    packSize: record.packSize,
    lastModifiedAt: record.lastModifiedAt ?? null,
    isOutdated: record.isOutdated ?? false,
  };
}

function inferCategoryFromUpc(category?: string, title?: string): ProductCategory | undefined {
  const text = `${category ?? ''} ${title ?? ''}`.toLowerCase();
  if (/(beauty|skin|lotion|cream|cosmetic|shampoo|personal care|health)/.test(text)) {
    return 'skincare';
  }
  if (/(apparel|clothing|shirt|pants|jeans|shoe|fashion)/.test(text)) {
    return 'apparel';
  }
  if (/(electronic|phone|headphone|computer|gadget|audio|camera)/.test(text)) {
    return 'electronics';
  }
  if (/(food|grocery|beverage|snack|cookie|chip|chocolate|drink)/.test(text)) {
    return 'packaged_food';
  }
  return undefined;
}

const REGISTRY_HEADERS = {
  'User-Agent': 'GlobalTwin-PWA/1.0 (https://localhost)',
  Accept: 'application/json',
};

/**
 * Step A multi-registry barcode resolver:
 *   1. Open Food Facts (FMCG & food)
 *   2. Open Beauty Facts (skincare & cosmetics)
 *   3. UPCitemdb trial lookup (general retail, snacks, US/global UPCs)
 */
export async function lookupBarcodeAcrossRegistries(
  rawBarcode: string
): Promise<BarcodeLookupRecord | null> {
  const barcode = rawBarcode.trim();
  if (!/^[0-9A-Za-z-]{6,18}$/.test(barcode)) return null;
  // Reject degenerate/placeholder barcodes (e.g. 0000000000000, 1111111111111)
  // that sometimes have corrupt entries in public UPC databases
  if (/^(\d)\1{7,}$/.test(barcode)) return null;

  // 1. Open Food Facts
  try {
    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
      barcode
    )}.json?fields=code,product_name,product_name_en,brands,quantity,ingredients_text,ingredients_text_en,origins,countries_tags,image_front_small_url,nutriments,nutriscore_grade,nova_group,ecoscore_grade,additives_tags,nutrient_levels,last_modified_t`;
    const res = await fetch(url, {
      headers: REGISTRY_HEADERS,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        status?: number;
        product?: OffProduct;
      };
      if (data.status === 1 && data.product) {
        const rec = normalizeOffToRecord(
          data.product,
          'Open Food Facts API',
          'https://world.openfoodfacts.org',
          'packaged_food'
        );
        if (rec) return rec;
      }
    }
  } catch {
    // Continue to next registry
  }

  // 2. Open Beauty Facts (skincare / cosmetics)
  try {
    const url = `https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(
      barcode
    )}.json?fields=code,product_name,product_name_en,brands,quantity,ingredients_text,ingredients_text_en,origins,countries_tags,image_front_small_url,last_modified_t`;
    const res = await fetch(url, {
      headers: REGISTRY_HEADERS,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        status?: number;
        product?: OffProduct;
      };
      if (data.status === 1 && data.product) {
        const rec = normalizeOffToRecord(
          data.product,
          'Open Beauty Facts API',
          'https://world.openbeautyfacts.org',
          'skincare'
        );
        if (rec) return rec;
      }
    }
  } catch {
    // Continue to next registry
  }

  // 3. Open Products Facts (general non-food retail items — FOSS)
  try {
    const url = `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(
      barcode
    )}.json?fields=code,product_name,product_name_en,brands,quantity,origins,countries_tags,image_front_small_url,last_modified_t`;
    const res = await fetch(url, {
      headers: REGISTRY_HEADERS,
      signal: AbortSignal.timeout(6000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        status?: number;
        product?: OffProduct;
      };
      if (data.status === 1 && data.product) {
        const rec = normalizeOffToRecord(
          data.product,
          'Open Products Facts API',
          'https://world.openproductsfacts.org'
        );
        if (rec) return rec;
      }
    }
  } catch {
    // Continue to next registry
  }

  // 4. UPCitemdb (general retail UPC/EAN — accepts 12-14 digits)
  if (/^\d{12,14}$/.test(barcode)) {
    const lookupCode =
      barcode.length === 13 && barcode.startsWith('0')
        ? barcode.slice(1)
        : barcode;
    try {
      const url = `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(
        lookupCode
      )}`;
      const res = await fetch(url, {
        headers: REGISTRY_HEADERS,
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          code?: string;
          items?: UpcItem[];
        };
        const item = data.items?.[0];
        const rawBrand = (item?.brand ?? '').trim();
        const isGenericBrand =
          !rawBrand || /^(n\/a|na|none|unknown|generic)$/i.test(rawBrand);
        if (item && item.title && !isGenericBrand) {
          const desc = (item.description ?? '').trim();
          const ingMatch = desc.match(/ingredients?:\s*([^.]+)/i);
          const ingredients = ingMatch
            ? ingMatch[1]
                .split(/[,;]+/)
                .map((v) => v.trim())
                .filter(Boolean)
                .slice(0, 18)
            : [];
          const pricedOffer = item.offers?.find(
            (o) => typeof o.price === 'number' && o.price > 0
          );
          const offerCurrency =
            pricedOffer?.currency === 'CAD'
              ? 'CAD'
              : pricedOffer?.currency === 'GBP'
                ? 'GBP'
                : pricedOffer?.currency === 'EUR'
                  ? 'EUR'
                  : pricedOffer?.currency === 'INR'
                    ? 'INR'
                    : pricedOffer?.currency === 'USD'
                      ? 'USD'
                      : null;

          return {
            brand: (item.brand ?? '').trim() || (item.title ?? '').split(/\s+/)[0] || '',
            productName: (item.title ?? '').trim() || (item.brand ?? '').trim(),
            skuOrBarcode: item.ean || item.upc || barcode,
            marketRegion: detectMarketRegion([], item.ean || item.upc || barcode),
            source: 'UPCitemdb API',
            countryOfOrigin: null,
            materialsOrIngredients: ingredients,
            keySpecs: {
              ...(item.category ? { Category: item.category } : {}),
              ...(item.model ? { Model: item.model } : {}),
              ...(desc && !ingMatch ? { Description: desc.slice(0, 180) } : {}),
            },
            categoryHint: inferCategoryFromUpc(item.category, item.title),
            priceOriginal: pricedOffer?.price ?? null,
            currency: offerCurrency,
          };
        }
      }
    } catch {
      // Gracefully return null
    }
  }

  return null;
}

/**
 * Step B helper: Query Open Food Facts for packaged food search terms or barcodes,
 * strictly filtering by target market so an Indian product is never compared to itself.
 */
export async function lookupOpenFoodFacts(
  barcode?: string | null,
  query?: string | null,
  options?: { targetMarket?: 'global' | 'india' }
): Promise<GlobalCounterpart | null> {
  const targetMarket = options?.targetMarket ?? 'global';

  const matchesTargetMarket = (rec: BarcodeLookupRecord): boolean => {
    if (targetMarket === 'india') {
      return rec.marketRegion === 'IN';
    }
    return rec.marketRegion !== 'IN';
  };

  if (barcode && /^[0-9A-Za-z-]{6,18}$/.test(barcode.trim())) {
    try {
      const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
        barcode.trim()
      )}.json?fields=code,product_name,product_name_en,brands,quantity,ingredients_text,ingredients_text_en,origins,countries_tags,image_front_small_url,nutriments,nutriscore_grade,nova_group,ecoscore_grade,additives_tags,nutrient_levels,last_modified_t`;
      const res = await fetch(url, {
        headers: REGISTRY_HEADERS,
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          status?: number;
          product?: OffProduct;
        };
        if (data.status === 1 && data.product) {
          const rec = normalizeOffToRecord(
            data.product,
            'Open Food Facts API',
            'https://world.openfoodfacts.org',
            'packaged_food'
          );
          if (rec && matchesTargetMarket(rec)) {
            return recordToGlobalCounterpart(rec);
          }
        }
      }
    } catch {
      // Continue to text search
    }
  }

  if (query && query.trim().length >= 3) {
    try {
      const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
        query.trim()
      )}&search_simple=1&action=process&json=1&page_size=6&fields=code,product_name,product_name_en,brands,quantity,ingredients_text,ingredients_text_en,origins,countries_tags,image_front_small_url,nutriments,nutriscore_grade,nova_group,ecoscore_grade,additives_tags,nutrient_levels`;
      const res = await fetch(url, {
        headers: REGISTRY_HEADERS,
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as { products?: OffProduct[] };
        const candidate = data.products?.find((p) => {
          const region = detectMarketRegion(p.countries_tags, p.code);
          return targetMarket === 'india' ? region === 'IN' : region !== 'IN' && region !== 'OTHER';
        });
        if (candidate) {
          const rec = normalizeOffToRecord(
            candidate,
            'Open Food Facts API',
            'https://world.openfoodfacts.org',
            'packaged_food'
          );
          if (rec) {
            return recordToGlobalCounterpart(rec);
          }
        }
      }
    } catch {
      // Gracefully return null
    }
  }

  return null;
}

export interface OpenPricesObservation {
  price: number;
  currency: string;
  region: string;
  store: string | null;
  date: string | null;
}

export interface OpenPricesLookupResult {
  indiaPrice: OpenPricesObservation | null;
  globalPrice: OpenPricesObservation | null;
}

interface RawOpenPriceItem {
  price?: number;
  currency?: string;
  date?: string;
  location?: {
    osm_address_country_code?: string;
    osm_name?: string;
  };
}

function normalizeCountryCode(raw?: string | null): string {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'GB') return 'UK';
  return upper || 'EU';
}

/**
 * FOSS Open Prices API (prices.openfoodfacts.org):
 * Fetches real crowdsourced retail shelf prices by barcode and country.
 */
export async function lookupOpenPrices(
  rawBarcode?: string | null
): Promise<OpenPricesLookupResult> {
  const barcode = (rawBarcode ?? '').trim();
  if (!/^\d{6,18}$/.test(barcode) || /^(\d)\1{7,}$/.test(barcode)) {
    return { indiaPrice: null, globalPrice: null };
  }

  try {
    const url = `https://prices.openfoodfacts.org/api/v1/prices?product_code=${encodeURIComponent(
      barcode
    )}&page_size=12`;
    const res = await fetch(url, {
      headers: REGISTRY_HEADERS,
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      return { indiaPrice: null, globalPrice: null };
    }

    const data = (await res.json()) as { items?: RawOpenPriceItem[] };
    const items = Array.isArray(data.items) ? data.items : [];

    const observations: OpenPricesObservation[] = [];
    for (const item of items) {
      if (
        typeof item.price !== 'number' ||
        !Number.isFinite(item.price) ||
        item.price <= 0 ||
        !item.currency
      ) {
        continue;
      }
      const currency = item.currency.trim().toUpperCase();
      const rawCountry = item.location?.osm_address_country_code ?? '';
      const region = rawCountry
        ? normalizeCountryCode(rawCountry)
        : currency === 'INR'
          ? 'IN'
          : currency === 'GBP'
            ? 'UK'
            : currency === 'CAD'
              ? 'CA'
              : currency === 'JPY'
                ? 'JP'
                : currency === 'AUD'
                  ? 'AU'
                  : currency === 'USD'
                    ? 'US'
                    : 'EU';

      observations.push({
        price: currency === 'INR' || currency === 'JPY' || currency === 'KRW'
          ? Math.round(item.price)
          : Number(item.price.toFixed(2)),
        currency,
        region,
        store: item.location?.osm_name?.trim() || null,
        date: item.date || null,
      });
    }

    // Sort newest first
    observations.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

    const indiaPrice =
      observations.find((o) => o.region === 'IN' || o.currency === 'INR') ?? null;
    const globalPrice =
      observations.find((o) => o.region !== 'IN' && o.currency !== 'INR') ?? null;

    return { indiaPrice, globalPrice };
  } catch {
    return { indiaPrice: null, globalPrice: null };
  }
}

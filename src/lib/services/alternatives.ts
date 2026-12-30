import { callGeminiJson } from '@/lib/services/gemini';
import {
  findExactProductPage,
  isBareHomepageUrl,
  isSafePublicHttpsUrl,
  isSearchEngineUrl,
} from '@/lib/services/web-search';
import type {
  ExtractedProduct,
  GlobalCounterpart,
  IndiaAlternative,
  PriceNormalization,
  ProductCategory,
  PurchaseLink,
  QualityDelta,
  ValueVerdict,
} from '@/types/global-twin';

export interface RawGeminiAlternative {
  brand?: string;
  productName?: string;
  approxPriceInr?: number | string;
  qualityAdvantage?: string;
  whyBetterThanCurrent?: string;
  whereToBuyIndia?: string;
  officialSiteUrl?: string | null;
  productLinks?: Array<{ store?: string; url?: string }> | null;
  isIndianOrMicroBrand?: boolean;
  brandTypeBadge?: string | null;
  beatsGlobalOn?: string | null;
}

export function buildAmazonSearchUrl(
  brand: string,
  productName: string
): string {
  const q = `${brand} ${productName}`.trim();
  if (!q) return '';
  return `https://www.amazon.in/s?k=${encodeURIComponent(q)}`;
}

function isMeaningfulProductQuery(brand: string, productName: string): boolean {
  const b = brand.trim();
  const p = productName.trim();
  return b.length >= 2 && p.length >= 2;
}

/**
 * Priority-2 store search query URLs for a specific product (NEVER store homepages).
 */
export function buildStoreSearchLinks(
  brand: string,
  productName: string,
  whereToBuyIndia: string,
  category: ProductCategory
): PurchaseLink[] {
  if (!isMeaningfulProductQuery(brand, productName)) {
    return [];
  }

  const query = `${brand} ${productName}`.trim();
  const enc = encodeURIComponent(query);
  const slug = encodeURIComponent(
    query
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
  );

  const links: PurchaseLink[] = [];
  const seen = new Set<string>();
  const add = (store: string, url: string) => {
    const key = store.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    links.push({ store, url });
  };

  const tokens = whereToBuyIndia
    .split(/[/,&]+|\band\b/i)
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);

  for (const t of tokens) {
    if (t.includes('amazon')) add('Search on Amazon.in', `https://www.amazon.in/s?k=${enc}`);
    else if (t.includes('flipkart')) add('Search on Flipkart', `https://www.flipkart.com/search?q=${enc}`);
    else if (t.includes('myntra')) add('Search on Myntra', `https://www.myntra.com/${slug}`);
    else if (t.includes('nykaa')) add('Search on Nykaa', `https://www.nykaa.com/search/result/?q=${enc}`);
    else if (t.includes('blinkit')) add('Search on Blinkit', `https://blinkit.com/s/?q=${enc}`);
    else if (t.includes('zepto')) add('Search on Zepto', `https://www.zeptonow.com/search?query=${enc}`);
    else if (t.includes('bigbasket') || t.includes('big basket'))
      add('Search on BigBasket', `https://www.bigbasket.com/ps/?q=${enc}`);
    else if (t.includes('ajio')) add('Search on Ajio', `https://www.ajio.com/search/?text=${enc}`);
    else if (t.includes('croma')) add('Search on Croma', `https://www.croma.com/searchB?q=${enc}`);
    else if (t.includes('1mg')) add('Search on Tata 1mg', `https://www.1mg.com/search/all?name=${enc}`);
    else if (t.includes('reliance'))
      add('Search on Reliance Digital', `https://www.reliancedigital.in/search?q=${enc}`);
  }

  if (links.length === 0) {
    if (category === 'packaged_food') {
      add('Search on Amazon.in', `https://www.amazon.in/s?k=${enc}`);
      add('Search on BigBasket', `https://www.bigbasket.com/ps/?q=${enc}`);
    } else if (category === 'skincare') {
      add('Search on Nykaa', `https://www.nykaa.com/search/result/?q=${enc}`);
      add('Search on Amazon.in', `https://www.amazon.in/s?k=${enc}`);
    } else if (category === 'apparel') {
      add('Search on Myntra', `https://www.myntra.com/${slug}`);
      add('Search on Ajio', `https://www.ajio.com/search/?text=${enc}`);
    } else if (category === 'electronics') {
      add('Search on Amazon.in', `https://www.amazon.in/s?k=${enc}`);
      add('Search on Flipkart', `https://www.flipkart.com/search?q=${enc}`);
    } else {
      add('Search on Amazon.in', `https://www.amazon.in/s?k=${enc}`);
    }
  }

  return links.slice(0, 3);
}

/**
 * Enforces strict link priority for alternative products:
 * 1. Verified exact product page link (via live web search — NEVER bare homepages or AI-guessed URLs)
 * 2. Specific product search query on relevant Indian store
 * 3. Empty array [] (no links) instead of false or generic links
 */
export function buildPurchaseLinks(
  brand: string,
  productName: string,
  whereToBuyIndia: string,
  category: ProductCategory
): PurchaseLink[] {
  // Start with Priority-2 store search links; enrichAlternativesWithLiveLinks()
  // prepends verified Priority-1 exact product page URLs found via live web search.
  return buildStoreSearchLinks(brand, productName, whereToBuyIndia, category);
}

export async function enrichAlternativesWithLiveLinks(
  alternatives: IndiaAlternative[]
): Promise<IndiaAlternative[]> {
  if (alternatives.length === 0) return alternatives;

  return Promise.all(
    alternatives.map(async (alt) => {
      const exactHit = await findExactProductPage(alt.brand, alt.productName, 'IN');
      const verifiedExact: PurchaseLink[] = [];

      if (
        exactHit &&
        isSafePublicHttpsUrl(exactHit.url) &&
        !isBareHomepageUrl(exactHit.url) &&
        !isSearchEngineUrl(exactHit.url)
      ) {
        verifiedExact.push(exactHit);
      }

      const fallbackSearch = buildStoreSearchLinks(
        alt.brand,
        alt.productName,
        alt.whereToBuyIndia,
        alt.category
      );

      // Deduplicate by URL and keep Priority-1 exact link first, then up to 2 Priority-2 store searches
      const combined: PurchaseLink[] = [];
      const seenUrls = new Set<string>();
      for (const link of [...verifiedExact, ...fallbackSearch]) {
        if (!link.url || seenUrls.has(link.url)) continue;
        seenUrls.add(link.url);
        combined.push(link);
        if (combined.length >= 3) break;
      }

      return {
        ...alt,
        purchaseLinks: combined,
        searchUrl: combined[0]?.url || '',
      };
    })
  );
}

export function buildPriceComparisonLabel(
  altPrice: number,
  currentMrp: number | null
): string {
  if (!currentMrp || currentMrp <= 0) {
    return altPrice > 0
      ? `~₹${altPrice.toLocaleString('en-IN')} in India`
      : 'Check price in India';
  }
  if (altPrice <= 0) {
    return 'Check price in India';
  }
  const diff = currentMrp - altPrice;
  if (diff > 10) {
    const pct = Math.round((diff / currentMrp) * 100);
    return `Save ~₹${diff.toLocaleString('en-IN')} (${pct}% less)`;
  }
  if (Math.abs(diff) <= 10) {
    return 'Same price point';
  }
  const extra = Math.abs(diff);
  return `+₹${extra.toLocaleString('en-IN')} for upgrade`;
}

export function formatGeminiAlternatives(
  rawList: unknown,
  category: ProductCategory,
  currentMrpInr: number | null
): IndiaAlternative[] {
  if (!Array.isArray(rawList)) return [];
  const results: IndiaAlternative[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const p = entry as RawGeminiAlternative;
    const brand = typeof p.brand === 'string' ? p.brand.trim() : '';
    const productName =
      typeof p.productName === 'string' ? p.productName.trim() : '';
    if (!brand || !productName) continue;

    const rawPrice =
      typeof p.approxPriceInr === 'number'
        ? p.approxPriceInr
        : typeof p.approxPriceInr === 'string'
          ? Number(p.approxPriceInr.replace(/[₹,\s]/g, ''))
          : 0;
    const price = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;

    const whereToBuyIndia =
      typeof p.whereToBuyIndia === 'string' && p.whereToBuyIndia.trim()
        ? p.whereToBuyIndia.trim()
        : '';

    const purchaseLinks = buildPurchaseLinks(
      brand,
      productName,
      whereToBuyIndia,
      category
    );

    const isIndianOrMicroBrand = Boolean(p.isIndianOrMicroBrand);
    const brandTypeBadge =
      typeof p.brandTypeBadge === 'string' && p.brandTypeBadge.trim()
        ? p.brandTypeBadge.trim()
        : isIndianOrMicroBrand
          ? '🇮🇳 Indian Micro-Brand'
          : null;
    const beatsGlobalOn =
      typeof p.beatsGlobalOn === 'string' && p.beatsGlobalOn.trim()
        ? p.beatsGlobalOn.trim()
        : null;

    results.push({
      brand,
      productName,
      category,
      approxPriceInr: price,
      priceComparisonLabel: buildPriceComparisonLabel(price, currentMrpInr),
      qualityAdvantage:
        typeof p.qualityAdvantage === 'string' && p.qualityAdvantage.trim()
          ? p.qualityAdvantage.trim()
          : 'Higher Quality / Cleaner Spec',
      whyBetterThanCurrent:
        typeof p.whyBetterThanCurrent === 'string' && p.whyBetterThanCurrent.trim()
          ? p.whyBetterThanCurrent.trim()
          : 'Offers stronger quality or value in India.',
      whereToBuyIndia,
      purchaseLinks,
      isIndianOrMicroBrand,
      brandTypeBadge,
      beatsGlobalOn,
      source: 'gemini_suggested',
      searchUrl: purchaseLinks[0]?.url || '',
    });

    if (results.length >= 3) break;
  }

  return results.sort(
    (a, b) => Number(Boolean(b.isIndianOrMicroBrand)) - Number(Boolean(a.isIndianOrMicroBrand))
  );
}

/**
 * Recommends 2–3 Indian-available alternatives with equal or better quality
 * at the same or lower INR price point exclusively via live Gemini AI.
 * Returns [] on failure — never falls back to hardcoded examples.
 */
export async function findBetterIndiaAlternatives(
  extracted: ExtractedProduct,
  globalTwin: GlobalCounterpart | null,
  pricing: PriceNormalization,
  qualityDelta: QualityDelta,
  valueVerdict: ValueVerdict
): Promise<IndiaAlternative[]> {
  try {
    const prompt = [
      'Suggest up to 3 genuinely better-quality or healthier alternatives readily sold in India at the SAME or LOWER price.',
      'ACTIVELY PRIORITIZE real Indian brands and Indian micro-brands / homegrown D2C makers that match or beat the global counterpart on ingredients, fabric GSM/blend, disclosed actives, or build specs at the same or lower INR price and affordability.',
      'Return an empty array [] if no clearly better alternatives apply. Do NOT invent fake brands, products, or URLs.',
      `Current Indian Product: ${extracted.brand} ${extracted.productName} (Category: ${extracted.category}, MRP: ${pricing.indiaMrpInr ? `₹${pricing.indiaMrpInr}` : 'unknown'}).`,
      `Global Twin: ${globalTwin ? `${globalTwin.brand} ${globalTwin.productName} (${globalTwin.region})` : 'N/A'}.`,
      `Issue: Quality=${qualityDelta}, Verdict=${valueVerdict}.`,
      'Return STRICT JSON array of 0 to 3 objects:',
      '[{ "brand": string, "productName": string, "approxPriceInr": number, "qualityAdvantage": string, "whyBetterThanCurrent": string, "whereToBuyIndia": string, "isIndianOrMicroBrand": boolean, "brandTypeBadge": string | null, "beatsGlobalOn": string | null }]',
      'List real Indian platforms in "whereToBuyIndia" (e.g. "Amazon.in / Nykaa / BigBasket"). Do NOT guess URLs — links are verified separately via live search.',
    ].join('\n');

    const parsed = await callGeminiJson<RawGeminiAlternative[]>({
      prompt,
      temperature: 0.2,
      timeoutMs: 12000,
    });

    return formatGeminiAlternatives(
      parsed,
      extracted.category,
      pricing.indiaMrpInr
    );
  } catch {
    return [];
  }
}

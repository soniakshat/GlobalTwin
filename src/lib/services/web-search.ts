export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

const USER_AGENT = 'GlobalTwin-FOSS/1.0 (+https://localhost)';
const MAX_SITE_CACHE = 200;
const MAX_SEARCH_CACHE = 150;
const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const globalWebState = globalThis as typeof globalThis & {
  __globalTwinOfficialSiteCache?: Map<string, string | null>;
  __globalTwinSearchCache?: Map<string, { hits: WebSearchHit[]; fetchedAt: number }>;
};

function getSearchCache(): Map<string, { hits: WebSearchHit[]; fetchedAt: number }> {
  if (!globalWebState.__globalTwinSearchCache) {
    globalWebState.__globalTwinSearchCache = new Map();
  }
  return globalWebState.__globalTwinSearchCache;
}

function getSiteCache(): Map<string, string | null> {
  if (!globalWebState.__globalTwinOfficialSiteCache) {
    globalWebState.__globalTwinOfficialSiteCache = new Map();
  }
  return globalWebState.__globalTwinOfficialSiteCache;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSafePublicHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host) ||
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

export function isSearchEngineUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return (
      /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu)\./i.test(host) ||
      host.includes('search.brave.com')
    );
  } catch {
    return true;
  }
}

export function isBareHomepageUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, '');
    if (path === '' || path === '/en' || path === '/en-in' || path === '/in') {
      const hasProductParam = ['p', 'pid', 'id', 'sku', 'product'].some((k) =>
        u.searchParams.has(k)
      );
      return !hasProductParam;
    }
    return false;
  } catch {
    return true;
  }
}

function isMarketplaceOrAggregatorHost(host: string): boolean {
  return /(amazon\.|flipkart\.|myntra\.|nykaa\.|blinkit\.|zeptonow\.|bigbasket\.|ajio\.|croma\.|reliancedigital\.|1mg\.|meesho\.|wikipedia\.|wikidata\.|youtube\.|instagram\.|facebook\.|twitter\.|x\.com|linkedin\.|reddit\.|pinterest\.|quora\.|indiamart\.|justdial\.)/i.test(
    host
  );
}

function isGenericSearchResultUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const p = u.pathname.toLowerCase();
    return (
      p === '/s' ||
      p === '/search' ||
      p.startsWith('/search/') ||
      p.startsWith('/searchb') ||
      p.startsWith('/ps/') ||
      u.searchParams.has('q') && p.length <= 10 ||
      u.searchParams.has('k') && p.length <= 4
    );
  } catch {
    return true;
  }
}

function prettyStoreLabel(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (host.includes('amazon.in')) return 'Amazon.in Product';
    if (host.includes('amazon.')) return 'Amazon Product';
    if (host.includes('flipkart.')) return 'Flipkart Product';
    if (host.includes('nykaa.')) return 'Nykaa Product';
    if (host.includes('myntra.')) return 'Myntra Product';
    if (host.includes('blinkit.')) return 'Blinkit Product';
    if (host.includes('zepto')) return 'Zepto Product';
    if (host.includes('bigbasket.')) return 'BigBasket Product';
    if (host.includes('ajio.')) return 'Ajio Product';
    if (host.includes('croma.')) return 'Croma Product';
    if (host.includes('1mg.')) return 'Tata 1mg Product';
    if (host.includes('reliancedigital.')) return 'Reliance Digital';
    const root = host.split('.')[0] || host;
    return `${root.charAt(0).toUpperCase()}${root.slice(1)} Product`;
  } catch {
    return 'Product Page';
  }
}

/**
 * Live keyless web search using Bing RSS feed with bounded 5-minute in-memory caching.
 * Never attempts to bypass CAPTCHAs or anti-bot gates; returns [] on failure.
 */
export async function searchLiveWeb(
  query: string,
  limit = 5,
  timeoutMs = 3500
): Promise<WebSearchHit[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const cache = getSearchCache();
  const cacheKey = `${trimmed.toLowerCase()}::${limit}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < SEARCH_CACHE_TTL_MS) {
    return cached.hits;
  }

  const saveCache = (hits: WebSearchHit[]) => {
    if (cache.has(cacheKey)) cache.delete(cacheKey);
    while (cache.size >= MAX_SEARCH_CACHE) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);
    }
    cache.set(cacheKey, { hits, fetchedAt: Date.now() });
    return hits;
  };

  try {
    const url = `https://www.bing.com/search?format=rss&q=${encodeURIComponent(
      trimmed
    )}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return [];

    const xml = await res.text();
    if (!xml.includes('<item>') && !xml.includes('<item ')) return saveCache([]);
    if (/captcha|verify you are human|robot/i.test(xml.slice(0, 2000))) {
      return [];
    }

    const hits: WebSearchHit[] = [];
    const matches = xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
    for (const m of matches) {
      const block = m[1] || '';
      const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '';
      const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? '';
      const rawDesc =
        block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ?? '';

      const safeUrl = isSafePublicHttpsUrl(decodeXmlEntities(rawLink));
      if (!safeUrl || isSearchEngineUrl(safeUrl)) continue;

      const title = decodeXmlEntities(rawTitle).slice(0, 140);
      const snippet = decodeXmlEntities(rawDesc).slice(0, 280);
      if (!title && !snippet) continue;

      hits.push({ title, url: safeUrl, snippet });
      if (hits.length >= limit) break;
    }

    return saveCache(hits);
  } catch {
    return [];
  }
}

/**
 * Resolves a company's real official HTTPS website using:
 * 1. FOSS Wikidata API (property P856 — official website)
 * 2. Live web search fallback (Bing RSS), filtering out marketplaces & search engines.
 * Returns null if no legitimate official website can be verified (never returns a Google search URL).
 */
export async function resolveOfficialCompanyWebsite(
  brand: string
): Promise<string | null> {
  const cleanBrand = brand.trim();
  if (!cleanBrand || cleanBrand.length < 2) return null;

  const cache = getSiteCache();
  const key = cleanBrand.toLowerCase();
  if (cache.has(key)) {
    return cache.get(key) ?? null;
  }

  const storeResult = (val: string | null) => {
    if (cache.has(key)) cache.delete(key);
    while (cache.size >= MAX_SITE_CACHE) {
      const oldest = cache.keys().next().value;
      if (!oldest) break;
      cache.delete(oldest);
    }
    cache.set(key, val);
    return val;
  };

  // Step 1: FOSS Wikidata lookup (property P856 = official website)
  try {
    const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
      cleanBrand
    )}&language=en&format=json&limit=2`;
    const sRes = await fetch(searchUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (sRes.ok) {
      const sJson = (await sRes.json()) as {
        search?: Array<{ id?: string; description?: string }>;
      };
      const entityId = sJson.search?.[0]?.id;
      if (entityId) {
        const entityUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(
          entityId
        )}&props=claims&format=json`;
        const eRes = await fetch(entityUrl, {
          headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
          signal: AbortSignal.timeout(4000),
        });
        if (eRes.ok) {
          const eJson = (await eRes.json()) as {
            entities?: Record<
              string,
              {
                claims?: {
                  P856?: Array<{
                    mainsnak?: { datavalue?: { value?: string } };
                  }>;
                };
              }
            >;
          };
          const rawSite =
            eJson.entities?.[entityId]?.claims?.P856?.[0]?.mainsnak?.datavalue
              ?.value;
          const safeHttps =
            typeof rawSite === 'string'
              ? isSafePublicHttpsUrl(rawSite.replace(/^http:\/\//i, 'https://'))
              : null;
          if (safeHttps && !isSearchEngineUrl(safeHttps)) {
            const host = new URL(safeHttps).hostname.toLowerCase();
            if (!isMarketplaceOrAggregatorHost(host)) {
              return storeResult(safeHttps);
            }
          }
        }
      }
    }
  } catch {
    // Fall through to live web search
  }

  // Step 2: Live web search fallback
  const hits = await searchLiveWeb(`${cleanBrand} official website`, 5, 4000);
  for (const hit of hits) {
    try {
      const host = new URL(hit.url).hostname.toLowerCase();
      if (isSearchEngineUrl(hit.url) || isMarketplaceOrAggregatorHost(host)) {
        continue;
      }
      // Prefer root/origin of official brand site for clean navigation
      const u = new URL(hit.url);
      const origin = `${u.protocol}//${u.hostname}/`;
      return storeResult(origin);
    } catch {
      continue;
    }
  }

  return storeResult(null);
}

function tokenizeForMatch(text: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'india', 'buy', 'online', 'pack', 'new', 'ml', 'g', 'gm', 'kg', 'of', 'in', 'to', 'a', 'an',
  ]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

function isTrustedRetailOrBrandMatch(
  hit: WebSearchHit,
  brand: string,
  productName: string
): boolean {
  const host = new URL(hit.url).hostname.toLowerCase();
  const titleAndUrl = `${hit.title} ${hit.url}`.toLowerCase();
  const brandTokens = tokenizeForMatch(brand);
  const prodTokens = tokenizeForMatch(productName);

  // Brand name (or compact brand slug) MUST appear in title or URL/hostname
  const brandCompact = brand.toLowerCase().replace(/[^a-z0-9]/g, '');
  const brandHit =
    (brandCompact.length >= 3 && titleAndUrl.replace(/[^a-z0-9]/g, '').includes(brandCompact)) ||
    (brandTokens.length > 0 && brandTokens.every((t) => titleAndUrl.includes(t)));
  if (!brandHit) return false;

  // At least 2 meaningful product tokens (or all if <= 2) must appear in title or URL
  const matchedProd = prodTokens.filter((t) => titleAndUrl.includes(t)).length;
  const requiredProd = prodTokens.length <= 1 ? prodTokens.length : Math.min(2, prodTokens.length);
  if (matchedProd < requiredProd) return false;

  // Must look like a product page (trusted store OR path containing product/shop/p/dp)
  const trustedRetailer =
    /(amazon\.|flipkart\.|nykaa\.|myntra\.|blinkit\.|zeptonow\.|bigbasket\.|ajio\.|croma\.|1mg\.|reliancedigital\.|walmart\.|target\.|sephora\.|boots\.|uniqlo\.|cerave\.|apple\.|samsung\.)/i.test(
      host
    );
  const looksLikeProductPath = /(\/dp\/|\/gp\/product\/|\/p\/|\/product|\/products\/|\/buy|\/shop\/|\/cleansers\/|\/skincare\/)/i.test(
    hit.url
  );
  return trustedRetailer || looksLikeProductPath;
}

/**
 * Relevance-filtered product web search.
 * Calls searchLiveWeb() and discards unrelated noise (e.g., radio/video/alphabet pages)
 * unless the title, URL, or snippet actually references the brand or product tokens.
 * If the first query with extraTerms yields 0 relevant hits, automatically retries
 * with a focused brand + productName query (without extraTerms).
 */
export async function searchProductWeb(
  brand: string,
  productName: string,
  extraTerms = '',
  limit = 5
): Promise<WebSearchHit[]> {
  const b = brand.trim();
  const p = productName.trim();
  const extra = extraTerms.trim();
  const primaryQuery = [b, p, extra].filter(Boolean).join(' ');
  if (!primaryQuery) return [];

  const brandTokens = tokenizeForMatch(b);
  const prodTokens = tokenizeForMatch(p);
  const brandCompact = b.toLowerCase().replace(/[^a-z0-9]/g, '');

  const filterHits = (rawHits: WebSearchHit[]): WebSearchHit[] => {
    const filtered: WebSearchHit[] = [];
    for (const hit of rawHits) {
      const hay = `${hit.title} ${hit.url} ${hit.snippet}`.toLowerCase();
      const hayCompact = hay.replace(/[^a-z0-9]/g, '');
      const brandMatched =
        (brandCompact.length >= 3 && hayCompact.includes(brandCompact)) ||
        (brandTokens.length > 0 && brandTokens.every((t) => hay.includes(t)));
      const prodMatches = prodTokens.filter((t) => hay.includes(t)).length;
      const minProd =
        prodTokens.length === 0 ? 0 : prodTokens.length === 1 ? 1 : Math.min(2, prodTokens.length);

      // Require either (brand match AND at least 1 product token when product is known),
      // OR strong product token match when no brand was provided.
      const isRelevant =
        prodTokens.length === 0
          ? brandMatched
          : brandMatched
            ? prodMatches >= 1
            : prodMatches >= minProd;

      if (isRelevant) {
        filtered.push(hit);
        if (filtered.length >= limit) break;
      }
    }
    return filtered;
  };

  const firstPass = filterHits(
    await searchLiveWeb(primaryQuery, Math.max(limit * 2, 8), 4500)
  );
  if (firstPass.length > 0 || !extra || (!b && !p)) {
    return firstPass;
  }

  // Fallback focused query without extraTerms for stores/products with sparse indexed snippets
  const focusedQuery = [b, p].filter(Boolean).join(' ');
  if (!focusedQuery || focusedQuery === primaryQuery) {
    return [];
  }
  return filterHits(
    await searchLiveWeb(focusedQuery, Math.max(limit * 2, 8), 4500)
  );
}

/**
 * Finds a real, verified specific product page URL via live web search.
 * Explicitly rejects bare store homepages, search-query URLs, search engines,
 * and unrelated web pages whose title/URL do not match the brand & product.
 */
export async function findExactProductPage(
  brand: string,
  productName: string,
  market: string = 'IN'
): Promise<{ store: string; url: string } | null> {
  const queryText = `${brand} ${productName}`.trim();
  if (!queryText) return null;

  const marketLabel =
    market.toUpperCase() === 'IN'
      ? 'India buy'
      : `${market.toUpperCase()} buy`;

  const hits = await searchLiveWeb(`${queryText} ${marketLabel}`, 6, 4500);
  for (const hit of hits) {
    if (
      isSearchEngineUrl(hit.url) ||
      isBareHomepageUrl(hit.url) ||
      isGenericSearchResultUrl(hit.url)
    ) {
      continue;
    }
    const host = new URL(hit.url).hostname.toLowerCase();
    if (/(wikipedia\.|youtube\.|instagram\.|facebook\.|reddit\.|quora\.)/i.test(host)) {
      continue;
    }
    if (!isTrustedRetailOrBrandMatch(hit, brand, productName)) {
      continue;
    }
    return {
      store: prettyStoreLabel(hit.url),
      url: hit.url,
    };
  }

  return null;
}

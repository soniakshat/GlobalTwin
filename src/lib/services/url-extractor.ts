import { detectProductCategory } from '@/lib/categories';
import type {
  AnyCurrencyCode,
  ExtractedProduct,
  SourceRegion,
} from '@/types/global-twin';

export interface UrlExtractionResult {
  valid: boolean;
  error?: string;
  normalizedUrl: string;
  storeName: string;
  sourceRegion: SourceRegion;
  sourcePriceOriginal: number | null;
  sourceCurrency: AnyCurrencyCode | null;
  extractedPartial: Partial<ExtractedProduct>;
  rawDescription: string;
  fetchedLiveMeta: boolean;
  warnings: string[];
}

function isBlockedIpv4(ip: string): boolean {
  const ipv4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  if (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  ) {
    return true;
  }
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname
    .toLowerCase()
    .trim()
    .replace(/^\[/, '')
    .replace(/\]$/, '');

  if (
    !host ||
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // Block IPv4 loopback, RFC1918 private networks, CGNAT, and link-local metadata endpoints
  if (isBlockedIpv4(host)) {
    return true;
  }

  // Block IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice(7);
    if (isBlockedIpv4(mapped)) return true;
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const a = (hi >> 8) & 0xff;
      const b = hi & 0xff;
      const c = (lo >> 8) & 0xff;
      const d = lo & 0xff;
      if (isBlockedIpv4(`${a}.${b}.${c}.${d}`)) return true;
    }
  }

  // Block IPv6 ULA (fc00::/7) and link-local (fe80::/10)
  if (/^f[cd][0-9a-f]{2}:/i.test(host) || /^fe[89ab][0-9a-f]:/i.test(host)) {
    return true;
  }

  return false;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

async function fetchWithSafeRedirects(
  initialUrl: string,
  init: Omit<RequestInit, 'redirect'>,
  maxRedirects = 4
): Promise<{ response: Response | null; blockedRedirect: boolean; botBlocked: boolean }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = new URL(currentUrl);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      isBlockedHostname(parsed.hostname)
    ) {
      return { response: null, blockedRedirect: true, botBlocked: false };
    }

    const res = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
    });

    if (REDIRECT_STATUSES.has(res.status)) {
      const location = res.headers.get('location');
      if (!location || hop === maxRedirects) {
        return { response: res, blockedRedirect: false, botBlocked: false };
      }
      const nextUrl = new URL(location, currentUrl);
      if (
        (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') ||
        isBlockedHostname(nextUrl.hostname)
      ) {
        return { response: null, blockedRedirect: true, botBlocked: false };
      }
      if (/^\/(blocked|captcha|robot-check|verify)\b/i.test(nextUrl.pathname)) {
        return { response: null, blockedRedirect: false, botBlocked: true };
      }
      currentUrl = nextUrl.toString();
      continue;
    }

    return { response: res, blockedRedirect: false, botBlocked: false };
  }

  return { response: null, blockedRedirect: false, botBlocked: false };
}

const MARKETPLACE_DOMAINS = [
  'amazon.',
  'walmart.',
  'flipkart.',
  'myntra.',
  'nykaa.',
  'blinkit.',
  'zeptonow.',
  'zepto.',
  'swiggy.',
  'bigbasket.',
  'ajio.',
  'croma.',
  'target.com',
  'bestbuy.',
  'sephora.',
  'shoppersdrugmart.',
  'ulta.com',
  'costco.',
  'cvs.com',
  'walgreens.',
  'boots.com',
  'selfridges.',
  'tesco.com',
  'meesho.',
  'tatacliq.',
  'reliancedigital.',
  '1mg.com',
  'jiomart.',
  'ebay.',
  'etsy.com',
  'dm.de',
  'carrefour.',
];

function isMultiBrandMarketplace(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^(www\d?|m|shop|store)\./, '');
  return MARKETPLACE_DOMAINS.some((domain) => host.includes(domain));
}

function mapRegionToken(raw: string): SourceRegion | null {
  const token = raw.toLowerCase().trim();
  if (token === 'in' || token === 'inr') return 'IN';
  if (token === 'ca' || token === 'cad') return 'CA';
  if (token === 'us' || token === 'usa' || token === 'usd') return 'US';
  if (token === 'gb' || token === 'uk' || token === 'gbp') return 'UK';
  if (token === 'de') return 'DE';
  if (token === 'fr') return 'FR';
  if (token === 'jp' || token === 'jpy') return 'JP';
  if (token === 'au' || token === 'aud') return 'AU';
  if (token === 'sg' || token === 'sgd') return 'SG';
  if (token === 'kr' || token === 'krw') return 'KR';
  if (token === 'ch' || token === 'chf') return 'CH';
  if (
    token === 'eu' ||
    token === 'eur' ||
    token === 'nl' ||
    token === 'es' ||
    token === 'it'
  ) {
    return 'EU';
  }
  return null;
}

const REGION_DISPLAY_NAMES: Record<SourceRegion, string> = {
  IN: 'India',
  US: 'US',
  CA: 'Canada',
  UK: 'UK',
  DE: 'Germany',
  FR: 'France',
  JP: 'Japan',
  AU: 'Australia',
  SG: 'Singapore',
  KR: 'South Korea',
  CH: 'Switzerland',
  EU: 'Europe',
  OTHER: '',
};

function deriveBrandFromHostname(hostname: string): string | null {
  const stripped = hostname
    .toLowerCase()
    .replace(/^(?:www\d*|m|shop|store|buy|global|intl|in|ca|us|uk|eu)\./i, '')
    .replace(
      /\.(?:co\.(?:in|uk|jp|kr|nz|za)|com\.(?:au|sg|br|mx|tr)|com|ca|in|uk|de|fr|jp|au|sg|kr|ch|nl|es|it|eu|net|org|io|co|shop|store|app|me)$/i,
      ''
    );

  const primary = stripped.split('.')[0]?.trim() || '';
  if (!primary || primary.length < 2 || /^\d+$/.test(primary)) return null;
  if (primary === 'hm') return 'H&M';

  return primary
    .replace(/[-_]+/g, ' ')
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function detectStoreName(
  hostname: string,
  pathname = '',
  region: SourceRegion = 'OTHER'
): string {
  const host = hostname.toLowerCase().replace(/^www\d*\./, '');
  const regionSuffix = REGION_DISPLAY_NAMES[region]
    ? ` ${REGION_DISPLAY_NAMES[region]}`
    : '';

  if (host.includes('amazon.in')) return 'Amazon.in';
  if (host.includes('amazon.ca')) return 'Amazon Canada';
  if (host.includes('amazon.co.uk')) return 'Amazon UK';
  if (host.includes('amazon.co.jp')) return 'Amazon Japan';
  if (host.includes('amazon.com.au')) return 'Amazon Australia';
  if (host.includes('amazon.sg')) return 'Amazon Singapore';
  if (host.includes('amazon.de')) return 'Amazon Germany';
  if (host.includes('amazon.fr')) return 'Amazon France';
  if (host.includes('amazon.es')) return 'Amazon Spain';
  if (host.includes('amazon.it')) return 'Amazon Italy';
  if (host.includes('amazon.nl')) return 'Amazon Netherlands';
  if (host.includes('amazon.com')) return 'Amazon US';
  if (host.includes('amazon.')) return 'Amazon';
  if (host.includes('walmart.ca')) return 'Walmart Canada';
  if (host.includes('walmart.com')) return 'Walmart';
  if (host.includes('target.com')) return 'Target';
  if (host.includes('bestbuy.ca')) return 'Best Buy Canada';
  if (host.includes('bestbuy.com')) return 'Best Buy';
  if (host.includes('sephora.ca')) return 'Sephora Canada';
  if (host.includes('sephora.com')) return 'Sephora US';
  if (host.includes('shoppersdrugmart.ca')) return 'Shoppers Drug Mart';
  if (host.includes('ulta.com')) return 'Ulta';
  if (host.includes('costco.ca')) return 'Costco Canada';
  if (host.includes('costco.com')) return 'Costco';
  if (host.includes('cvs.com')) return 'CVS';
  if (host.includes('walgreens.com')) return 'Walgreens';
  if (host.includes('boots.com')) return 'Boots UK';
  if (host.includes('selfridges.com')) return 'Selfridges UK';
  if (host.includes('tesco.com')) return 'Tesco UK';
  if (host.includes('dm.de')) return 'dm Germany';
  if (host.includes('carrefour.fr')) return 'Carrefour France';
  if (host.includes('flipkart.')) return 'Flipkart';
  if (host.includes('myntra.')) return 'Myntra';
  if (host.includes('blinkit.')) return 'Blinkit';
  if (host.includes('zeptonow.') || host.includes('zepto.')) return 'Zepto';
  if (host.includes('swiggy.')) return 'Swiggy Instamart';
  if (host.includes('bigbasket.')) return 'BigBasket';
  if (host.includes('nykaa.')) return 'Nykaa';
  if (host.includes('ajio.')) return 'Ajio';
  if (host.includes('croma.')) return 'Croma';
  if (host.includes('tatacliq.')) return 'Tata CLiQ';
  if (host.includes('reliancedigital.')) return 'Reliance Digital';
  if (host.includes('1mg.com')) return 'Tata 1mg';
  if (host.includes('jiomart.')) return 'JioMart';
  if (host.includes('ebay.')) return `eBay${regionSuffix}`;
  if (host.includes('etsy.')) return 'Etsy';
  if (host.includes('meesho.')) return 'Meesho';
  if (host.includes('hm.com')) return `H&M${regionSuffix}`;
  if (host.includes('zara.com')) return `Zara${regionSuffix}`;
  if (host.includes('uniqlo.com')) return `Uniqlo${regionSuffix}`;

  // Suppress unused variable lint if pathname is passed for future rules
  void pathname;
  return host;
}

function detectSourceRegion(
  hostname: string,
  pathname = '',
  searchParams?: URLSearchParams
): SourceRegion {
  const host = hostname.toLowerCase().replace(/^www\d*\./, '');
  const path = pathname.toLowerCase();

  // 1. Country TLDs (highest signal for country-specific storefronts)
  if (host.endsWith('.co.in') || host.endsWith('.in')) return 'IN';
  if (host.endsWith('.ca')) return 'CA';
  if (host.endsWith('.co.uk') || host.endsWith('.uk')) return 'UK';
  if (host.endsWith('.de')) return 'DE';
  if (host.endsWith('.fr')) return 'FR';
  if (host.endsWith('.co.jp') || host.endsWith('.jp')) return 'JP';
  if (host.endsWith('.com.au') || host.endsWith('.au')) return 'AU';
  if (host.endsWith('.com.sg') || host.endsWith('.sg')) return 'SG';
  if (host.endsWith('.co.kr') || host.endsWith('.kr')) return 'KR';
  if (host.endsWith('.ch')) return 'CH';
  if (/\.(nl|es|it|eu)$/.test(host)) return 'EU';

  // 2. India-only storefronts hosted on .com / .co / .now
  if (
    /(flipkart|myntra|blinkit|zeptonow|zepto|swiggy|bigbasket|nykaa|ajio|croma|tatacliq|reliancedigital|meesho|beminimalist|reequil|thesouledstore|bewakoof|jiomart|thewholetruthfoods|1mg)/.test(
      host
    )
  ) {
    return 'IN';
  }

  // 3. Universal locale path segments on ANY domain (e.g. /en_ca/, /en-in/, /fr-ca/, /ca/en/)
  const localeMatch = path.match(
    /(?:^|\/)(?:en|fr|de|ja|ko|es|it|nl|pt)[_-](in|ca|us|gb|uk|de|fr|jp|au|sg|kr|ch|eu|nl|es|it)(?:\/|$)/i
  );
  if (localeMatch?.[1]) {
    const mapped = mapRegionToken(localeMatch[1]);
    if (mapped) return mapped;
  }

  const rootCountryMatch = path.match(
    /^\/(in|ca|us|uk|gb|de|fr|jp|au|sg|kr|ch|eu|nl|es|it)(?:\/|$)/i
  );
  if (rootCountryMatch?.[1]) {
    const mapped = mapRegionToken(rootCountryMatch[1]);
    if (mapped) return mapped;
  }

  // 4. Region / currency query parameters
  if (searchParams) {
    for (const key of ['country', 'region', 'currency', 'locale', 'market']) {
      const val = searchParams.get(key);
      if (!val) continue;
      const mapped = mapRegionToken(val);
      if (mapped) return mapped;
      const subMatch = val.match(/[_-](in|ca|us|gb|uk|de|fr|jp|au|sg|kr|ch|eu)$/i);
      if (subMatch?.[1]) {
        const subMapped = mapRegionToken(subMatch[1]);
        if (subMapped) return subMapped;
      }
    }
  }

  // 5. Known US-primary retailers on .com
  if (
    host.includes('amazon.com') ||
    /(walmart\.com|target\.com|bestbuy\.com|sephora\.com|ulta\.com|costco\.com|cvs\.com|walgreens\.com)/.test(
      host
    )
  ) {
    return 'US';
  }

  return 'OTHER';
}

const NOISY_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'srsltid',
  'ref',
  'ref_',
  'filters',
  'from',
  'classtype',
  'athbdg',
  'fulfillmentintent',
  'mc_cid',
  'mc_eid',
  'icid',
  'cmpid',
  'tag',
  'linkcode',
  'psc',
  'th',
  'dib',
  'dib_tag',
  'crid',
  'keywords',
  'qid',
  'sprefix',
]);

function stripNoisyQueryParams(url: URL): string {
  const clean = new URL(url.toString());
  for (const key of [...clean.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || NOISY_QUERY_PARAMS.has(lower)) {
      clean.searchParams.delete(key);
    }
  }
  return clean.toString();
}

function defaultCurrencyForRegion(region: SourceRegion): AnyCurrencyCode | null {
  if (region === 'IN') return 'INR';
  if (region === 'US') return 'USD';
  if (region === 'CA') return 'CAD';
  if (region === 'UK') return 'GBP';
  if (region === 'JP') return 'JPY';
  if (region === 'AU') return 'AUD';
  if (region === 'SG') return 'SGD';
  if (region === 'KR') return 'KRW';
  if (region === 'CH') return 'CHF';
  if (region === 'DE' || region === 'FR' || region === 'EU') return 'EUR';
  return null;
}

function normalizeCurrencyCode(raw?: string | null): AnyCurrencyCode | null {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'INR' || upper === 'RS' || upper === '₹') return 'INR';
  if (upper === 'CAD' || upper === 'C$' || upper === 'CA$') return 'CAD';
  if (upper === 'AUD' || upper === 'A$' || upper === 'AU$') return 'AUD';
  if (upper === 'SGD' || upper === 'S$' || upper === 'SG$') return 'SGD';
  if (upper === 'JPY' || upper === '¥') return 'JPY';
  if (upper === 'KRW' || upper === '₩') return 'KRW';
  if (upper === 'CHF') return 'CHF';
  if (upper === 'USD' || upper === '$') return 'USD';
  if (upper === 'EUR' || upper === '€') return 'EUR';
  if (upper === 'GBP' || upper === '£') return 'GBP';
  return null;
}

function humanizeSlug(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[-_+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

const MULTI_WORD_BRANDS = [
  'the ordinary',
  'the souled store',
  'the whole truth',
  'beyond snack',
  'too yumm',
  'rare rabbit',
  'allen solly',
  'van heusen',
  'calvin klein',
  'tommy hilfiger',
  'bombay shirt company',
  'off duty',
  'flying machine',
  'open secret',
  'la roche posay',
  'la roche-posay',
  'h&m',
  'hm',
];

function inferBrandFromTitle(title: string): string | null {
  const lower = title.toLowerCase().trim();
  for (const b of MULTI_WORD_BRANDS) {
    if (lower.startsWith(b)) {
      return b === 'hm' || b === 'h&m'
        ? 'H&M'
        : b.replace(/\b([a-z])/g, (m) => m.toUpperCase());
    }
  }
  const firstToken = title.trim().split(/\s+/)[0];
  if (firstToken && firstToken.length >= 2 && !/^\d+$/.test(firstToken)) {
    return firstToken.replace(/[,:;]+$/, '');
  }
  return null;
}

const NON_PRODUCT_SEGMENTS = new Set([
  'en',
  'fr',
  'de',
  'ja',
  'ko',
  'es',
  'it',
  'nl',
  'pt',
  'in',
  'ca',
  'us',
  'uk',
  'gb',
  'au',
  'sg',
  'kr',
  'ch',
  'eu',
  'men',
  'mens',
  'women',
  'womens',
  'kids',
  'boys',
  'girls',
  'unisex',
  'shop',
  'store',
  'category',
  'categories',
  'catalog',
  'collections',
  'collection',
  'product',
  'products',
  'productpage',
  'buy',
  'item',
  'items',
  'p',
  'pd',
  'dp',
  'ip',
  'gp',
  'prn',
  'prid',
  't',
  's',
  'html',
  'index',
  'default',
  'sale',
  'new',
  'all',
  'view',
  'details',
]);

function isSkuLikeSegment(seg: string): boolean {
  const bare = seg.replace(/\.(html?|php|aspx?)$/i, '');
  if (/^\d{4,18}$/.test(bare)) return true;
  if (/^[A-Z]{1,4}\d{3,8}(?:-\d{2,4})?$/i.test(bare)) return true;
  if (/^B0[A-Z0-9]{8}$/i.test(bare)) return true;
  if (/^A-\d+$/i.test(bare)) return true;
  if (/^P-?\d+$/i.test(bare)) return true;
  return false;
}

function isLocaleSegment(seg: string): boolean {
  return /^(?:en|fr|de|ja|ko|es|it|nl|pt)[_-](?:in|ca|us|gb|uk|de|fr|jp|au|sg|kr|ch|eu|nl|es|it)$/i.test(
    seg
  );
}

function parseSlugHints(
  url: URL,
  storeName: string,
  defaultBrand: string | null = null
): {
  brand: string | null;
  productName: string | null;
  skuOrBarcode: string | null;
} {
  const segments = url.pathname.split('/').filter(Boolean);
  let brand: string | null = defaultBrand;
  let productName: string | null = null;
  let skuOrBarcode: string | null = null;

  // H&M: /en_ca/productpage.1359341002.html (ID-only opaque page)
  if (storeName.startsWith('H&M')) {
    brand = 'H&M';
    const hmMatch = url.pathname.match(/productpage\.(\d+)\.html/i);
    if (hmMatch) {
      skuOrBarcode = hmMatch[1];
      productName = null;
    }
  }
  // Amazon (IN / US / UK / DE / FR / ES / IT / NL / CA / JP / AU / SG): /<slug>/dp/<ASIN>
  else if (storeName.startsWith('Amazon')) {
    const dpIdx = segments.findIndex((s) => s.toLowerCase() === 'dp');
    if (dpIdx >= 0 && segments[dpIdx + 1]) {
      skuOrBarcode = segments[dpIdx + 1].toUpperCase();
      if (dpIdx > 0) {
        productName = humanizeSlug(segments[dpIdx - 1]);
      }
    } else {
      const gpIdx = segments.findIndex((s) => s.toLowerCase() === 'product');
      if (gpIdx >= 0 && segments[gpIdx + 1]) {
        skuOrBarcode = segments[gpIdx + 1].toUpperCase();
      }
    }
  }
  // Walmart: /ip/<slug>/<id>
  else if (storeName.startsWith('Walmart')) {
    const ipIdx = segments.findIndex((s) => s.toLowerCase() === 'ip');
    if (ipIdx >= 0) {
      if (segments[ipIdx + 1] && !/^\d+$/.test(segments[ipIdx + 1])) {
        productName = humanizeSlug(segments[ipIdx + 1]);
      }
      if (segments[ipIdx + 2] && /^\d+$/.test(segments[ipIdx + 2])) {
        skuOrBarcode = segments[ipIdx + 2];
      } else if (segments[ipIdx + 1] && /^\d+$/.test(segments[ipIdx + 1])) {
        skuOrBarcode = segments[ipIdx + 1];
      }
    }
  }
  // Target: /p/<slug>/-/A-<id>
  else if (storeName === 'Target') {
    const pIdx = segments.findIndex((s) => s.toLowerCase() === 'p');
    if (pIdx >= 0 && segments[pIdx + 1]) {
      productName = humanizeSlug(segments[pIdx + 1]);
    }
    const tcin = segments.find((s) => /^A-\d+$/i.test(s));
    if (tcin) {
      skuOrBarcode = tcin.toUpperCase();
    }
  }
  // Sephora: /product/<slug>-P<id>
  else if (storeName.startsWith('Sephora')) {
    const prodIdx = segments.findIndex((s) => s.toLowerCase() === 'product');
    if (prodIdx >= 0 && segments[prodIdx + 1]) {
      const rawSeg = segments[prodIdx + 1];
      const pidMatch = rawSeg.match(/-(P\d+)$/i);
      if (pidMatch) {
        skuOrBarcode = pidMatch[1].toUpperCase();
        productName = humanizeSlug(rawSeg.slice(0, -pidMatch[0].length));
      } else {
        productName = humanizeSlug(rawSeg);
      }
    }
  }
  // Myntra: /<category>/<brand>/<product-slug>/<id>/buy
  else if (storeName === 'Myntra') {
    const buyIdx = segments.findIndex((s) => s.toLowerCase() === 'buy');
    if (buyIdx >= 2) {
      skuOrBarcode = segments[buyIdx - 1];
      productName = humanizeSlug(segments[buyIdx - 2]);
      if (buyIdx >= 3) {
        brand = humanizeSlug(segments[buyIdx - 3]);
      }
    } else if (segments.length >= 3) {
      brand = humanizeSlug(segments[1]);
      productName = humanizeSlug(segments[2]);
    }
  }
  // Blinkit: /prn/<slug>/prid/<id>
  else if (storeName === 'Blinkit') {
    const prnIdx = segments.findIndex((s) => s.toLowerCase() === 'prn');
    const pridIdx = segments.findIndex((s) => s.toLowerCase() === 'prid');
    if (prnIdx >= 0 && segments[prnIdx + 1]) {
      productName = humanizeSlug(segments[prnIdx + 1]);
    }
    if (pridIdx >= 0 && segments[pridIdx + 1]) {
      skuOrBarcode = segments[pridIdx + 1];
    }
  }
  // Flipkart: /<slug>/p/<itemId>
  else if (storeName === 'Flipkart') {
    const pIdx = segments.findIndex((s) => s.toLowerCase() === 'p');
    if (pIdx >= 1) {
      productName = humanizeSlug(segments[pIdx - 1]);
      skuOrBarcode = segments[pIdx + 1] || url.searchParams.get('pid');
    }
  }
  // Universal store-agnostic parser for ANY brand / D2C / global store
  else {
    // Generic opaque productpage.<id>.html fallback
    const opaqueMatch = url.pathname.match(/productpage\.(\d+)\.html/i);
    if (opaqueMatch) {
      skuOrBarcode = opaqueMatch[1];
      productName = null;
    } else {
      // Check common structured patterns: /products/<slug>, /product/<slug>, /pd/<slug>, /item/<slug>, /t/<slug>/<sku>
      const productsIdx = segments.findIndex((s) =>
        /^(products|product|pd|item|ip|t)$/i.test(s)
      );
      if (productsIdx >= 0 && segments[productsIdx + 1]) {
        const candidate = segments[productsIdx + 1];
        if (!isSkuLikeSegment(candidate) && !NON_PRODUCT_SEGMENTS.has(candidate.toLowerCase())) {
          productName = humanizeSlug(candidate);
        } else if (isSkuLikeSegment(candidate)) {
          skuOrBarcode = candidate.replace(/\.(html?|php|aspx?)$/i, '');
        }
        if (
          segments[productsIdx + 2] &&
          isSkuLikeSegment(segments[productsIdx + 2])
        ) {
          skuOrBarcode = segments[productsIdx + 2].replace(/\.(html?|php|aspx?)$/i, '');
        }
      }

      // Check /p/<slug> or /p/<cat>/<slug>/<id> (e.g. Under Armour, Zara, Best Buy, Nykaa)
      if (!productName) {
        const pIdx = segments.findIndex((s) => s.toLowerCase() === 'p');
        if (pIdx >= 0) {
          const after = segments.slice(pIdx + 1).filter((s) => !isLocaleSegment(s));
          const skuSeg = after.find((s) => isSkuLikeSegment(s));
          if (skuSeg) {
            skuOrBarcode = skuSeg.replace(/\.(html?|php|aspx?)$/i, '');
          }
          const slugCandidates = after
            .filter((s) => !isSkuLikeSegment(s) && !NON_PRODUCT_SEGMENTS.has(s.toLowerCase()))
            .filter((s) => s.length >= 4);
          // Prefer the last meaningful multi-word slug (after category segment)
          const multiWord = slugCandidates.filter((s) => /[-_]/.test(s));
          const picked =
            multiWord[multiWord.length - 1] ?? slugCandidates[slugCandidates.length - 1];
          if (picked) {
            productName = humanizeSlug(picked);
          }
        }
      }

      // Check /dp/<ASIN> on any international site
      if (!productName) {
        const dpIdx = segments.findIndex((s) => s.toLowerCase() === 'dp');
        if (dpIdx >= 0) {
          if (dpIdx > 0 && !isLocaleSegment(segments[dpIdx - 1])) {
            productName = humanizeSlug(segments[dpIdx - 1]);
          }
          if (segments[dpIdx + 1]) {
            skuOrBarcode = segments[dpIdx + 1].toUpperCase();
          }
        }
      }

      // Universal fallback: longest meaningful multi-word hyphenated/underscored segment
      if (!productName) {
        const meaningful = segments.filter((s) => {
          const lower = s.toLowerCase().replace(/\.(html?|php|aspx?)$/i, '');
          return (
            lower.length >= 4 &&
            !NON_PRODUCT_SEGMENTS.has(lower) &&
            !isLocaleSegment(s) &&
            !isSkuLikeSegment(s)
          );
        });
        const ranked = meaningful.sort((a, b) => {
          const aWords = a.split(/[-_]+/).length;
          const bWords = b.split(/[-_]+/).length;
          if (aWords !== bWords) return bWords - aWords;
          return b.length - a.length;
        });
        if (ranked[0]) {
          productName = humanizeSlug(ranked[0]);
        }
      }

      if (!skuOrBarcode) {
        const idSeg = segments.find((s) => isSkuLikeSegment(s));
        if (idSeg) {
          skuOrBarcode = idSeg.replace(/\.(html?|php|aspx?)$/i, '');
        }
      }
    }
  }

  if (productName && !brand) {
    brand = inferBrandFromTitle(productName);
  }
  if (productName && brand && productName.toLowerCase().startsWith(brand.toLowerCase())) {
    const stripped = productName.slice(brand.length).trim();
    if (stripped.length >= 3) {
      productName = stripped;
    }
  }

  return { brand, productName, skuOrBarcode };
}

function findJsonLdProductNode(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findJsonLdProductNode(item);
      if (found) return found;
    }
    return null;
  }

  const obj = node as Record<string, unknown>;
  const rawType = obj['@type'];
  const types = Array.isArray(rawType)
    ? rawType.map((t) => String(t))
    : typeof rawType === 'string'
      ? [rawType]
      : [];

  if (types.includes('Product')) {
    return obj;
  }

  // Unwrap @graph arrays (common on Shopify, Next.js, WooCommerce, Nike, Adidas)
  if (Array.isArray(obj['@graph'])) {
    const found = findJsonLdProductNode(obj['@graph']);
    if (found) return found;
  }

  // Unwrap ProductGroup / hasVariant nodes
  if (types.includes('ProductGroup')) {
    if (Array.isArray(obj.hasVariant)) {
      const variant = findJsonLdProductNode(obj.hasVariant);
      if (variant) {
        return {
          ...obj,
          ...variant,
          brand: variant.brand ?? obj.brand,
          name: variant.name ?? obj.name,
          description: variant.description ?? obj.description,
          offers: variant.offers ?? obj.offers,
        };
      }
    }
    return obj;
  }

  if (Array.isArray(obj.hasVariant)) {
    const found = findJsonLdProductNode(obj.hasVariant);
    if (found) return found;
  }

  return null;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#8377;|&#x20b9;/gi, '₹')
    .replace(/&#8364;|&#x20ac;|&euro;/gi, '€')
    .replace(/&#163;|&#xa3;|&pound;/gi, '£')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaContent(html: string, propertyOrName: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${propertyOrName}["'][^>]+content=["']([^"']+)["'][^>]*>|<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${propertyOrName}["'][^>]*>`,
    'i'
  );
  const m = html.match(re);
  const raw = m?.[1] || m?.[2];
  return raw ? decodeHtmlEntities(raw) : null;
}

function parsePriceNumber(
  raw: string | number | null | undefined,
  currency: AnyCurrencyCode | null
): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return currency === 'INR' ? Math.round(raw) : Number(raw.toFixed(2));
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/ca\$|c\$|a\$|au\$|s\$|sg\$|[₹$€£¥₩,\s]|rs\.?|inr|usd|cad|aud|sgd|jpy|krw|chf|eur|gbp/gi, '')
    .match(/(\d+(?:\.\d{1,2})?)/);
  if (!cleaned) return null;
  const n = Number(cleaned[1]);
  if (!Number.isFinite(n) || n <= 0 || n >= 5000000) return null;
  return currency === 'INR' ? Math.round(n) : Number(n.toFixed(2));
}

function looksLikeBotChallenge(html: string): boolean {
  const head = html.slice(0, 6000).toLowerCase();
  return /(captcha|verify you are human|robot check|cloudflare|cf-challenge|access denied|attention required)/.test(
    head
  );
}

/**
 * Parses an Indian OR international product URL (Amazon.in/.com/.co.uk/.de,
 * Walmart, Target, Sephora, Boots, Myntra, Blinkit, Flipkart, Nykaa, etc.)
 * with SSRF-safe best-effort HTML metadata extraction + currency awareness.
 */
export async function extractProductFromUrl(
  rawUrl: string
): Promise<UrlExtractionResult> {
  const trimmed = rawUrl.trim();
  const warnings: string[] = [];

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return {
      valid: false,
      error: 'Please enter a valid product URL (e.g. https://www.myntra.com/...).',
      normalizedUrl: trimmed,
      storeName: 'Unknown',
      sourceRegion: 'OTHER',
      sourcePriceOriginal: null,
      sourceCurrency: null,
      extractedPartial: {},
      rawDescription: '',
      fetchedLiveMeta: false,
      warnings: [],
    };
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return {
      valid: false,
      error: 'Only http:// and https:// product links are supported.',
      normalizedUrl: trimmed,
      storeName: 'Unknown',
      sourceRegion: 'OTHER',
      sourcePriceOriginal: null,
      sourceCurrency: null,
      extractedPartial: {},
      rawDescription: '',
      fetchedLiveMeta: false,
      warnings: [],
    };
  }

  if (isBlockedHostname(parsedUrl.hostname)) {
    return {
      valid: false,
      error: 'Private or local network URLs cannot be fetched.',
      normalizedUrl: parsedUrl.toString(),
      storeName: 'Blocked',
      sourceRegion: 'OTHER',
      sourcePriceOriginal: null,
      sourceCurrency: null,
      extractedPartial: {},
      rawDescription: '',
      fetchedLiveMeta: false,
      warnings: [],
    };
  }

  const normalizedUrl = stripNoisyQueryParams(parsedUrl);
  const sourceRegion = detectSourceRegion(
    parsedUrl.hostname,
    parsedUrl.pathname,
    parsedUrl.searchParams
  );
  const storeName = detectStoreName(
    parsedUrl.hostname,
    parsedUrl.pathname,
    sourceRegion
  );
  const defaultBrand = isMultiBrandMarketplace(parsedUrl.hostname)
    ? null
    : deriveBrandFromHostname(parsedUrl.hostname);
  const slugHints = parseSlugHints(parsedUrl, storeName, defaultBrand);

  let brand = slugHints.brand;
  let productName = slugHints.productName;
  let skuOrBarcode = slugHints.skuOrBarcode;
  let sourcePriceOriginal: number | null = null;
  let sourceCurrency: AnyCurrencyCode | null = defaultCurrencyForRegion(sourceRegion);
  let rawDescription = '';
  let imageUrl: string | null = null;
  let fetchedLiveMeta = false;

  // Single polite HTML fetch with 5s timeout and SSRF-safe redirect checks
  try {
    const { response: res, blockedRedirect, botBlocked } = await fetchWithSafeRedirects(
      normalizedUrl,
      {
        method: 'GET',
        headers: {
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en-IN;q=0.9,en;q=0.8',
          'User-Agent': 'GlobalTwin-ProductChecker/1.0 (+https://localhost)',
        },
        signal: AbortSignal.timeout(5000),
      },
      4
    );

    if (blockedRedirect) {
      warnings.push(
        `Redirect target from ${storeName} was blocked for security — extracted details from the original URL structure.`
      );
    } else if (botBlocked) {
      warnings.push(
        `${storeName} blocks automated page fetching — using the product details from the link and live search instead.`
      );
    } else if (res && res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        const html = (await res.text()).slice(0, 180000);
        if (looksLikeBotChallenge(html)) {
          warnings.push(
            `${storeName} showed an automated verification gate, so Global Twin extracted product details directly from the link structure instead.`
          );
        } else {
          fetchedLiveMeta = true;

          // 1. Parse JSON-LD Product / @graph / ProductGroup block if present
          const ldMatches = html.matchAll(
            /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
          );
          for (const m of ldMatches) {
            try {
              const json = JSON.parse(m[1].trim());
              const productNode = findJsonLdProductNode(json);

              if (productNode) {
                if (typeof productNode.name === 'string' && productNode.name.trim()) {
                  productName = decodeHtmlEntities(productNode.name);
                }
                if (productNode.brand) {
                  const b = productNode.brand as string | { name?: string };
                  const bName = typeof b === 'string' ? b : b?.name;
                  if (typeof bName === 'string' && bName.trim()) {
                    brand = decodeHtmlEntities(bName);
                  }
                }
                const gtin =
                  productNode.gtin13 ||
                  productNode.gtin12 ||
                  productNode.gtin ||
                  productNode.sku ||
                  productNode.productGroupID;
                if (typeof gtin === 'string' && gtin.trim()) {
                  skuOrBarcode = gtin.trim();
                }
                if (typeof productNode.description === 'string') {
                  rawDescription = decodeHtmlEntities(productNode.description).slice(0, 400);
                }
                if (!imageUrl) {
                  const img = productNode.image;
                  const candidateImg =
                    typeof img === 'string'
                      ? img
                      : Array.isArray(img) && typeof img[0] === 'string'
                        ? img[0]
                        : null;
                  if (candidateImg && candidateImg.startsWith('https://')) {
                    imageUrl = candidateImg;
                  }
                }
                const offers = productNode.offers as
                  | { price?: string | number; lowPrice?: string | number; priceCurrency?: string }
                  | Array<{ price?: string | number; lowPrice?: string | number; priceCurrency?: string }>
                  | undefined;
                const offerObj = Array.isArray(offers) ? offers[0] : offers;
                const offerCurr = normalizeCurrencyCode(offerObj?.priceCurrency);
                if (offerCurr) {
                  sourceCurrency = offerCurr;
                }
                const offerPrice = parsePriceNumber(
                  offerObj?.price ?? offerObj?.lowPrice,
                  sourceCurrency
                );
                if (offerPrice) {
                  sourcePriceOriginal = offerPrice;
                }
                break;
              }
            } catch {
              // Ignore malformed JSON-LD blocks
            }
          }

          // 2. OpenGraph / Title fallbacks
          const ogTitle = extractMetaContent(html, 'og:title');
          const ogImageRaw = extractMetaContent(html, 'og:image');
          if (ogImageRaw && ogImageRaw.startsWith('https://')) {
            imageUrl = ogImageRaw;
          }
          const ogDesc =
            extractMetaContent(html, 'og:description') ||
            extractMetaContent(html, 'description');
          const ogPrice =
            extractMetaContent(html, 'product:price:amount') ||
            extractMetaContent(html, 'og:price:amount');
          const ogCurr = normalizeCurrencyCode(
            extractMetaContent(html, 'product:price:currency') ||
              extractMetaContent(html, 'og:price:currency')
          );
          const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];

          if (!productName && ogTitle) {
            productName = ogTitle
              .replace(
                /\s*[-|:]\s*(buy online|amazon\.in|amazon\.com|walmart|target|sephora|boots|myntra|flipkart|blinkit|nykaa).*$/i,
                ''
              )
              .trim();
          } else if (!productName && titleTag) {
            productName = decodeHtmlEntities(titleTag)
              .replace(
                /\s*[-|:]\s*(buy online|amazon\.in|amazon\.com|walmart|target|sephora|boots|myntra|flipkart|blinkit|nykaa).*$/i,
                ''
              )
              .trim();
          }
          if (!rawDescription && ogDesc) {
            rawDescription = ogDesc.slice(0, 400);
          }
          if (ogCurr && sourcePriceOriginal === null) {
            sourceCurrency = ogCurr;
          }
          if (sourcePriceOriginal === null && ogPrice) {
            sourcePriceOriginal = parsePriceNumber(ogPrice, sourceCurrency);
          }
          // Intentionally avoid raw HTML currency regex scraping (it grabs shipping
          // thresholds like ₹499 or bank/coupon banners like ₹500 off).
          if (!brand && productName) {
            brand = inferBrandFromTitle(productName);
          }
        }
      }
    } else if (res) {
      warnings.push(
        `${storeName} returned HTTP ${res.status} to automated fetch — extracted product details from the link path.`
      );
    }
  } catch {
    warnings.push(
      `Could not fetch live HTML from ${storeName} — parsed product info cleanly from the URL slug.`
    );
  }

  const finalCategory = detectProductCategory({
    brand,
    productName,
    ingredientsText: rawDescription,
    url: normalizedUrl,
    storeName,
  });

  // Only set mrpInr when the URL price is genuinely in INR
  const mrpInr =
    sourceCurrency === 'INR' && sourcePriceOriginal !== null
      ? Math.round(sourcePriceOriginal)
      : null;

  return {
    valid: true,
    normalizedUrl,
    storeName,
    sourceRegion,
    sourcePriceOriginal,
    sourceCurrency,
    extractedPartial: {
      brand: brand || storeName,
      productName: productName || 'Product from Link',
      skuOrBarcode: skuOrBarcode || null,
      category: finalCategory,
      mrpInr,
      mrpSource: mrpInr !== null ? 'label_or_url' : null,
      sourceRegion,
      sourcePriceOriginal,
      sourceCurrency,
      sourceUrl: normalizedUrl,
      sourceStore: storeName,
      imageUrl,
    },
    rawDescription,
    fetchedLiveMeta,
    warnings,
  };
}

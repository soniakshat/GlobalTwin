import type { ProductCategory } from '@/types/global-twin';

export interface CategoryMeta {
  id: ProductCategory;
  label: string;
  shortLabel: string;
  phase: 1 | 2;
  enabled: boolean;
  defaultGstRate: number;
  ingredientsLabel: string;
  ingredientsPlaceholder: string;
  focusAttributes: string[];
  placeholderBrand: string;
  placeholderProduct: string;
  placeholderBarcode: string;
  placeholderMrp: string;
}

/**
 * Multi-product category registry covering FMCG & Food, Skincare, Clothing, and Electronics.
 */
export const CATEGORY_REGISTRY: Record<ProductCategory, CategoryMeta> = {
  packaged_food: {
    id: 'packaged_food',
    label: 'FMCG & Food',
    shortLabel: 'FMCG',
    phase: 1,
    enabled: true,
    defaultGstRate: 0.12,
    ingredientsLabel: 'Ingredients & Nutrition',
    ingredientsPlaceholder: 'Optional: list ingredients, oil base, fat/sodium per 100g...',
    focusAttributes: [
      'Oil / fat base',
      'Added sugar & sweeteners',
      'Sodium per 100g',
      'Saturated fat & additives',
      'Pack size & unit price',
    ],
    placeholderBrand: 'Enter brand name',
    placeholderProduct: 'Enter product name and pack size',
    placeholderBarcode: 'Enter barcode or SKU',
    placeholderMrp: 'Enter MRP in INR',
  },
  skincare: {
    id: 'skincare',
    label: 'Skincare',
    shortLabel: 'Skincare',
    phase: 1,
    enabled: true,
    defaultGstRate: 0.18,
    ingredientsLabel: 'INCI Ingredients & Actives',
    ingredientsPlaceholder: 'Optional: list INCI ingredients, actives, fragrance, volume...',
    focusAttributes: [
      'Active ingredients & %',
      'Fragrance / essential oils',
      'UV filter system (SPF)',
      'Preservatives',
      'Volume / packaging',
    ],
    placeholderBrand: 'Enter brand name',
    placeholderProduct: 'Enter product name and volume',
    placeholderBarcode: 'Enter barcode or SKU',
    placeholderMrp: 'Enter MRP in INR',
  },
  apparel: {
    id: 'apparel',
    label: 'Clothing',
    shortLabel: 'Clothing',
    phase: 1,
    enabled: true,
    defaultGstRate: 0.12,
    ingredientsLabel: 'Fabric Blend, GSM & Thread Count',
    ingredientsPlaceholder: 'Optional: fabric % blend, GSM/oz, yarn ply...',
    focusAttributes: [
      'Fabric GSM / Denim oz',
      'Cotton vs polyester blend',
      'Yarn ply / thread count',
      'Stitching & collar build',
      'Country of manufacture',
    ],
    placeholderBrand: 'Enter brand name',
    placeholderProduct: 'Enter garment name or article',
    placeholderBarcode: 'Enter barcode or article SKU',
    placeholderMrp: 'Enter MRP in INR',
  },
  electronics: {
    id: 'electronics',
    label: 'Electronics',
    shortLabel: 'Electronics',
    phase: 1,
    enabled: true,
    defaultGstRate: 0.18,
    ingredientsLabel: 'Chipset, RAM, Battery & Warranty',
    ingredientsPlaceholder: 'Optional: chipset/SoC, RAM/storage, battery, charging...',
    focusAttributes: [
      'Chipset / SoC variant',
      'Thermal & modem efficiency',
      'Battery & charging speed',
      'In-box accessories',
      'Warranty & repairability',
    ],
    placeholderBrand: 'Enter brand name',
    placeholderProduct: 'Enter model name and variant',
    placeholderBarcode: 'Enter barcode or model number',
    placeholderMrp: 'Enter MRP in INR',
  },
  other: {
    id: 'other',
    label: 'Other',
    shortLabel: 'Other',
    phase: 1,
    enabled: false,
    defaultGstRate: 0.18,
    ingredientsLabel: 'Materials / Ingredients / Specs',
    ingredientsPlaceholder: 'Enter key ingredients, fabric, or hardware specs...',
    focusAttributes: ['Origin', 'Composition', 'Specs', 'Price parity'],
    placeholderBrand: 'Enter brand name',
    placeholderProduct: 'Enter product name',
    placeholderBarcode: 'Enter barcode or SKU',
    placeholderMrp: 'Enter MRP in INR',
  },
};

export const SELECTABLE_CATEGORIES: CategoryMeta[] = [
  CATEGORY_REGISTRY.packaged_food,
  CATEGORY_REGISTRY.apparel,
  CATEGORY_REGISTRY.electronics,
  CATEGORY_REGISTRY.skincare,
];

export function getCategoryMeta(category: ProductCategory): CategoryMeta {
  return CATEGORY_REGISTRY[category] ?? CATEGORY_REGISTRY.other;
}

export interface CategoryDetectionSignals {
  brand?: string | null;
  productName?: string | null;
  ingredientsText?: string | null;
  url?: string | null;
  storeName?: string | null;
}

const SKINCARE_RE =
  /(cerave|cetaphil|neutrogena|ordinary|minimalist|deconstruct|re'?equil|loreal|l'oreal|garnier|plum|dot\s*&\s*key|derma\s*co|bioderma|serum|lotion|moistur|cream|cleanser|face\s*wash|sunscreen|spf\s*\d*|niacinamide|retinol|salicylic|hyaluronic|ceramide|toner|skincare|inci|paraben|fragrance[- ]free)/i;

const APPAREL_RE =
  /(h&m|hm\b|zara|uniqlo|levi'?s?|nike|adidas|puma|souled\s*store|bewakoof|snitch|rare\s*rabbit|allen\s*solly|van\s*heusen|u\.?s\.?\s*polo|tommy\s*hilfiger|calvin\s*klein|t-?shirt|tee\b|crewneck|shirt|jean|denim|trouser|pant|hoodie|sweatshirt|jacket|kurta|dress|polo|short|gsm|cotton|polyester|elastane|linen|denim\s*oz|thread\s*count|ply|garment|apparel|clothing)/i;

const ELECTRONICS_RE =
  /(samsung|galaxy|iphone|apple|oneplus|iqoo|pixel|xiaomi|redmi|realme|nothing\s*phone|sony|bose|sennheiser|jbl|soundcore|dyson|hp\b|dell|lenovo|asus|macbook|ipad|airpod|headphone|earbud|earphone|smartwatch|watch\b|laptop|tablet|smartphone|mobile|5g|tv\b|monitor|speaker|charger|camera|vacuum|snapdragon|exynos|bionic|ram\b|rom\b|mah\b|gb\b|tb\b|ssd|oled|amoled|hz\b|watt)/i;

const FOOD_RE =
  /(lay'?s?|kurkure|doritos|pringles|nutella|oreo|kitkat|kit\s*kat|maggi|kellogg|cadbury|nestle|parle|britannia|haldiram|amul|pepsi|coca[- ]?cola|coke|too\s*yumm|beyond\s*snack|tagz|whole\s*truth|pintola|chips|snack|crisps|biscuit|cookie|chocolate|spread|peanut\s*butter|noodle|pasta|cereal|oats|muesli|protein\s*bar|juice|beverage|tea\b|coffee|milk|sauce|ketchup|honey|oil\b|palmolein|sunflower|sodium|saturated\s*fat|kcal|sugar)/i;

/**
 * Multi-signal automatic product category classifier.
 * Combines retailer/hostname hints with brand, title, URL slug, and spec keywords
 * so users never have to manually pick a category (though they can still override).
 */
export function detectProductCategory(
  signals: CategoryDetectionSignals
): ProductCategory {
  const text = [
    signals.brand,
    signals.productName,
    signals.ingredientsText,
    signals.url ? decodeURIComponent(signals.url).replace(/[-_/]+/g, ' ') : '',
  ]
    .filter(Boolean)
    .join(' ');

  const store = `${signals.storeName ?? ''} ${signals.url ?? ''}`.toLowerCase();

  // Score keyword matches across all 4 categories
  const scores: Record<ProductCategory, number> = {
    skincare: 0,
    apparel: 0,
    electronics: 0,
    packaged_food: 0,
    other: 0,
  };

  const countMatches = (re: RegExp, input: string): number => {
    const globalRe = new RegExp(re.source, 'gi');
    const hits = input.match(globalRe);
    return hits ? hits.length : 0;
  };

  scores.skincare += countMatches(SKINCARE_RE, text) * 2;
  scores.apparel += countMatches(APPAREL_RE, text) * 2;
  scores.electronics += countMatches(ELECTRONICS_RE, text) * 2;
  scores.packaged_food += countMatches(FOOD_RE, text) * 2;

  // Store-specific priors
  if (/(myntra|ajio|hm\.com|zara\.com|uniqlo\.com|thesouledstore|bewakoof)/.test(store)) {
    scores.apparel += 3;
  } else if (/(croma|reliancedigital|vijay\s*sales|apple\.com|samsung\.com|oneplus\.in)/.test(store)) {
    scores.electronics += 3;
  } else if (/(nykaa|purplle|tirabeauty|beminimalist|reequil)/.test(store)) {
    scores.skincare += 3;
  } else if (/(blinkit|zepto|bigbasket|instamart|jiomart)/.test(store)) {
    // Quick-commerce carries both groceries and skincare; favor food unless skincare keywords dominate
    scores.packaged_food += scores.skincare >= 2 ? 0 : 2;
  }

  const ordered: Array<[ProductCategory, number]> = [
    ['electronics', scores.electronics],
    ['apparel', scores.apparel],
    ['skincare', scores.skincare],
    ['packaged_food', scores.packaged_food],
  ];
  ordered.sort((a, b) => b[1] - a[1]);

  if (ordered[0][1] > 0) {
    return ordered[0][0];
  }

  return 'packaged_food';
}

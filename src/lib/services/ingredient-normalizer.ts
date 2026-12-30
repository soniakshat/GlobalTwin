export interface CanonicalIngredient {
  key: string;
  label: string;
}

export interface HumanOilBase {
  label: string;
  tier: 'clean' | 'cheap' | 'neutral';
}

const FUNCTIONAL_WRAPPER_RE =
  /^(?:permitted\s+)?(?:natural|synthetic|nature[- ]identical)?\s*(?:acidity|acidic?)\s+regulat(?:or|ors|oros?)\s*\(([^)]+)\)$/i;

const GENERIC_CLASS_WRAPPER_RE =
  /^(?:permitted\s+)?(?:natural|synthetic|nature[- ]identical|refined|edible|added)?\s*(?:colou?r(?:ing|s|ant)?|emulsifier(?:s)?|thickener(?:s)?|stabili[sz]er(?:s)?|preservative(?:s)?|antioxidant(?:s)?|flavo?u?r(?:ing)?\s+enhancer(?:s)?|flavo?u?ring\s+substances?|added\s+flavo?u?r(?:s)?|raising\s+agent(?:s)?|leavening\s+agent(?:s)?|humectant(?:s)?|anti[- ]?caking\s+agent(?:s)?|sweetener(?:s)?|edible\s+vegetable\s+oil(?:s)?|refined\s+vegetable\s+oil(?:s)?|vegetable\s+oil(?:s)?|mineral\s+salt(?:s)?|gelling\s+agent(?:s)?|firming\s+agent(?:s)?|glazing\s+agent(?:s)?|sequestrant(?:s)?)\s*\(([^)]+)\)$/i;

const CANONICAL_RULES: Array<{
  pattern: RegExp;
  key: string;
  label: string;
}> = [
  // Oils & fats (specific before generic)
  {
    pattern: /\b(palm(?:olein|olin|onil| oil| kernel)?)\b/i,
    key: 'palm_oil',
    label: 'Palm Oil',
  },
  {
    pattern: /\b(hydrogenated|vanaspati|interesterified|partially hydrogenated)\b/i,
    key: 'hydrogenated_fat',
    label: 'Hydrogenated Vegetable Fat',
  },
  {
    pattern: /\bsunflower(?:\s+oil)?\b/i,
    key: 'sunflower_oil',
    label: 'Sunflower Oil',
  },
  {
    pattern: /\b(rapeseed|canola)(?:\s+oil)?\b/i,
    key: 'rapeseed_canola_oil',
    label: 'Rapeseed / Canola Oil',
  },
  {
    pattern: /\bolive(?:\s+oil)?\b/i,
    key: 'olive_oil',
    label: 'Olive Oil',
  },
  {
    pattern: /\bcoconut\s+oil\b/i,
    key: 'coconut_oil',
    label: 'Coconut Oil',
  },
  {
    pattern: /\brice\s+bran(?:\s+oil)?\b/i,
    key: 'rice_bran_oil',
    label: 'Rice Bran Oil',
  },
  {
    pattern: /\b(soy\s*bean|soya\s*bean)(?:\s+oil)?\b/i,
    key: 'soybean_oil',
    label: 'Soybean Oil',
  },
  {
    pattern: /\b(groundnut|peanut)\s+oil\b/i,
    key: 'peanut_oil',
    label: 'Peanut Oil',
  },
  {
    pattern: /\bmustard\s+oil\b/i,
    key: 'mustard_oil',
    label: 'Mustard Oil',
  },
  {
    pattern: /\b(corn|maize)\s+oil\b/i,
    key: 'corn_oil',
    label: 'Corn Oil',
  },
  {
    pattern: /\bavocado\s+oil\b/i,
    key: 'avocado_oil',
    label: 'Avocado Oil',
  },
  {
    pattern: /\bcocoa\s+butter\b/i,
    key: 'cocoa_butter',
    label: 'Cocoa Butter',
  },
  {
    pattern: /\bvegetable\s+oil\b/i,
    key: 'vegetable_oil',
    label: 'Vegetable Oil',
  },

  // Sweeteners (HFCS MUST come before general sugar!)
  {
    pattern: /\b(high[\s-]*fructose\s+corn\s+syrup|hfcs|glucose[\s-]*fructose(?:\s+syrup)?)\b/i,
    key: 'hfcs',
    label: 'High Fructose Corn Syrup (HFCS)',
  },
  {
    pattern: /\baspartame\b|\b(?:ins|e)\s*951\b/i,
    key: 'aspartame',
    label: 'Aspartame',
  },
  {
    pattern: /\bacesulfame(?:[\s-]*k|[\s-]*potassium)?\b|\b(?:ins|e)\s*950\b/i,
    key: 'acesulfame_k',
    label: 'Acesulfame K',
  },
  {
    pattern: /\bsucralose\b|\b(?:ins|e)\s*955\b/i,
    key: 'sucralose',
    label: 'Sucralose',
  },
  {
    pattern: /\b(cane\s+sugar|refined\s+sugar|invert\s+sugar|white\s+sugar|sucrose|sugar)\b/i,
    key: 'sugar',
    label: 'Sugar / Sucrose',
  },

  // Beverage & food additives / acids / colours
  {
    pattern: /\bphosphoric\s+acid\b|\b(?:ins|e)\s*338\b/i,
    key: 'phosphoric_acid',
    label: 'Phosphoric Acid',
  },
  {
    pattern: /\bcitric\s+acid\b|\b(?:ins|e)\s*330\b/i,
    key: 'citric_acid',
    label: 'Citric Acid',
  },
  {
    pattern: /\bmalic\s+acid\b|\b(?:ins|e)\s*296\b/i,
    key: 'malic_acid',
    label: 'Malic Acid',
  },
  {
    pattern: /\bcaramel(?:\s+colou?r)?\b|\b150[acd]?\b|\b(?:ins|e)\s*150[acd]?\b/i,
    key: 'caramel_color',
    label: 'Caramel Color',
  },
  {
    pattern: /\b(carbonated|sparkling|soda)\s+water\b/i,
    key: 'carbonated_water',
    label: 'Carbonated Water',
  },
  {
    pattern: /\b(iodi[sz]ed|edible\s+common|common|sea|table)\s+salt\b|\b^salt$\b/i,
    key: 'salt',
    label: 'Salt',
  },
  {
    pattern: /\b(whole[\s-]*wheat(?:\s+flour)?|atta)\b/i,
    key: 'whole_wheat_flour',
    label: 'Whole Wheat Flour',
  },
  {
    pattern: /\b(refined\s+wheat\s+flour|maida|enriched(?:\s+bleached)?\s+wheat\s+flour|all[\s-]*purpose\s+(?:wheat\s+)?flour|wheat\s+flour)\b/i,
    key: 'wheat_flour',
    label: 'Wheat Flour',
  },
  {
    pattern: /\b(soy|soya)\s+lecithin\b|\b(?:ins|e)\s*322\b/i,
    key: 'soy_lecithin',
    label: 'Soy Lecithin',
  },
  {
    pattern: /\bsodium\s+benzoate\b|\b(?:ins|e)\s*211\b/i,
    key: 'sodium_benzoate',
    label: 'Sodium Benzoate',
  },
  {
    pattern: /\bpotassium\s+sorbate\b|\b(?:ins|e)\s*202\b/i,
    key: 'potassium_sorbate',
    label: 'Potassium Sorbate',
  },
  {
    pattern: /\b(sodium\s+bicarbonate|baking\s+soda|sodium\s+hydrogen\s+carbonate)\b|\b(?:ins|e)\s*500\b/i,
    key: 'sodium_bicarbonate',
    label: 'Baking Soda',
  },
  {
    pattern: /\bpotassium\s+chloride\b|\b(?:ins|e)\s*508\b/i,
    key: 'potassium_chloride',
    label: 'Potassium Chloride',
  },
  {
    pattern: /\bguar\s+gum\b|\b(?:ins|e)\s*412\b/i,
    key: 'guar_gum',
    label: 'Guar Gum',
  },
  {
    pattern: /\bxanthan\s+gum\b|\b(?:ins|e)\s*415\b/i,
    key: 'xanthan_gum',
    label: 'Xanthan Gum',
  },
  {
    pattern: /\b(monosodium\s+glutamate|msg)\b|\b(?:ins|e)\s*621\b/i,
    key: 'msg',
    label: 'MSG',
  },
  {
    pattern: /\bdisodium\s+guanylate\b|\b(?:ins|e)\s*627\b/i,
    key: 'disodium_guanylate',
    label: 'Disodium Guanylate',
  },
  {
    pattern: /\bdisodium\s+inosinate\b|\b(?:ins|e)\s*631\b/i,
    key: 'disodium_inosinate',
    label: 'Disodium Inosinate',
  },
  {
    pattern: /\btbhq\b|\b(?:ins|e)\s*319\b/i,
    key: 'tbhq',
    label: 'TBHQ',
  },
  {
    pattern: /\b(natural\s+flavo?u?rs?|flavo?u?ring\s+substances?|natural\s+flavo?u?ring)\b/i,
    key: 'natural_flavor',
    label: 'Natural Flavors',
  },
  {
    pattern: /\bcaffeine\b/i,
    key: 'caffeine',
    label: 'Caffeine',
  },

  // Skincare & Textiles equivalents
  {
    pattern: /\b(spandex|elastane|lycra)\b/i,
    key: 'elastane',
    label: 'Elastane / Spandex',
  },
  {
    pattern: /\b(parfum|fragrance|perfume)\b/i,
    key: 'fragrance',
    label: 'Fragrance',
  },
  {
    pattern: /\b(aqua|purified\s+water|deminerali[sz]ed\s+water|water)\b/i,
    key: 'water',
    label: 'Water',
  },
  {
    pattern: /\b(niacinamide|vitamin\s*b3)\b/i,
    key: 'niacinamide',
    label: 'Niacinamide (Vitamin B3)',
  },
  {
    pattern: /\b(tocopherol|vitamin\s*e)\b/i,
    key: 'vitamin_e',
    label: 'Vitamin E (Tocopherol)',
  },
  {
    pattern: /\b(ascorbic\s+acid|vitamin\s*c)\b/i,
    key: 'vitamin_c',
    label: 'Vitamin C (Ascorbic Acid)',
  },
];

function unwrapFunctionalClass(raw: string): string {
  let text = raw.trim();
  const acidMatch = text.match(FUNCTIONAL_WRAPPER_RE);
  if (acidMatch?.[1]) {
    text = acidMatch[1].trim();
  } else {
    const classMatch = text.match(GENERIC_CLASS_WRAPPER_RE);
    if (classMatch?.[1]) {
      text = classMatch[1].trim();
    }
  }
  return text;
}

function normalizeFallbackText(text: string): string {
  return text
    .toLowerCase()
    .replace(/\((?:ins|e)?\s*\d+[a-z]?\)/gi, '')
    .replace(/\((?:[^)]*)\)/g, ' ')
    .replace(/\bflavours?\b/g, 'flavor')
    .replace(/\bflavors\b/g, 'flavor')
    .replace(/\bcolours?\b/g, 'color')
    .replace(/\bcolors\b/g, 'color')
    .replace(/\biodised\b/g, 'iodized')
    .replace(/\bstabilisers?\b/g, 'stabilizer')
    .replace(/\bdemineralised\b/g, 'demineralized')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Maps regional ingredient phrasing (e.g. "Palmolein", "Palmonil",
 * "Acidity Regulator (Phosphoric Acid)", "Colour (150d)", "Iodised Salt")
 * to a human-friendly canonical key & label so equivalent items match reliably.
 */
export function canonicalizeIngredient(raw: string): CanonicalIngredient {
  const original = raw.trim();
  if (!original) return { key: '', label: '' };

  const unwrapped = unwrapFunctionalClass(original);
  const candidates = unwrapped !== original ? [unwrapped, original] : [original];

  for (const candidate of candidates) {
    // Handle exact bare "salt"
    if (/^salt$/i.test(candidate.trim())) {
      return { key: 'salt', label: 'Salt' };
    }
    for (const rule of CANONICAL_RULES) {
      if (rule.pattern.test(candidate)) {
        return { key: rule.key, label: rule.label };
      }
    }
  }

  const normalizedKey = normalizeFallbackText(unwrapped);
  return {
    key: normalizedKey,
    label: unwrapped || original,
  };
}

const OIL_DETECTION_RULES: Array<{
  pattern: RegExp;
  label: string;
  tier: 'clean' | 'cheap' | 'neutral';
}> = [
  {
    pattern: /\b(palm(?:olein|olin|onil| oil| kernel)?)\b/i,
    label: 'Palm Oil',
    tier: 'cheap',
  },
  {
    pattern: /\b(hydrogenated|vanaspati|interesterified|partially hydrogenated)\b/i,
    label: 'Hydrogenated Vegetable Fat',
    tier: 'cheap',
  },
  {
    pattern: /\bsunflower(?:\s+oil)?\b/i,
    label: 'Sunflower Oil',
    tier: 'clean',
  },
  {
    pattern: /\b(rapeseed|canola)(?:\s+oil)?\b/i,
    label: 'Rapeseed / Canola Oil',
    tier: 'clean',
  },
  {
    pattern: /\bolive(?:\s+oil)?\b/i,
    label: 'Olive Oil',
    tier: 'clean',
  },
  {
    pattern: /\bcoconut\s+oil\b/i,
    label: 'Coconut Oil',
    tier: 'clean',
  },
  {
    pattern: /\brice\s+bran(?:\s+oil)?\b/i,
    label: 'Rice Bran Oil',
    tier: 'clean',
  },
  {
    pattern: /\bavocado\s+oil\b/i,
    label: 'Avocado Oil',
    tier: 'clean',
  },
  {
    pattern: /\bmustard\s+oil\b/i,
    label: 'Mustard Oil',
    tier: 'clean',
  },
  {
    pattern: /\b(groundnut|peanut)\s+oil\b/i,
    label: 'Peanut Oil',
    tier: 'clean',
  },
  {
    pattern: /\b(soy\s*bean|soya\s*bean)(?:\s+oil)?\b/i,
    label: 'Soybean Oil',
    tier: 'neutral',
  },
  {
    pattern: /\b(corn|maize)\s+oil\b/i,
    label: 'Corn Oil',
    tier: 'neutral',
  },
  {
    pattern: /\bcocoa\s+butter\b/i,
    label: 'Cocoa Butter',
    tier: 'neutral',
  },
  {
    pattern: /\bvegetable\s+oil\b/i,
    label: 'Vegetable Oil',
    tier: 'neutral',
  },
];

function matchOilInText(text: string): HumanOilBase | null {
  for (const rule of OIL_DETECTION_RULES) {
    if (rule.pattern.test(text)) {
      return { label: rule.label, tier: rule.tier };
    }
  }
  return null;
}

/**
 * Extracts a human-friendly oil/fat base from either the dedicated spec field
 * OR the full ingredients/specs text (works even if only one side lists it).
 */
export function extractHumanOilBase(
  specValue?: string | null,
  allText = ''
): HumanOilBase | null {
  const cleanedSpec = (specValue ?? '').trim();
  const isSpecUsable =
    cleanedSpec.length > 0 &&
    !/^(not found|not listed|not specified|unknown|n\/a|na|none|null|—|-)$/i.test(
      cleanedSpec
    );

  if (isSpecUsable) {
    const matched = matchOilInText(cleanedSpec);
    if (matched) return matched;
    return { label: cleanedSpec, tier: 'neutral' };
  }

  if (allText.trim()) {
    return matchOilInText(allText);
  }
  return null;
}

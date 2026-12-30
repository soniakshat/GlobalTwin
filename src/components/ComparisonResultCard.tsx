'use client';

import { useState, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Award,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  DatabaseZap,
  ExternalLink,
  Globe2,
  Landmark,
  Pencil,
  RotateCcw,
  Share2,
  Sparkles,
  Store,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { AiDisclaimer } from '@/components/AiDisclaimer';
import { getCategoryMeta } from '@/lib/categories';
import { canonicalizeIngredient } from '@/lib/services/ingredient-normalizer';
import type {
  ComparisonResult,
  DifferenceSeverity,
  HealthOrQualityAssessment,
  MatchTier,
  OverallRating5,
  ProductCategory,
  QualityDelta,
} from '@/types/global-twin';

interface ComparisonResultCardProps {
  result: ComparisonResult;
  uploadedPreviewUrl?: string | null;
  onScanAnother: () => void;
  onSwitchToPhoto?: () => void;
}

type SectionFilter = 'all' | 'pricing' | 'quality' | 'standards' | 'alternatives';
type BreakdownFilter = 'all' | 'compromises' | 'matches';
type CollapsibleKey = 'pricing' | 'quality' | 'actions' | 'alternatives';

const RATING5_CONFIG: Record<
  OverallRating5,
  {
    emoji: string;
    label: string;
    shortLabel: string;
    toneClass: string;
    badgeClass: string;
  }
> = {
  better_in_india: {
    emoji: '🌟',
    label: 'Better Value in India',
    shortLabel: 'Better in IN',
    toneClass: 'gt-tone-better',
    badgeClass: 'gt-badge-better',
  },
  global_parity: {
    emoji: '✅',
    label: 'Global Parity',
    shortLabel: 'Parity',
    toneClass: 'gt-tone-parity',
    badgeClass: 'gt-badge-parity',
  },
  budget_tradeoff: {
    emoji: '💰',
    label: 'Value-Tuned',
    shortLabel: 'Value-Tuned',
    toneClass: 'gt-tone-tradeoff',
    badgeClass: 'gt-badge-tradeoff',
  },
  spec_compromise: {
    emoji: '🔄',
    label: 'Regional Difference',
    shortLabel: 'Regional Diff',
    toneClass: 'gt-tone-info',
    badgeClass: 'gt-badge-parity',
  },
  overpriced_gap: {
    emoji: '🚨',
    label: 'Overpriced Gap',
    shortLabel: 'Overpriced',
    toneClass: 'gt-tone-overpriced',
    badgeClass: 'gt-badge-overpriced',
  },
};

const RATING5_ORDER: OverallRating5[] = [
  'better_in_india',
  'global_parity',
  'budget_tradeoff',
  'spec_compromise',
  'overpriced_gap',
];

function deriveRating5(result: ComparisonResult): OverallRating5 {
  if (result.overallRating5) return result.overallRating5;
  const pct = result.pricing.deltaPercent;
  const isDowngraded =
    result.qualityDelta === 'slightly_downgraded' ||
    result.qualityDelta === 'significantly_downgraded';
  if (
    result.valueVerdict === 'overpaying_skip' ||
    (isDowngraded && pct !== null && pct > 15) ||
    (pct !== null && pct > 25)
  ) {
    return 'overpriced_gap';
  }
  if (result.qualityDelta === 'match' && pct !== null && pct <= -10) {
    return 'better_in_india';
  }
  if (
    result.qualityDelta === 'match' &&
    (pct === null || (pct > -10 && pct <= 10))
  ) {
    return 'global_parity';
  }
  if (isDowngraded && pct !== null && pct <= -5) {
    return 'budget_tradeoff';
  }
  return 'spec_compromise';
}

const SIMPLE_MATCH_META: Record<
  MatchTier,
  { badge: string; toneClass: string; note: string }
> = {
  same_product: {
    badge: '✅ Same Product',
    toneClass: 'gt-tone-better',
    note: 'Comparing the same product sold in both markets.',
  },
  same_brand_similar: {
    badge: '🔄 Similar Product',
    toneClass: 'gt-tone-info',
    note: 'Exact version is not sold in the other market, so we compared a similar product from the same brand.',
  },
  other_brand_same_quality: {
    badge: '🔀 Different Product (Similar Quality)',
    toneClass: 'gt-tone-tradeoff',
    note: 'Same brand is not available in the other market, so we compared a different product with similar quality.',
  },
  no_match: {
    badge: '🔎 No Match Found',
    toneClass: 'gt-surface-2',
    note: 'No comparable product was found in the other market.',
  },
};

const QUALITY_LABELS: Record<
  QualityDelta,
  { label: string; shortLabel: string; emoji: string; toneClass: string }
> = {
  match: {
    label: 'Same Quality',
    shortLabel: 'Same Spec',
    emoji: '✨',
    toneClass: 'gt-tone-better',
  },
  slightly_downgraded: {
    label: 'Slightly Downgraded',
    shortLabel: 'Minor Gap',
    emoji: '⚠️',
    toneClass: 'gt-tone-tradeoff',
  },
  significantly_downgraded: {
    label: 'Significantly Downgraded',
    shortLabel: 'Downgraded',
    emoji: '🔴',
    toneClass: 'gt-tone-overpriced',
  },
  unknown: {
    label: 'Quality Unknown',
    shortLabel: 'Partial',
    emoji: '🔎',
    toneClass: 'gt-surface-2',
  },
};

const STANDING_STYLES: Record<
  HealthOrQualityAssessment['standing'],
  { toneClass: string; badgeClass: string; score: number; ringColor: string }
> = {
  healthier_or_better: {
    toneClass: 'gt-tone-better',
    badgeClass: 'gt-badge-better',
    score: 95,
    ringColor: '#10b981',
  },
  equivalent: {
    toneClass: 'gt-tone-parity',
    badgeClass: 'gt-badge-parity',
    score: 85,
    ringColor: '#14b8a6',
  },
  compromised: {
    toneClass: 'gt-tone-tradeoff',
    badgeClass: 'gt-badge-tradeoff',
    score: 58,
    ringColor: '#f59e0b',
  },
  unhealthier_or_worse: {
    toneClass: 'gt-tone-overpriced',
    badgeClass: 'gt-badge-overpriced',
    score: 28,
    ringColor: '#f43f5e',
  },
  unknown: {
    toneClass: 'gt-surface-2',
    badgeClass: 'gt-surface-3 gt-text',
    score: 50,
    ringColor: '#64748b',
  },
};

const SEVERITY_EMOJI: Record<DifferenceSeverity, string> = {
  positive: '✅',
  neutral: 'ℹ️',
  warning: '⚠️',
  critical: '🚨',
};

const SEVERITY_ROW_CLASS: Record<DifferenceSeverity, string> = {
  positive: 'border-l-4 border-l-emerald-500 gt-surface',
  neutral: 'border-l-4 border-l-slate-400 gt-surface',
  warning: 'border-l-4 border-l-amber-500 gt-surface',
  critical: 'border-l-4 border-l-rose-500 gt-surface',
};

const CATEGORY_EMOJI: Record<ProductCategory, string> = {
  packaged_food: '🍿',
  apparel: '👕',
  electronics: '📱',
  skincare: '🧴',
  other: '📦',
};

function stripDuplicateBrand(brand: string, productName: string): string {
  const b = brand.trim();
  const p = productName.trim();
  if (!b || !p) return p;
  if (p.toLowerCase().startsWith(b.toLowerCase())) {
    const rest = p.slice(b.length).replace(/^[\s\-·:]+/, '').trim();
    if (rest.length > 0) return rest;
  }
  return p;
}

function formatBrandAndProduct(brand: string, productName: string): string {
  const cleanName = stripDuplicateBrand(brand, productName);
  if (!brand.trim()) return cleanName;
  if (!cleanName || cleanName.toLowerCase() === brand.trim().toLowerCase()) {
    return brand.trim();
  }
  return `${brand.trim()} ${cleanName}`;
}

function buildVariantSourceLink(
  side: 'india' | 'global',
  brand: string,
  productName: string,
  region?: string | null,
  exactUrl?: string | null
): { url: string; label: string } {
  if (exactUrl && /^https:\/\//i.test(exactUrl.trim())) {
    return { url: exactUrl.trim(), label: 'Open Product Page' };
  }

  const query = encodeURIComponent(formatBrandAndProduct(brand, productName));
  if (side === 'india') {
    return { url: `https://www.amazon.in/s?k=${query}`, label: 'Find on Amazon.in' };
  }

  const upper = (region ?? '').toUpperCase();
  const amazonHosts: Record<string, string> = {
    US: 'amazon.com',
    CA: 'amazon.ca',
    UK: 'amazon.co.uk',
    GB: 'amazon.co.uk',
    DE: 'amazon.de',
    FR: 'amazon.fr',
    JP: 'amazon.co.jp',
    AU: 'amazon.com.au',
    SG: 'amazon.sg',
  };
  if (amazonHosts[upper]) {
    return {
      url: `https://www.${amazonHosts[upper]}/s?k=${query}`,
      label: `Find ${upper === 'GB' ? 'UK' : upper} Product`,
    };
  }
  return {
    url: `https://www.google.com/search?q=${encodeURIComponent(
      `${formatBrandAndProduct(brand, productName)} ${upper || 'global'} buy price`
    )}`,
    label: `Find ${upper || 'Global'} Product`,
  };
}

function isMissingDisplayText(val?: string | null): boolean {
  if (!val) return true;
  const c = val.trim().toLowerCase();

  return (
    !c ||
    c === 'not listed' ||
    c === 'not extracted' ||
    c === 'unknown' ||
    c === 'n/a' ||
    c === '—' ||
    c === '-'
  );
}

function normalizeDiffToken(str: string): string {
  return canonicalizeIngredient(str).key;
}

/**
 * Bolds and underlines the exact differing words or comma-separated ingredients
 * between two product values so differences pop instantly in long text.
 */
function renderHighlightedDiffText(text: string, otherText: string): ReactNode {
  if (isMissingDisplayText(text) || isMissingDisplayText(otherText)) {
    return text;
  }
  if (text.trim().toLowerCase() === otherText.trim().toLowerCase()) {
    return text;
  }

  // Case 1: Comma-separated ingredient / material lists
  if (text.includes(',') || otherText.includes(',')) {
    const myItems = text.split(',').map((s) => s.trim()).filter(Boolean);
    const otherNormSet = new Set(
      otherText
        .split(',')
        .map((s) => normalizeDiffToken(s))
        .filter(Boolean)
    );
    return myItems.map((item, idx) => {
      const norm = normalizeDiffToken(item);
      const isDifferent = Boolean(norm && !otherNormSet.has(norm));
    
  return (
        <span key={`${idx}-${item}`}>
          {idx > 0 ? ', ' : ''}
          {isDifferent ? (
            <strong className="font-black underline decoration-2 underline-offset-2">
              {item}
            </strong>
          ) : (
            item
          )}
        </span>
      );
    });
  }

  // Case 2: Short spec / sentence comparison (word-level diff highlight)
  const otherWords = new Set(
    otherText
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
      .filter(Boolean)
  );
  const words = text.split(/(\s+)/);
  return words.map((part, idx) => {
    if (/^\s+$/.test(part)) return part;
    const clean = part.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
    const isDifferent = Boolean(clean && !otherWords.has(clean));
    return isDifferent ? (
      <strong
        key={`${idx}-${part}`}
        className="font-black underline decoration-2 underline-offset-2"
      >
        {part}
      </strong>
    ) : (
      part
    );
  });
}

function metricEmoji(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes('sugar')) return '🍬';
  if (lower.includes('protein')) return '💪';
  if (lower.includes('oil') || lower.includes('fat')) return '🛢️';
  if (lower.includes('sodium') || lower.includes('salt')) return '🧂';
  if (lower.includes('nutri')) return '⭐';
  if (lower.includes('nova')) return '🔬';
  if (lower.includes('body') || lower.includes('material')) return '🧱';
  if (
    lower.includes('blend') ||
    lower.includes('gsm') ||
    lower.includes('cotton') ||
    lower.includes('yarn')
  ) {
    return '🧵';
  }
  if (lower.includes('processor') || lower.includes('chip') || lower.includes('5g')) {
    return '⚡';
  }
  if (lower.includes('fragrance') || lower.includes('active') || lower.includes('ceramide')) {
    return '🧴';
  }
  return '📊';
}

function currencySymbol(code: string | null): string {
  if (code === 'USD') return '$';
  if (code === 'CAD') return 'C$';
  if (code === 'EUR') return '€';
  if (code === 'GBP') return '£';
  if (code === 'JPY') return '¥';
  if (code === 'AUD') return 'A$';
  if (code === 'SGD') return 'S$';
  if (code === 'KRW') return '₩';
  if (code === 'CHF') return 'CHF ';
  return code ? `${code} ` : '';
}

function regionFlag(region?: string | null): string {
  const upper = (region ?? '').toUpperCase();
  if (upper === 'US') return '🇺🇸';
  if (upper === 'CA') return '🇨🇦';
  if (upper === 'UK' || upper === 'GB') return '🇬🇧';
  if (upper === 'DE') return '🇩🇪';
  if (upper === 'FR') return '🇫🇷';
  if (upper === 'EU') return '🇪🇺';
  if (upper === 'JP') return '🇯🇵';
  if (upper === 'AU') return '🇦🇺';
  if (upper === 'KR') return '🇰🇷';
  if (upper === 'SG') return '🇸🇬';
  if (upper === 'CH') return '🇨🇭';
  return '🌐';
}

function ProductThumb({
  src,
  alt,
  category,
}: {
  src?: string | null;
  alt: string;
  category: ProductCategory;
}) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
  
  return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={src}
        alt={alt}
        onError={() => setFailed(true)}
        className="gt-surface-2 gt-border h-14 w-14 shrink-0 rounded-xl border object-cover"
      />
    );
  }


  return (
    <div
      className="gt-surface-2 gt-border flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border text-2xl"
      aria-hidden="true"
    >
      {CATEGORY_EMOJI[category] ?? '📦'}
    </div>
  );
}

function QualityRing({
  score,
  color,
  standing,
}: {
  score: number;
  color: string;
  standing: HealthOrQualityAssessment['standing'];
}) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const label = standing === 'unknown' ? '?' : `${score}`;


  return (
    <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
      <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke="var(--gt-surface-3)"
          strokeWidth="5"
        />
        <circle
          cx="28"
          cy="28"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <span className="gt-text absolute text-xs font-black">{label}</span>
    </div>
  );
}

function CollapsibleSection({
  id,
  stepLabel,
  title,
  badge,
  isOpen,
  onToggle,
  containerClass,
  children,
}: {
  id?: string;
  stepLabel?: string;
  title: ReactNode;
  badge?: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  containerClass: string;
  children: ReactNode;
}) {

  return (
    <section
      id={id}
      className={`scroll-mt-24 overflow-hidden rounded-2xl border ${containerClass}`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="flex min-h-[3rem] w-full items-center justify-between gap-2 px-4 py-3 text-left transition hover:opacity-90"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {stepLabel && (
            <span className="gt-btn-active rounded-md px-2 py-0.5 text-xs font-black uppercase tracking-wider">
              {stepLabel}
            </span>
          )}
          {title}
          {badge}
        </div>
        <span className="gt-surface-2 gt-border gt-text shrink-0 rounded-full border p-1">
          {isOpen ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </span>
      </button>
      {isOpen && <div className="px-4 pb-4 pt-1">{children}</div>}
    </section>
  );
}

function buildShareSummary(result: ComparisonResult): string {
  const rating = RATING5_CONFIG[deriveRating5(result)].label;
  const twinRegion = result.globalTwin?.region ?? 'Global';
  const topAlt = result.indiaAlternatives[0];

  const priceLine =
    result.pricing.indiaMrpInr !== null &&
    result.pricing.globalTaxAdjustedInr !== null
      ? `Price: ₹${result.pricing.indiaMrpInr} (IN MRP) vs ~₹${result.pricing.globalTaxAdjustedInr} (${twinRegion} tax-adj)`
      : null;

  return [
    `Global Twin Check: ${formatBrandAndProduct(
      result.extracted.brand,
      result.extracted.productName
    )}`,
    `Rating: ${rating}`,
    `${result.healthOrQuality.dimensionLabel}: ${result.healthOrQuality.badgeLabel}`,
    priceLine,
    topAlt
      ? `Better India Pick: ${formatBrandAndProduct(
          topAlt.brand,
          topAlt.productName
        )} (~₹${topAlt.approxPriceInr.toLocaleString('en-IN')}) — ${topAlt.qualityAdvantage}`
      : null,
    'Note: AI-generated analysis; please verify live prices and labels.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function ComparisonResultCard({
  result,
  uploadedPreviewUrl,
  onScanAnother,
  onSwitchToPhoto,
}: ComparisonResultCardProps) {
  const [copied, setCopied] = useState(false);
  const [screenshotMode, setScreenshotMode] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>('all');
  const [breakdownFilter, setBreakdownFilter] = useState<BreakdownFilter>('all');
  const [wageUnit, setWageUnit] = useState<'day' | 'hour'>('day');
  const [showCustomWage, setShowCustomWage] = useState(false);
  const [customWageInput, setCustomWageInput] = useState('');
  const [collapsedMap, setCollapsedMap] = useState<Partial<Record<CollapsibleKey, boolean>>>({});

  const isSectionOpen = (key: CollapsibleKey) =>
    screenshotMode ? true : !collapsedMap[key];

  const toggleSection = (key: CollapsibleKey) => {
    setCollapsedMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allKeys: CollapsibleKey[] = ['pricing', 'quality', 'actions', 'alternatives'];
  const anyCollapsed = allKeys.some((k) => Boolean(collapsedMap[k]));

  const toggleExpandCollapseAll = () => {
    if (anyCollapsed) {
      setCollapsedMap({});
    } else {
      setCollapsedMap({
        pricing: true,
        quality: true,
        actions: true,
        alternatives: true,
      });
    }
  };

  const activeRating5 = deriveRating5(result);
  const ratingStyle = RATING5_CONFIG[activeRating5];
  const qualityInfo = QUALITY_LABELS[result.qualityDelta];
  const hqStyle = STANDING_STYLES[result.healthOrQuality.standing];
  const twin = result.globalTwin;

  const resolvedMatchTier: MatchTier =
    result.matchTier ??
    (result.matchType === 'exact_sku' || result.matchType === 'closest_equivalent'
      ? 'same_product'
      : result.matchType === 'similar_substitute'
        ? result.extracted.brand.trim().toLowerCase() ===
          (twin?.brand ?? '').trim().toLowerCase()
          ? 'same_brand_similar'
          : 'other_brand_same_quality'
        : 'no_match');
  const matchMeta = SIMPLE_MATCH_META[resolvedMatchTier];

  const indiaSourceLink = buildVariantSourceLink(
    'india',
    result.extracted.brand,
    result.extracted.productName,
    'IN',
    result.extracted.sourceUrl
  );
  const globalSourceLink = twin
    ? buildVariantSourceLink(
        'global',
        twin.brand,
        twin.productName,
        twin.region,
        twin.sourceUrl
      )
    : null;

  const compromiseRows = result.differences.filter((d) => {
    if (/price/i.test(d.attribute)) return false;
    if (/country of origin/i.test(d.attribute)) {
      const inMissing = !d.indiaValue || /^not found$/i.test(d.indiaValue.trim());
      const glMissing = !d.globalValue || /^not found$/i.test(d.globalValue.trim());
    
  return (
        result.extracted.category === 'apparel' &&
        !inMissing &&
        !glMissing &&
        d.indiaValue.trim().toLowerCase() !== d.globalValue.trim().toLowerCase()
      );
    }
    if (
      d.indiaValue.trim().toLowerCase() ===
      d.globalValue.trim().toLowerCase()
    ) {
      return false;
    }
  
  return (
      d.winner === 'india' ||
      d.winner === 'global' ||
      d.severity === 'critical' ||
      d.severity === 'warning'
    );
  });
  const matchRows = result.differences.filter(
    (d) => d.severity === 'positive' || d.severity === 'neutral'
  );
  const filteredDifferences =
    breakdownFilter === 'compromises'
      ? compromiseRows
      : breakdownFilter === 'matches'
        ? matchRows
        : result.differences;

  const indiaThumb =
    result.scannedSide === 'india'
      ? result.extracted.imageUrl || uploadedPreviewUrl
      : result.extracted.imageUrl;
  const globalThumb =
    result.scannedSide === 'global'
      ? twin?.imageUrl || uploadedPreviewUrl
      : twin?.imageUrl;

  const priceMax = Math.max(
    result.pricing.indiaMrpInr ?? 0,
    result.pricing.globalTaxAdjustedInr ?? 0,
    1
  );
  const indiaPriceBarPct =
    result.pricing.indiaMrpInr !== null
      ? Math.max(8, Math.round((result.pricing.indiaMrpInr / priceMax) * 100))
      : 0;
  const globalPriceBarPct =
    result.pricing.globalTaxAdjustedInr !== null
      ? Math.max(8, Math.round((result.pricing.globalTaxAdjustedInr / priceMax) * 100))
      : 0;

  // Client-side custom wage calculation for India
  const parsedCustomWage = Number(customWageInput.replace(/[₹,\s]/g, ''));
  const hasValidCustomWage =
    Number.isFinite(parsedCustomWage) && parsedCustomWage > 0;

  const baseIndiaWage = result.wageAffordability?.india ?? null;
  const effectiveIndiaWage = (() => {
    if (!baseIndiaWage) return null;
    if (!hasValidCustomWage) return { ...baseIndiaWage, isCustom: false };

    const workdayHours = baseIndiaWage.workdayHours || 8;
    const hourlyMinWage =
      wageUnit === 'day'
        ? Number((parsedCustomWage / workdayHours).toFixed(2))
        : Number(parsedCustomWage.toFixed(2));
    const dailyMinWage =
      wageUnit === 'day'
        ? Math.round(parsedCustomWage)
        : Math.round(parsedCustomWage * workdayHours);

    return {
      ...baseIndiaWage,
      hourlyMinWage,
      dailyMinWage,
      hoursRequired:
        hourlyMinWage > 0
          ? Number((baseIndiaWage.productPriceNative / hourlyMinWage).toFixed(1))
          : baseIndiaWage.hoursRequired,
      daysRequired:
        dailyMinWage > 0
          ? Number((baseIndiaWage.productPriceNative / dailyMinWage).toFixed(1))
          : baseIndiaWage.daysRequired,
      percentOfHourlyWage:
        hourlyMinWage > 0
          ? Math.round((baseIndiaWage.productPriceNative / hourlyMinWage) * 100)
          : baseIndiaWage.percentOfHourlyWage,
      percentOfDailyWage:
        dailyMinWage > 0
          ? Math.round((baseIndiaWage.productPriceNative / dailyMinWage) * 100)
          : baseIndiaWage.percentOfDailyWage,
      isCustom: true,
    };
  })();

  const effectiveEffortRatio = (() => {
    if (!result.wageAffordability) return null;
    const globalSide = result.wageAffordability.global;
    if (
      effectiveIndiaWage &&
      effectiveIndiaWage.isCustom &&
      globalSide &&
      globalSide.hoursRequired > 0
    ) {
      return Number(
        (effectiveIndiaWage.hoursRequired / globalSide.hoursRequired).toFixed(1)
      );
    }
    return result.wageAffordability.effortRatio;
  })();

  const handleShare = async () => {
    const text = buildShareSummary(result);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Global Twin: ${formatBrandAndProduct(
            result.extracted.brand,
            result.extracted.productName
          )}`,
          text,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    }
  };

  const jumpToSection = (sectionId: string, expandKey?: CollapsibleKey) => {
    if (sectionFilter !== 'all') setSectionFilter('all');
    if (expandKey) {
      setCollapsedMap((prev) => ({ ...prev, [expandKey]: false }));
    }
    requestAnimationFrame(() => {
      document
        .getElementById(sectionId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // --- STEP 1: Products Compared ---
  const stepProductsBlock = (
    <section
      id="sec-overview"
      className="gt-surface-2 scroll-mt-24 space-y-3 rounded-2xl border p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="gt-text flex flex-wrap items-center gap-2 text-sm font-bold">
          <span className="gt-btn-active rounded-md px-2 py-0.5 text-xs font-black uppercase">
            1
          </span>
          {result.scannedSide === 'india' ? (
            <span>
              🇮🇳 Scanned India Product &rarr; Compared with {regionFlag(twin?.region)}{' '}
              {twin?.region ?? 'Global'}
            </span>
          ) : (
            <span>
              {regionFlag(twin?.region)} Scanned {twin?.region ?? 'Foreign'} Product
              &rarr; Compared with 🇮🇳 India
            </span>
          )}
        </div>
        <span
          className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${matchMeta.toneClass}`}
        >
          {matchMeta.badge}
        </span>
      </div>

      {resolvedMatchTier !== 'same_product' && (
        <p className="gt-text-2 text-sm leading-relaxed">
          {result.similarityDisclaimer || matchMeta.note}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* India Variant Card */}
        <div className="gt-surface flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-2xs">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <p className="gt-text-muted text-xs font-bold uppercase tracking-wider">
                🇮🇳 India Product
              </p>
              <div className="flex items-center gap-1.5">
                {result.scannedSide === 'india' && (
                  <span className="gt-badge-parity rounded-md px-2 py-0.5 text-xs font-bold">
                    Scanned
                  </span>
                )}
                <span className="gt-surface-2 gt-border gt-text-2 rounded-md border px-2 py-0.5 text-xs font-semibold">
                  {getCategoryMeta(result.extracted.category).shortLabel}
                </span>
              </div>
            </div>
            <div className="mt-3 flex items-start gap-3">
              <ProductThumb
                src={indiaThumb}
                alt={result.extracted.productName}
                category={result.extracted.category}
              />
              <div className="min-w-0">
                {result.scannedSide === 'global' && result.matchType === 'no_match' ? (
                  <>
                    <p className="gt-text text-base font-bold leading-tight">
                      Not Sold in India
                    </p>
                    <p className="gt-text-muted mt-0.5 text-sm">
                      No official Indian counterpart found
                    </p>
                  </>
                ) : (
                  <>
                    <p className="gt-text text-base font-extrabold leading-tight">
                      {result.extracted.brand}
                    </p>
                    <p className="gt-text-2 mt-0.5 text-sm leading-snug">
                      {stripDuplicateBrand(
                        result.extracted.brand,
                        result.extracted.productName
                      )}
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          {!screenshotMode &&
            !(result.scannedSide === 'global' && result.matchType === 'no_match') && (
              <div className="gt-border flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                <span className="gt-text-muted truncate text-xs">
                  {result.extracted.sourceStore || 'Indian Market'}
                </span>
                <a
                  href={indiaSourceLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gt-btn-outline inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition"
                >
                  {indiaSourceLink.label}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
        </div>

        {/* Global Variant Card */}
        <div className="gt-surface flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-2xs">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--gt-parity-text)]">
                {regionFlag(twin?.region)} {twin?.region ?? 'Global'} Product
              </p>
              {result.scannedSide === 'global' && (
                <span className="gt-badge-parity rounded-md px-2 py-0.5 text-xs font-bold">
                  Scanned
                </span>
              )}
            </div>
            <div className="mt-3 flex items-start gap-3">
              <ProductThumb
                src={globalThumb}
                alt={twin?.productName ?? 'Global product'}
                category={result.extracted.category}
              />
              <div className="min-w-0">
                <p className="gt-text text-base font-extrabold leading-tight">
                  {twin ? twin.brand : 'Not Found'}
                </p>
                <p className="gt-text-2 mt-0.5 text-sm leading-snug">
                  {twin
                    ? stripDuplicateBrand(twin.brand, twin.productName)
                    : 'No verified listing found'}
                </p>
              </div>
            </div>
          </div>

          {!screenshotMode && twin && globalSourceLink && (
            <div className="gt-border flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
              <span className="gt-text-muted truncate text-xs">
                {twin.source || `${twin.region} Market`}
              </span>
              <a
                href={globalSourceLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="gt-btn-outline inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition"
              >
                {globalSourceLink.label}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>
      </div>
    </section>
  );

  // --- STEP 2: 5-Level Comparison Spectrum & Quick-Glance Summary ---
  const stepVerdictBlock = (
    <section
      id="sec-verdict"
      className={`scroll-mt-24 rounded-2xl border p-4 sm:p-5 ${ratingStyle.toneClass}`}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="gt-btn-active rounded-md px-2 py-0.5 text-xs font-black uppercase">
            2
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold tracking-wide shadow-xs sm:text-sm ${ratingStyle.badgeClass}`}
          >
            <span aria-hidden="true">{ratingStyle.emoji}</span>
            {ratingStyle.label}
          </span>
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold ${qualityInfo.toneClass}`}
          >
            {qualityInfo.emoji} {qualityInfo.label}
          </span>
        </div>

        {/* 5-Way Comparison Spectrum */}
        <div className="gt-surface rounded-2xl border p-2.5">
          <p className="gt-text-muted mb-2 text-center text-xs font-extrabold uppercase tracking-wider">
            5-Level Comparison Spectrum
          </p>
          <div
            className="grid grid-cols-2 gap-1.5 sm:grid-cols-5"
            role="img"
            aria-label={`Overall comparison rating is ${ratingStyle.label}`}
          >
            {RATING5_ORDER.map((level) => {
              const cfg = RATING5_CONFIG[level];
              const isActive = activeRating5 === level;
            
  return (
                <div
                  key={level}
                  className={`flex min-h-[2.6rem] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center text-xs font-bold leading-tight transition ${
                    isActive
                      ? `${cfg.badgeClass} border-transparent shadow-sm ring-2 ring-[var(--gt-text)]/20`
                      : 'gt-surface-2 gt-border gt-text-muted opacity-75'
                  }`}
                >
                  <span aria-hidden="true" className="text-sm leading-none">
                    {cfg.emoji}
                  </span>
                  <span className="mt-1">{cfg.shortLabel}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <h2 className="gt-text text-xl font-black leading-snug sm:text-2xl">
              {result.verdictHeadline}
            </h2>
            <p className="gt-text-2 mt-1.5 text-sm leading-relaxed">
              {result.verdictSummary}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 lg:col-span-5">
            <div className="gt-surface gt-border rounded-2xl border px-3 py-3 text-center">
              <p className="gt-text-muted text-xs font-bold uppercase">Rating</p>
              <p className="gt-text mt-1 text-sm font-black">
                {ratingStyle.emoji} {ratingStyle.shortLabel}
              </p>
            </div>
            <div className="gt-surface gt-border rounded-2xl border px-3 py-3 text-center">
              <p className="gt-text-muted text-xs font-bold uppercase">Quality</p>
              <p className="gt-text mt-1 text-sm font-black">
                {qualityInfo.emoji} {qualityInfo.shortLabel}
              </p>
            </div>
            <div className="gt-surface gt-border rounded-2xl border px-3 py-3 text-center">
              <p className="gt-text-muted text-xs font-bold uppercase">Price &Delta;</p>
              <p className="gt-text mt-1 text-sm font-black">
                {result.pricing.deltaPercent === null
                  ? '—'
                  : result.pricing.deltaPercent <= -5
                    ? `💰 ${result.pricing.deltaPercent}%`
                    : result.pricing.deltaPercent > 5
                      ? `📈 +${result.pricing.deltaPercent}%`
                      : `⚖️ ${result.pricing.deltaPercent >= 0 ? '+' : ''}${result.pricing.deltaPercent}%`}
              </p>
            </div>
            <div className="gt-surface gt-border rounded-2xl border px-3 py-3 text-center">
              <p className="gt-text-muted text-xs font-bold uppercase">Wage Effort</p>
              <p className="gt-text mt-1 text-sm font-black">
                {effectiveEffortRatio != null
                  ? `⏱️ ${effectiveEffortRatio}× IN${effectiveIndiaWage?.isCustom ? '*' : ''}`
                  : '—'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  // --- STEP 3: Price & Wage Affordability ---
  const stepPricingBlock = (
    <CollapsibleSection
      id="sec-pricing"
      stepLabel="3"
      isOpen={isSectionOpen('pricing')}
      onToggle={() => toggleSection('pricing')}
      containerClass="gt-surface"
      title={
        <h3 className="gt-text text-sm font-extrabold uppercase tracking-wide">
          💰 Price &amp; Wage Affordability
        </h3>
      }
      badge={
        <span className="gt-text-muted text-xs font-medium">
          {result.pricing.fxSource === 'frankfurter'
            ? 'Frankfurter FX'
            : result.pricing.fxSource === 'open_er'
              ? 'Open ER FX'
              : 'FX Not Found'}
          {result.pricing.fxRateToInr && result.pricing.globalCurrency
            ? ` · 1 ${result.pricing.globalCurrency} = ₹${result.pricing.fxRateToInr}`
            : ''}
        </span>
      }
    >
      <div
        className={`grid grid-cols-1 gap-4 ${
          result.wageAffordability && !screenshotMode ? 'lg:grid-cols-2' : ''
        }`}
      >
        {/* Price & Tax Normalization */}
        <div className="gt-surface-2 space-y-3 rounded-2xl border p-4">
          <h4 className="gt-text-2 text-xs font-bold uppercase tracking-wide">
            Price &amp; Tax Normalization
          </h4>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="gt-surface gt-border rounded-xl border px-2 py-3">
              <p className="gt-text-muted text-xs font-medium">
                {result.extracted.mrpSource === 'ai_estimated' ? 'Est. IN MRP' : 'India MRP'}
              </p>
              <p className="gt-text mt-1 text-base font-extrabold">
                {result.pricing.indiaMrpInr !== null
                  ? `₹${result.pricing.indiaMrpInr.toLocaleString('en-IN')}`
                  : 'Not Found'}
              </p>
              <p className="gt-text-muted mt-0.5 text-xs">
                Incl. ~{Math.round(result.pricing.estimatedGstRate * 100)}% GST
              </p>
            </div>
            <div className="gt-surface gt-border rounded-xl border px-2 py-3">
              <p className="gt-text-muted text-xs font-medium">
                {twin?.region ?? 'Global'} Sticker
              </p>
              <p className="gt-text mt-1 text-base font-extrabold">
                {result.pricing.globalRawPrice !== null
                  ? `${currencySymbol(result.pricing.globalCurrency)}${result.pricing.globalRawPrice.toFixed(2)}`
                  : 'Not Found'}
              </p>
              <p className="gt-text-muted mt-0.5 text-xs">
                {result.pricing.globalRawInr !== null
                  ? `~₹${result.pricing.globalRawInr.toLocaleString('en-IN')} raw`
                  : 'Not Found'}
              </p>
            </div>
            <div className="gt-tone-parity rounded-xl border px-2 py-3">
              <p className="text-xs font-bold">Tax-Adj INR</p>
              <p className="mt-1 text-base font-extrabold">
                {result.pricing.globalTaxAdjustedInr !== null
                  ? `₹${result.pricing.globalTaxAdjustedInr.toLocaleString('en-IN')}`
                  : 'Not Found'}
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                {result.pricing.estimatedForeignTaxRate > 0
                  ? `+${Math.round(result.pricing.estimatedForeignTaxRate * 1000) / 10}% tax`
                  : 'VAT incl.'}
              </p>
            </div>
          </div>

          {result.pricing.indiaMrpInr !== null &&
            result.pricing.globalTaxAdjustedInr !== null && (
              <div className="gt-surface gt-border space-y-2.5 rounded-xl border p-3">
                <div className="space-y-1">
                  <div className="gt-text-2 flex items-center justify-between text-xs font-semibold">
                    <span>🇮🇳 India MRP</span>
                    <span>₹{result.pricing.indiaMrpInr.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="gt-surface-3 h-3 w-full overflow-hidden rounded-full">
                    <div
                      className={`animate-gt-bar h-full rounded-full ${
                        (result.pricing.deltaPercent ?? 0) > 10
                          ? 'bg-rose-500'
                          : (result.pricing.deltaPercent ?? 0) < -5
                            ? 'bg-emerald-500'
                            : 'bg-slate-500'
                      }`}
                      style={{ width: `${indiaPriceBarPct}%` }}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--gt-parity-text)]">
                    <span>
                      {regionFlag(twin?.region)} {twin?.region ?? 'Global'} (tax-adj)
                    </span>
                    <span>
                      ₹{result.pricing.globalTaxAdjustedInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="gt-surface-3 h-3 w-full overflow-hidden rounded-full">
                    <div
                      className="animate-gt-bar h-full rounded-full bg-teal-500"
                      style={{ width: `${globalPriceBarPct}%` }}
                    />
                  </div>
                </div>
                {result.pricing.deltaPercent !== null && (
                  <div className="pt-0.5 text-right">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                        result.pricing.deltaPercent <= -5
                          ? 'gt-tone-better'
                          : result.pricing.deltaPercent > 10
                            ? 'gt-tone-overpriced'
                            : 'gt-tone-tradeoff'
                      }`}
                    >
                      {result.pricing.deltaPercent <= -5
                        ? `🟢 ${Math.abs(result.pricing.deltaPercent)}% cheaper in India`
                        : result.pricing.deltaPercent > 10
                          ? `🔴 ${result.pricing.deltaPercent}% pricier in India`
                          : `🟡 Near parity (${result.pricing.deltaPercent >= 0 ? '+' : ''}${result.pricing.deltaPercent}%)`}
                    </span>
                  </div>
                )}
              </div>
            )}

          <p className="gt-text-muted text-xs">
            Indian MRP is GST-inclusive. {result.pricing.foreignTaxLabel}.
          </p>
        </div>

        {/* Wage Affordability */}
        {result.wageAffordability && (
          <div className="gt-tone-indigo space-y-3 rounded-2xl border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Wallet className="h-4 w-4" />
                <h4 className="text-xs font-bold uppercase tracking-wide">
                  % of Minimum Wage
                </h4>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  className="gt-surface gt-border inline-flex rounded-lg border p-0.5 text-xs font-bold"
                  role="group"
                  aria-label="Wage comparison unit"
                >
                  <button
                    type="button"
                    onClick={() => setWageUnit('day')}
                    className={`min-h-[2rem] rounded-md px-2.5 py-0.5 transition ${
                      wageUnit === 'day' ? 'gt-btn-accent' : 'gt-text-2'
                    }`}
                  >
                    Day (8h)
                  </button>
                  <button
                    type="button"
                    onClick={() => setWageUnit('hour')}
                    className={`min-h-[2rem] rounded-md px-2.5 py-0.5 transition ${
                      wageUnit === 'hour' ? 'gt-btn-accent' : 'gt-text-2'
                    }`}
                  >
                    Hour (1h)
                  </button>
                </div>
                {effectiveIndiaWage && !screenshotMode && (
                  <button
                    type="button"
                    onClick={() => setShowCustomWage((prev) => !prev)}
                    className={`inline-flex min-h-[2.2rem] items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-bold transition ${
                      showCustomWage || effectiveIndiaWage.isCustom
                        ? 'gt-btn-accent'
                        : 'gt-btn-outline'
                    }`}
                  >
                    <Pencil className="h-3 w-3" />
                    My Wage
                  </button>
                )}
              </div>
            </div>

            {showCustomWage && effectiveIndiaWage && !screenshotMode && (
              <div className="gt-surface gt-border flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs">
                <label htmlFor="gt-custom-wage" className="gt-text font-semibold">
                  Your wage (₹/{wageUnit === 'day' ? '8h' : 'hr'}):
                </label>
                <input
                  id="gt-custom-wage"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  step="any"
                  value={customWageInput}
                  onChange={(e) => setCustomWageInput(e.target.value)}
                  placeholder={
                    wageUnit === 'day'
                      ? String(baseIndiaWage?.dailyMinWage ?? 800)
                      : String(baseIndiaWage?.hourlyMinWage ?? 100)
                  }
                  className="gt-input min-h-[2.25rem] w-28 rounded-lg px-2.5 py-1 text-sm font-bold"
                />
                {customWageInput && (
                  <button
                    type="button"
                    onClick={() => setCustomWageInput('')}
                    className="gt-btn-outline inline-flex min-h-[2.25rem] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {effectiveIndiaWage &&
                (() => {
                  const side = effectiveIndiaWage;
                  const primaryPct =
                    wageUnit === 'day'
                      ? side.percentOfDailyWage
                      : side.percentOfHourlyWage;
                
  return (
                    <div className="gt-surface gt-border rounded-xl border p-3.5">
                      <div className="gt-text-muted flex items-center justify-between text-xs font-bold uppercase">
                        <span>🇮🇳 India{side.isCustom ? '*' : ''}</span>
                        <span>₹{side.productPriceNative.toLocaleString('en-IN')}</span>
                      </div>
                      <p className="gt-text mt-1.5 text-2xl font-extrabold leading-none">
                        {primaryPct}%
                        <span className="gt-text-muted ml-1 text-xs font-semibold">
                          / {wageUnit === 'day' ? '8h day' : '1h'}
                        </span>
                      </p>
                      <p className="gt-text-2 mt-1 text-xs">
                        {side.daysRequired >= 2
                          ? `${side.daysRequired} work days`
                          : `${side.hoursRequired} work hrs`}
                      </p>
                      <div className="gt-surface-3 mt-2.5 h-2.5 w-full overflow-hidden rounded-full">
                        <div
                          className={`animate-gt-bar h-full rounded-full ${
                            primaryPct >= 100
                              ? 'bg-rose-500'
                              : primaryPct >= 50
                                ? 'bg-amber-500'
                                : 'bg-teal-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(4, primaryPct))}%` }}
                        />
                      </div>
                      <p className="gt-text-muted mt-1.5 text-xs">
                        Base:{' '}
                        {wageUnit === 'day'
                          ? `₹${side.dailyMinWage.toLocaleString('en-IN')}/day`
                          : `₹${side.hourlyMinWage.toLocaleString('en-IN')}/hr`}
                      </p>
                    </div>
                  );
                })()}

              {result.wageAffordability.global &&
                (() => {
                  const side = result.wageAffordability.global;
                  const primaryPct =
                    wageUnit === 'day'
                      ? side.percentOfDailyWage
                      : side.percentOfHourlyWage;
                  const sym = currencySymbol(side.currency);
                  const fmtWage = (val: number) =>
                    side.currency === 'JPY' || side.currency === 'KRW'
                      ? Math.round(val).toLocaleString('en-IN')
                      : val.toFixed(2);
                
  return (
                    <div className="gt-surface gt-border rounded-xl border p-3.5">
                      <div className="flex items-center justify-between text-xs font-bold uppercase text-[var(--gt-parity-text)]">
                        <span>
                          {regionFlag(side.region)} {side.regionLabel}
                        </span>
                        <span>
                          {sym}
                          {fmtWage(side.productPriceNative)}
                        </span>
                      </div>
                      <p className="gt-text mt-1.5 text-2xl font-extrabold leading-none">
                        {primaryPct}%
                        <span className="gt-text-muted ml-1 text-xs font-semibold">
                          / {wageUnit === 'day' ? '8h day' : '1h'}
                        </span>
                      </p>
                      <p className="gt-text-2 mt-1 text-xs">
                        {side.daysRequired >= 2
                          ? `${side.daysRequired} work days`
                          : `${side.hoursRequired} work hrs`}
                      </p>
                      <div className="gt-surface-3 mt-2.5 h-2.5 w-full overflow-hidden rounded-full">
                        <div
                          className={`animate-gt-bar h-full rounded-full ${
                            primaryPct >= 100
                              ? 'bg-rose-500'
                              : primaryPct >= 50
                                ? 'bg-amber-500'
                                : 'bg-teal-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(4, primaryPct))}%` }}
                        />
                      </div>
                      <p className="gt-text-muted mt-1.5 text-xs">
                        Base:{' '}
                        {wageUnit === 'day'
                          ? `${sym}${fmtWage(side.dailyMinWage)}/day`
                          : `${sym}${fmtWage(side.hourlyMinWage)}/hr`}
                      </p>
                    </div>
                  );
                })()}
            </div>

            <p className="gt-surface gt-border gt-text-2 rounded-xl border px-3 py-2 text-xs leading-relaxed">
              <strong className="gt-text font-bold">
                {result.wageAffordability.headline}:
              </strong>{' '}
              {result.wageAffordability.contextInsight}
            </p>
          </div>
        )}
      </div>
    </CollapsibleSection>
  );

  // --- STEP 4: Quality, Full Ingredients & Side-by-Side Breakdown ---
  const ingComp = result.ingredientComparison;
  const stepQualityBlock = (
    <CollapsibleSection
      id="sec-quality"
      stepLabel="4"
      isOpen={isSectionOpen('quality')}
      onToggle={() => toggleSection('quality')}
      containerClass="gt-surface"
      title={
        <h3 className="gt-text text-sm font-extrabold uppercase tracking-wide">
          🔍 Quality, Ingredients &amp; Specs Comparison
        </h3>
      }
      badge={
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${hqStyle.badgeClass}`}>
          {result.healthOrQuality.badgeLabel}
        </span>
      }
    >
      <div className="space-y-4">
        <div
          className={`grid grid-cols-1 gap-4 ${
            compromiseRows.length > 0 && !screenshotMode ? 'lg:grid-cols-2' : ''
          }`}
        >
          <div className={`rounded-2xl border p-4 ${hqStyle.toneClass}`}>
            <div className="flex items-center gap-3">
              <QualityRing
                score={hqStyle.score}
                color={hqStyle.ringColor}
                standing={result.healthOrQuality.standing}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
                  <Activity className="h-4 w-4" />
                  {result.healthOrQuality.dimensionLabel}
                </div>
                <p className="gt-text-2 mt-1 text-sm leading-relaxed">
                  {result.healthOrQuality.summary}
                </p>
              </div>
            </div>

            {result.healthOrQuality.keyMetrics.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {result.healthOrQuality.keyMetrics.map((m) => (
                  <div
                    key={m.label}
                    className={`gt-surface gt-border rounded-xl border border-l-4 px-3 py-2 text-xs ${
                      m.verdict === 'better'
                        ? 'border-l-emerald-500'
                        : m.verdict === 'worse'
                          ? 'border-l-teal-500'
                          : 'border-l-slate-400'
                    }`}
                  >
                    <p className="gt-text-muted text-xs font-bold uppercase">
                      {metricEmoji(m.label)} {m.label}
                    </p>
                    <p
                      className={`mt-1 font-bold ${
                        m.verdict === 'better'
                          ? 'text-[var(--gt-better-text)]'
                          : 'gt-text'
                      }`}
                    >
                      {m.verdict === 'better' ? '🏆 ' : ''}IN: {m.indiaValue}
                    </p>
                    <p
                      className={`text-xs ${
                        m.verdict === 'worse'
                          ? 'font-bold text-[var(--gt-better-text)]'
                          : 'gt-text-2'
                      }`}
                    >
                      {m.verdict === 'worse' ? '🏆 ' : ''}
                      {twin?.region ?? 'Global'}: {m.globalValue}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {compromiseRows.length > 0 ? (
            <div className="gt-surface-2 gt-border space-y-2.5 rounded-2xl border p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="gt-text text-xs font-extrabold uppercase tracking-wide">
                  ✨ Key Differences &amp; Which Is Better
                </h4>
                <span className="gt-badge-parity rounded-full px-2.5 py-0.5 text-xs font-bold">
                  {compromiseRows.length}
                </span>
              </div>
              <div className="space-y-2">
                {compromiseRows.map((diff) => {
                  const winner = diff.winner ?? 'tie';
                
  return (
                    <div
                      key={`diff-win-${diff.attribute}`}
                      className={`gt-surface gt-border rounded-xl border border-l-4 p-3 ${
                        winner === 'tie' ? 'border-l-slate-400' : 'border-l-emerald-500'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="gt-text text-sm font-bold">
                          {metricEmoji(diff.attribute)} {diff.attribute}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            winner === 'india' || winner === 'global'
                              ? 'gt-badge-better'
                              : 'gt-surface-2 gt-border gt-text-2 border'
                          }`}
                        >
                          {winner === 'india'
                            ? '🏆 Better: 🇮🇳 India'
                            : winner === 'global'
                              ? `🏆 Better: ${regionFlag(twin?.region)} ${twin?.region ?? 'Global'}`
                              : 'ℹ️ Regional Info'}
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                        <div
                          className={`rounded-lg border px-2.5 py-1.5 font-medium ${
                            winner === 'india'
                              ? 'gt-tone-better'
                              : 'gt-surface-2 gt-border gt-text-2'
                          }`}
                        >
                          {winner === 'india' ? '🏆 ' : ''}🇮🇳{' '}
                          {renderHighlightedDiffText(diff.indiaValue, diff.globalValue)}
                        </div>
                        <div
                          className={`rounded-lg border px-2.5 py-1.5 font-medium ${
                            winner === 'global'
                              ? 'gt-tone-better'
                              : 'gt-surface-2 gt-border gt-text-2'
                          }`}
                        >
                          {winner === 'global' ? '🏆 ' : ''}
                          {regionFlag(twin?.region)}{' '}
                          {renderHighlightedDiffText(diff.globalValue, diff.indiaValue)}
                        </div>
                      </div>
                      <p className="gt-text-2 mt-1.5 text-xs leading-relaxed">
                        <strong className="gt-text font-bold">Reason:</strong>{' '}
                        {diff.impactSummary}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            twin &&
            result.qualityDelta === 'match' && (
              <div className="gt-tone-better flex items-start gap-2.5 rounded-2xl border p-4 text-sm">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                <p>
                  <strong>Well Matched</strong> — Core ingredients, fabric blend, and
                  build materials align across both markets.
                </p>
              </div>
            )
          )}
        </div>

        {/* Full Ingredients / Materials Side-by-Side Comparison */}
        {ingComp &&
          (() => {
            const cat = result.extracted.category;
            const compHeading =
              cat === 'apparel'
                ? '🧵 Fabric & Material Composition'
                : cat === 'electronics'
                  ? '⚙️ Core Materials & Hardware'
                  : '🥗 Full Ingredients Comparison';
            const indiaLabel =
              cat === 'apparel'
                ? '🇮🇳 India Materials'
                : cat === 'electronics'
                  ? '🇮🇳 India Specs'
                  : '🇮🇳 India Ingredients';
            const globalLabel =
              cat === 'apparel'
                ? `${regionFlag(twin?.region)} ${twin?.region ?? 'Global'} Materials`
                : cat === 'electronics'
                  ? `${regionFlag(twin?.region)} ${twin?.region ?? 'Global'} Specs`
                  : `${regionFlag(twin?.region)} ${twin?.region ?? 'Global'} Ingredients`;
          
  return (
            <div className="gt-surface-2 gt-border space-y-3 rounded-2xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="gt-text text-xs font-extrabold uppercase tracking-wide">
                  {compHeading}
                </h4>
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-bold ${
                    ingComp.betterSide === 'india' || ingComp.betterSide === 'global'
                      ? 'gt-badge-better border-transparent'
                      : 'gt-tone-parity'
                  }`}
                >
                  {ingComp.betterSide === 'india'
                    ? '🏆 🇮🇳 India Formula Better'
                    : ingComp.betterSide === 'global'
                      ? `🏆 ${regionFlag(twin?.region)} ${twin?.region ?? 'Global'} Formula Better`
                      : '🤝 Equally Balanced / Partial'}
                </span>
              </div>

              <p className="gt-surface gt-border gt-text-2 rounded-xl border px-3 py-2 text-xs leading-relaxed sm:text-sm">
                <strong className="gt-text font-bold">Why:</strong>{' '}
                {ingComp.winnerReason}
              </p>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div
                  className={`rounded-xl border p-3.5 ${
                    ingComp.betterSide === 'india'
                      ? 'gt-tone-better'
                      : 'gt-surface gt-border'
                  }`}
                >
                  <p className="gt-text mb-2 text-xs font-extrabold uppercase tracking-wide">
                    {ingComp.betterSide === 'india' ? '🏆 ' : ''}
                    {indiaLabel} ({ingComp.indiaIngredients.length})
                  </p>
                  {ingComp.indiaIngredients.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {ingComp.indiaIngredients.map((ing) => {
                        const isUnique = ingComp.indiaOnly.includes(ing);
                      
  return (
                          <span
                            key={`in-ing-${ing}`}
                            className={`rounded-lg border px-2 py-1 text-xs ${
                              isUnique
                                ? 'gt-tone-tradeoff font-bold'
                                : 'gt-surface-2 gt-border gt-text-2'
                            }`}
                          >
                            {ing}
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="gt-surface-2 gt-border gt-text-muted inline-flex rounded-lg border px-2.5 py-1 text-xs font-bold">
                      Not Found
                    </p>
                  )}
                </div>

                <div
                  className={`rounded-xl border p-3.5 ${
                    ingComp.betterSide === 'global'
                      ? 'gt-tone-better'
                      : 'gt-surface gt-border'
                  }`}
                >
                  <p className="gt-text mb-2 text-xs font-extrabold uppercase tracking-wide">
                    {ingComp.betterSide === 'global' ? '🏆 ' : ''}
                    {globalLabel} ({ingComp.globalIngredients.length})
                  </p>
                  {ingComp.globalIngredients.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {ingComp.globalIngredients.map((ing) => {
                        const isUnique = ingComp.globalOnly.includes(ing);
                      
  return (
                          <span
                            key={`gl-ing-${ing}`}
                            className={`rounded-lg border px-2 py-1 text-xs ${
                              isUnique
                                ? 'gt-tone-info font-bold'
                                : 'gt-surface-2 gt-border gt-text-2'
                            }`}
                          >
                            {ing}
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="gt-surface-2 gt-border gt-text-muted inline-flex rounded-lg border px-2.5 py-1 text-xs font-bold">
                      Not Found
                    </p>
                  )}
                </div>
              </div>
              {(ingComp.indiaOnly.length > 0 || ingComp.globalOnly.length > 0) && (
                <p className="gt-text-muted text-xs">
                  Highlighted chips mark ingredients unique to that market&apos;s formula.
                </p>
              )}
            </div>
            );
          })()}

        {result.differences.length > 0 && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="gt-text-2 text-xs font-bold uppercase tracking-wide">
                Side-by-Side Specification Table
              </h4>
              {!screenshotMode && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter breakdown rows">
                  {(
                    [
                      { id: 'all', label: `All (${result.differences.length})` },
                      { id: 'compromises', label: `⚡ Key Differences (${compromiseRows.length})` },
                      { id: 'matches', label: `✅ Matches (${matchRows.length})` },
                    ] as const
                  ).map((tab) => {
                    const active = breakdownFilter === tab.id;
                  
  return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setBreakdownFilter(tab.id)}
                        className={`min-h-[2.1rem] rounded-full px-3 py-1 text-xs font-bold transition ${
                          active ? 'gt-btn-active' : 'gt-btn-outline'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="gt-border overflow-hidden rounded-2xl border">
              <div className="gt-surface-2 gt-border gt-text-2 grid grid-cols-12 border-b px-3.5 py-2.5 text-xs font-bold uppercase tracking-wide">
                <div className="col-span-4">Attribute</div>
                <div className="col-span-4">🇮🇳 India</div>
                <div className="col-span-4">
                  {regionFlag(twin?.region)} {twin?.region ?? 'Global'}
                </div>
              </div>
              {filteredDifferences.length > 0 ? (
                <div className="gt-divider">
                  {filteredDifferences.map((diff) => (
                    <div
                      key={diff.attribute}
                      className={`px-3.5 py-3 text-sm ${SEVERITY_ROW_CLASS[diff.severity]}`}
                    >
                      <div className="grid grid-cols-12 gap-2">
                        <div className="gt-text col-span-4 font-bold leading-snug">
                          <span className="mr-1" aria-hidden="true">
                            {SEVERITY_EMOJI[diff.severity]}
                          </span>
                          {diff.attribute}
                        </div>
                        <div className="gt-text-2 col-span-4 break-words leading-snug">
                          {renderHighlightedDiffText(diff.indiaValue, diff.globalValue)}
                        </div>
                        <div className="gt-text-2 col-span-4 break-words leading-snug">
                          {renderHighlightedDiffText(diff.globalValue, diff.indiaValue)}
                        </div>
                      </div>
                      <p className="gt-text-muted mt-1 text-xs leading-relaxed">
                        {diff.impactSummary}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="gt-surface gt-text-muted px-4 py-6 text-center text-sm">
                  No rows match this filter. Switch back to &ldquo;All&rdquo;.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </CollapsibleSection>
  );

  // --- STEP 5: Why It Differs & What India Is Doing ---
  const stepIndiaActionsBlock = result.standardsAndDrivers && (
    <CollapsibleSection
      id="sec-india-actions"
      stepLabel="5"
      isOpen={isSectionOpen('actions')}
      onToggle={() => toggleSection('actions')}
      containerClass="gt-surface-2"
      title={
        <div className="flex items-center gap-1.5">
          <Landmark className="h-4 w-4 text-[var(--gt-accent)]" />
          <h3 className="gt-text text-sm font-extrabold uppercase tracking-wide">
            🏛️ Why It Differs &amp; What India Is Doing
          </h3>
        </div>
      }
      badge={
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
            result.standardsAndDrivers.primaryDriver === 'regulatory_gap'
              ? 'gt-badge-overpriced'
              : result.standardsAndDrivers.primaryDriver === 'both'
                ? 'gt-badge-tradeoff'
                : result.standardsAndDrivers.primaryDriver === 'price_sensitivity'
                  ? 'gt-badge-parity'
                  : 'gt-badge-better'
          }`}
        >
          {result.standardsAndDrivers.driverBadge}
        </span>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="gt-surface gt-border rounded-xl border border-l-4 border-l-amber-500 p-3.5 text-sm">
            <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--gt-tradeoff-text)]">
              Quality Reason ({result.standardsAndDrivers.regulatoryBody})
            </p>
            <p className="gt-text-2 mt-1.5 leading-relaxed">
              {result.standardsAndDrivers.whyQualityDiffers}
            </p>
          </div>

          {result.standardsAndDrivers.priceDifferenceReason && (
            <div className="gt-surface gt-border rounded-xl border border-l-4 border-l-sky-500 p-3.5 text-sm">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--gt-info-text)]">
                Price Reason
              </p>
              <p className="gt-text-2 mt-1.5 leading-relaxed">
                {result.standardsAndDrivers.priceDifferenceReason}
              </p>
            </div>
          )}

          {result.standardsAndDrivers.whySameReason && (
            <div className="gt-surface gt-border rounded-xl border border-l-4 border-l-emerald-500 p-3.5 text-sm">
              <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--gt-better-text)]">
                ✨ Why Quality &amp; Price Match
              </p>
              <p className="gt-text-2 mt-1.5 leading-relaxed">
                {result.standardsAndDrivers.whySameReason}
              </p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="gt-surface gt-border rounded-xl border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 text-[var(--gt-parity-text)]">
                <TrendingUp className="h-4 w-4" />
                <h4 className="text-xs font-bold uppercase tracking-wide">
                  🛠️ Closing Quality Gap
                </h4>
              </div>
              <span className="gt-badge-parity inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold">
                <CalendarClock className="h-3 w-3" />
                {result.standardsAndDrivers.tentativeParityYear}
              </span>
            </div>
            <div className="mt-2.5 space-y-2">
              {result.standardsAndDrivers.ongoingReforms.map((reform) => (
                <div
                  key={reform.initiative}
                  className="gt-tone-parity rounded-lg border px-3 py-2 text-xs"
                >
                  <p className="gt-text text-sm font-bold">✨ {reform.initiative}</p>
                  <p className="gt-text-2 mt-0.5 leading-relaxed">{reform.summary}</p>
                </div>
              ))}
            </div>
          </div>

          {result.standardsAndDrivers.priceGapActions &&
            result.standardsAndDrivers.priceGapActions.length > 0 && (
              <div className="gt-surface gt-border rounded-xl border p-3.5">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--gt-info-text)]">
                  🏷️ Closing Price Gap
                </h4>
                <div className="mt-2.5 space-y-2">
                  {result.standardsAndDrivers.priceGapActions.map((item) => (
                    <div
                      key={item.initiative}
                      className="gt-tone-info rounded-lg border px-3 py-2 text-xs"
                    >
                      <p className="gt-text text-sm font-bold">{item.initiative}</p>
                      <p className="gt-text-2 mt-0.5 leading-relaxed">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {result.standardsAndDrivers.affordabilityActions &&
            result.standardsAndDrivers.affordabilityActions.length > 0 && (
              <div className="gt-surface gt-border rounded-xl border p-3.5">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[var(--gt-indigo-text)]">
                  ⏱️ Improving Affordability
                </h4>
                <div className="mt-2.5 space-y-2">
                  {result.standardsAndDrivers.affordabilityActions.map((item) => (
                    <div
                      key={item.initiative}
                      className="gt-tone-indigo rounded-lg border px-3 py-2 text-xs"
                    >
                      <p className="gt-text text-sm font-bold">{item.initiative}</p>
                      <p className="gt-text-2 mt-0.5 leading-relaxed">{item.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
        </div>

        <p className="gt-text-muted text-xs leading-relaxed">
          {result.standardsAndDrivers.parityOutlookNote}
        </p>
      </div>
    </CollapsibleSection>
  );

  // --- STEP 6: Better Indian Alternatives ---
  const stepAlternativesBlock = result.indiaAlternatives.length > 0 && (
    <CollapsibleSection
      id="sec-alternatives"
      stepLabel="6"
      isOpen={isSectionOpen('alternatives')}
      onToggle={() => toggleSection('alternatives')}
      containerClass="gt-tone-better"
      title={
        <div className="flex items-center gap-1.5">
          <Award className="h-4 w-4" />
          <h3 className="text-sm font-extrabold uppercase tracking-wide">
            🏆 Better Indian Alternatives
          </h3>
        </div>
      }
      badge={
        <span className="gt-badge-better inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold">
          <Sparkles className="h-3 w-3" />
          {result.indiaAlternatives.length} picks
        </span>
      }
    >
      <p className="gt-text-2 mb-3 text-sm leading-relaxed">
        Indian brands &amp; micro-brands offering same or better quality at equal or better affordability — click any store link to verify &amp; buy:
      </p>

      <div
        className={`grid grid-cols-1 gap-3 ${
          screenshotMode ? '' : 'md:grid-cols-2 lg:grid-cols-3'
        }`}
      >
        {result.indiaAlternatives.map((alt) => {
          const storeLinks = (alt.purchaseLinks ?? []).filter((l) => Boolean(l?.url));

        
  return (
            <div
              key={`${alt.brand}-${alt.productName}`}
              className={`gt-surface gt-border flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition hover:-translate-y-0.5 hover:shadow-md ${
                alt.isIndianOrMicroBrand ? 'border-l-4 border-l-orange-500' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {alt.isIndianOrMicroBrand && (
                      <span className="gt-tone-compromise mb-1.5 inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold">
                        {alt.brandTypeBadge ?? '🇮🇳 Indian Micro-Brand'}
                      </span>
                    )}
                    <p className="gt-text text-base font-extrabold leading-tight">
                      {alt.brand}
                    </p>
                    <p className="gt-text-2 text-sm font-medium leading-snug">
                      {stripDuplicateBrand(alt.brand, alt.productName)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-base font-extrabold text-[var(--gt-better-text)]">
                      ₹{alt.approxPriceInr.toLocaleString('en-IN')}
                    </p>
                    <p className="gt-text-muted text-xs font-semibold">
                      {alt.priceComparisonLabel}
                    </p>
                  </div>
                </div>

                <span className="gt-tone-parity mt-2.5 inline-block rounded-lg border px-2.5 py-1 text-xs font-bold">
                  ✨ {alt.qualityAdvantage}
                </span>

                {alt.beatsGlobalOn && (
                  <p className="gt-tone-better mt-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold leading-snug">
                    <strong>Outperforms global on:</strong> {alt.beatsGlobalOn}
                  </p>
                )}

                <p className="gt-text-2 mt-2 text-sm leading-relaxed">
                  <strong className="gt-text">Why better:</strong>{' '}
                  {alt.whyBetterThanCurrent}
                </p>
              </div>

              {!screenshotMode && storeLinks.length > 0 && (
                <div className="gt-border mt-3 border-t pt-2.5">
                  <p className="gt-text-muted mb-1.5 inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide">
                    <Store className="h-3.5 w-3.5" />
                    Buy in India
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {storeLinks.map((link) => (
                      <a
                        key={`${alt.brand}-${link.store}`}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gt-btn-outline inline-flex min-h-[2.2rem] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition hover:bg-[var(--gt-accent)] hover:text-[var(--gt-accent-fg)]"
                      >
                        {link.store}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </CollapsibleSection>
  );

  const footerBlock = (
    <div className="gt-border space-y-3 border-t pt-3">
      {result.transparencyWarnings.length > 0 && !screenshotMode && (
        <div className="gt-tone-tradeoff rounded-xl border p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <AlertTriangle className="h-4 w-4" />
            Notes
          </div>
          <ul className="mt-1.5 space-y-1 text-xs leading-relaxed">
            {result.transparencyWarnings.map((warning) => (
              <li key={warning} className="flex gap-2">
                <span aria-hidden="true">&bull;</span>
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <AiDisclaimer compact />
    </div>
  );

  const sectionTabs: Array<{ id: SectionFilter; label: string; show: boolean }> = [
    { id: 'all', label: '✨ Full Report', show: true },
    { id: 'pricing', label: '💰 Price & Wages', show: true },
    { id: 'quality', label: '🔍 Quality & Specs', show: true },
    { id: 'standards', label: '🏛️ India Actions', show: Boolean(result.standardsAndDrivers) },
    {
      id: 'alternatives',
      label: `🇮🇳 Alternatives (${result.indiaAlternatives.length})`,
      show: result.indiaAlternatives.length > 0,
    },
  ];

  if (result.comparisonUnavailable) {
    const hasInPrice = result.pricing.indiaMrpInr !== null;
    const hasGlPrice = result.pricing.globalRawPrice !== null && Boolean(twin);
    return (
      <div className="animate-gt-fade-up mx-auto max-w-2xl space-y-4">
        <section className="gt-surface space-y-5 rounded-3xl border p-6 text-center shadow-xl shadow-black/5 sm:p-8">
          <div className="gt-surface-2 gt-border mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border text-2xl">
            <span aria-hidden="true">🔍</span>
          </div>

          <div className="space-y-2">
            <h2 className="gt-text text-xl font-black tracking-tight sm:text-2xl">
              No Comparison Found
            </h2>
            <p className="gt-text-2 text-sm font-semibold">
              {formatBrandAndProduct(
                result.extracted.brand,
                result.extracted.productName
              )}
              {twin?.region ? ` (India vs ${twin.region})` : ''}
            </p>
            <p className="gt-text-muted mx-auto max-w-lg text-sm leading-relaxed">
              {result.unavailableReason ||
                'Without verified ingredients, fabric blend, or product specs for both markets, Global Twin cannot accurately rate whether quality is better, worse, or the same.'}
            </p>
          </div>

          {(hasInPrice || hasGlPrice) && (
            <div className="gt-surface-2 gt-border mx-auto max-w-md space-y-2 rounded-2xl border p-4">
              <p className="gt-text-muted text-xs font-extrabold uppercase tracking-wide">
                Price Reference Only (Quality Unverified)
              </p>
              <div className="flex flex-wrap items-center justify-center gap-4 text-sm font-bold">
                {hasInPrice && (
                  <span className="gt-text">
                    🇮🇳 India: ₹{result.pricing.indiaMrpInr!.toLocaleString('en-IN')}
                  </span>
                )}
                {hasGlPrice && twin && (
                  <span className="gt-text">
                    {regionFlag(twin.region)} {twin.region}:{' '}
                    {currencySymbol(result.pricing.globalCurrency)}
                    {result.pricing.globalRawPrice!.toFixed(2)}
                    {result.pricing.globalTaxAdjustedInr !== null
                      ? ` (~₹${result.pricing.globalTaxAdjustedInr.toLocaleString('en-IN')})`
                      : ''}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col justify-center gap-2.5 pt-2 sm:flex-row">
            <button
              type="button"
              onClick={onSwitchToPhoto ?? onScanAnother}
              className="gt-btn-accent inline-flex min-h-[2.85rem] items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-extrabold shadow-md transition"
            >
              <span aria-hidden="true">📸</span>
              Upload / Paste Label or Composition Screenshot
            </button>
            <button
              type="button"
              onClick={onScanAnother}
              className="gt-btn-outline inline-flex min-h-[2.85rem] items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-bold transition"
            >
              <span aria-hidden="true">🔎</span>
              Search Another Product
            </button>
          </div>
        </section>

        <AiDisclaimer />
      </div>
    );
  }

  return (
    <div
      className={`animate-gt-fade-up space-y-4 ${
        screenshotMode ? 'mx-auto max-w-[min(92vw,34rem)]' : 'w-full'
      }`}
    >
      {/* Top Action Bar */}
      {!screenshotMode && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onScanAnother}
            className="gt-btn-outline inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold shadow-2xs transition sm:text-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            Search Another
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleExpandCollapseAll}
              className="gt-btn-outline inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition sm:text-sm"
            >
              {anyCollapsed ? (
                <>
                  <ChevronDown className="h-4 w-4" />
                  Expand All
                </>
              ) : (
                <>
                  <ChevronUp className="h-4 w-4" />
                  Collapse All
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setScreenshotMode(true)}
              className="gt-btn-outline inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition sm:text-sm"
            >
              <Camera className="h-4 w-4" />
              Card View
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="gt-btn-accent inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow-sm transition sm:text-sm"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" />
                  Copied!
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" />
                  Share
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {screenshotMode && (
        <div className="gt-header-bar flex items-center justify-between rounded-xl px-4 py-2.5 text-sm font-semibold">
          <span>📸 Clean Screenshot Card Mode</span>
          <button
            type="button"
            onClick={() => setScreenshotMode(false)}
            className="gt-btn-accent rounded-lg px-3 py-1 text-xs font-bold"
          >
            Exit
          </button>
        </div>
      )}

      {/* Main Comparison Card */}
      <article
        className={`gt-surface overflow-hidden rounded-3xl border shadow-xl shadow-black/5 ${
          screenshotMode ? 'gt-card-pattern' : ''
        }`}
      >
        <div className="gt-header-bar flex items-center justify-between px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-teal-300" />
            <span className="text-xs font-extrabold tracking-wide sm:text-sm">
              GLOBAL TWIN REPORT
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold opacity-90">
            {result.cached && (
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-400/20 px-2.5 py-0.5 text-teal-200">
                <DatabaseZap className="h-3.5 w-3.5" />
                Cached
              </span>
            )}
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 uppercase">
              {result.mode} mode
            </span>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {/* Sticky Filter & Quick-Nav Bar */}
          {!screenshotMode && (
            <div className="no-print gt-surface-2 gt-border sticky top-2 z-20 flex flex-col gap-2 rounded-2xl border p-2 shadow-sm backdrop-blur-md sm:flex-row sm:items-center sm:justify-between">
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="tablist"
                aria-label="Filter report sections"
              >
                {sectionTabs
                  .filter((tab) => tab.show)
                  .map((tab) => {
                    const active = sectionFilter === tab.id;
                  
  return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSectionFilter(tab.id)}
                        className={`min-h-[2.25rem] rounded-xl px-3 py-1 text-xs font-bold transition ${
                          active ? 'gt-btn-accent shadow-xs' : 'gt-btn-outline'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
              </div>

              {sectionFilter === 'all' && (
                <div className="gt-border flex flex-wrap items-center gap-1.5 border-t pt-2 text-xs font-bold sm:border-t-0 sm:pt-0">
                  <button
                    type="button"
                    onClick={() => jumpToSection('sec-overview')}
                    className="gt-btn-outline min-h-[2rem] rounded-lg px-2.5 py-0.5"
                  >
                    1. Products
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSection('sec-verdict')}
                    className="gt-btn-outline min-h-[2rem] rounded-lg px-2.5 py-0.5"
                  >
                    2. Verdict
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSection('sec-pricing', 'pricing')}
                    className="gt-btn-outline min-h-[2rem] rounded-lg px-2.5 py-0.5"
                  >
                    3. Price
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToSection('sec-quality', 'quality')}
                    className="gt-btn-outline min-h-[2rem] rounded-lg px-2.5 py-0.5"
                  >
                    4. Quality
                  </button>
                  {result.standardsAndDrivers && (
                    <button
                      type="button"
                      onClick={() => jumpToSection('sec-india-actions', 'actions')}
                      className="gt-btn-outline min-h-[2rem] rounded-lg px-2.5 py-0.5"
                    >
                      5. Actions
                    </button>
                  )}
                  {result.indiaAlternatives.length > 0 && (
                    <button
                      type="button"
                      onClick={() => jumpToSection('sec-alternatives', 'alternatives')}
                      className="gt-tone-better min-h-[2rem] rounded-lg border px-2.5 py-0.5"
                    >
                      6. Picks
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {sectionFilter === 'all' || screenshotMode ? (
            <div className="space-y-4">
              {stepProductsBlock}
              {stepVerdictBlock}
              {stepPricingBlock}
              {stepQualityBlock}
              {stepIndiaActionsBlock}
              {stepAlternativesBlock}
              {footerBlock}
            </div>
          ) : (
            <div className="space-y-4">
              {stepProductsBlock}
              {sectionFilter === 'pricing' && stepPricingBlock}
              {sectionFilter === 'quality' && stepQualityBlock}
              {sectionFilter === 'standards' && stepIndiaActionsBlock}
              {sectionFilter === 'alternatives' && stepAlternativesBlock}
              {footerBlock}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}

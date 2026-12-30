'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Camera,
  ClipboardPaste,
  Clock,
  Globe2,
  Link2,
  Loader2,
  ScanLine,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AiDisclaimer } from '@/components/AiDisclaimer';
import { BarcodeScannerModal } from '@/components/BarcodeScannerModal';
import { BrandQualityTicker } from '@/components/BrandQualityTicker';
import { CaptureUpload } from '@/components/CaptureUpload';
import { ComparisonResultCard } from '@/components/ComparisonResultCard';
import { IndianGemsShowcase } from '@/components/IndianGemsShowcase';
import {
  ManualEntryForm,
  type ManualFormState,
} from '@/components/ManualEntryForm';
import { ThemeAndA11yControls } from '@/components/ThemeAndA11yControls';
import type {
  CachedMinWageEntry,
  ComparisonResult,
  OverallRating5,
  SearchInputMode,
  WageAffordabilityComparison,
} from '@/types/global-twin';

const MIN_WAGE_STORAGE_KEY = 'gt_min_wage_cache_v1';
const MIN_WAGE_TTL_MS = 1000 * 60 * 60 * 24;
const RECENT_SCANS_STORAGE_KEY = 'gt_recent_scans_v1';
const MAX_RECENT_SCANS = 8;

const RATING5_PILL: Record<
  OverallRating5,
  { emoji: string; label: string; tone: string }
> = {
  better_in_india: {
    emoji: '🌟',
    label: 'Better in IN',
    tone: 'gt-tone-better',
  },
  global_parity: {
    emoji: '✅',
    label: 'Parity',
    tone: 'gt-tone-parity',
  },
  budget_tradeoff: {
    emoji: '💰',
    label: 'Value-Tuned',
    tone: 'gt-tone-tradeoff',
  },
  spec_compromise: {
    emoji: '🔄',
    label: 'Regional Diff',
    tone: 'gt-tone-info',
  },
  overpriced_gap: {
    emoji: '🚨',
    label: 'Overpriced',
    tone: 'gt-tone-overpriced',
  },
};

function deriveRating5(scan: ComparisonResult): OverallRating5 {
  if (scan.overallRating5) return scan.overallRating5;
  if (scan.valueVerdict === 'overpaying_skip') return 'overpriced_gap';
  if (scan.valueVerdict === 'great_deal' && scan.qualityDelta === 'match') {
    return 'better_in_india';
  }
  if (scan.qualityDelta === 'match') return 'global_parity';
  if (scan.pricing.deltaPercent !== null && scan.pricing.deltaPercent <= -5) {
    return 'budget_tradeoff';
  }
  return 'spec_compromise';
}

function loadRecentScans(): ComparisonResult[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SCANS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ComparisonResult =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              item.extracted &&
              typeof item.extracted.productName === 'string'
          )
      )
      .slice(0, MAX_RECENT_SCANS);
  } catch {
    return [];
  }
}

function saveRecentScans(items: ComparisonResult[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      RECENT_SCANS_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_RECENT_SCANS))
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function loadBrowserMinWageCache(): Record<string, CachedMinWageEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MIN_WAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedMinWageEntry>;
    const now = Date.now();
    const fresh: Record<string, CachedMinWageEntry> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.fetchedAt === 'number' &&
        now - entry.fetchedAt < MIN_WAGE_TTL_MS
      ) {
        fresh[key] = entry;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function saveBrowserMinWageCache(
  wageAffordability?: WageAffordabilityComparison | null
) {
  if (typeof window === 'undefined' || !wageAffordability) return;
  try {
    const current = loadBrowserMinWageCache();
    const now = Date.now();
    for (const side of [wageAffordability.india, wageAffordability.global]) {
      if (!side) continue;
      const key = `${side.region.toUpperCase()}:${side.currency.toUpperCase()}`;
      current[key] = {
        region: side.region,
        regionLabel: side.regionLabel,
        currency: side.currency,
        hourlyLocal: side.hourlyMinWage,
        dailyLocal: side.dailyMinWage,
        workdayHours: side.workdayHours,
        benchmarkLabel: side.benchmarkLabel,
        source: side.source,
        fetchedAt: now,
      };
    }
    window.localStorage.setItem(MIN_WAGE_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function formatScanTitle(brand: string, productName: string): string {
  const b = brand.trim();
  const p = productName.trim();
  if (!b) return p;
  if (!p) return b;
  if (p.toLowerCase().startsWith(b.toLowerCase())) return p;
  return `${b} ${p}`;
}

const EMPTY_FORM: ManualFormState = {
  category: 'auto',
  targetMarket: 'auto',
  brand: '',
  productName: '',
  skuOrBarcode: '',
  mrpInr: '',
  ingredientsText: '',
};

const LOADING_STEPS = [
  { emoji: '🔍', text: 'Reading product link, tag & barcode...' },
  { emoji: '🧠', text: 'Auto-detecting product type & specs...' },
  { emoji: '🌍', text: 'Finding global twin & standards...' },
  { emoji: '💱', text: 'Normalizing live FX, taxes & min. wages...' },
  { emoji: '⚖️', text: 'Building 5-level comparison report...' },
];

export function GlobalTwinApp() {
  const [inputMode, setInputMode] = useState<SearchInputMode>('url');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [productUrl, setProductUrl] = useState('');
  const [form, setForm] = useState<ManualFormState>(EMPTY_FORM);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [loadingStepIdx, setLoadingStepIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [recentScans, setRecentScans] = useState<ComparisonResult[]>([]);

  useEffect(() => {
    setRecentScans(loadRecentScans());
  }, []);

  useEffect(() => {
    if (!imageFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  useEffect(() => {
    if (!isLoading) {
      setLoadingStepIdx(0);
      return;
    }
    const id = window.setInterval(() => {
      setLoadingStepIdx((prev) => (prev + 1) % LOADING_STEPS.length);
    }, 850);
    return () => window.clearInterval(id);
  }, [isLoading]);

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setProductUrl(text.trim());
        setError(null);
      }
    } catch {
      setError('Clipboard access blocked — please paste the link manually into the box.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (
      !imageFile &&
      !productUrl.trim() &&
      !form.brand.trim() &&
      !form.productName.trim() &&
      !form.skuOrBarcode.trim()
    ) {
      setError(
        inputMode === 'url'
          ? 'Paste a product link from Amazon, Myntra, Blinkit, Flipkart, Nykaa, or another retailer.'
          : inputMode === 'photo'
            ? 'Upload or take a product/tag photo, or switch to Link or Search.'
            : inputMode === 'barcode'
              ? 'Scan or enter a barcode/SKU first, or switch to Search.'
              : 'Enter at least a Brand Name or Product Name to search.'
      );
      return;
    }

    setIsLoading(true);
    try {
      const formData = new FormData();
      if (imageFile) formData.append('image', imageFile);
      if (productUrl.trim()) formData.append('productUrl', productUrl.trim());
      if (form.category !== 'auto') formData.append('category', form.category);
      if (form.targetMarket !== 'auto') {
        formData.append('targetMarket', form.targetMarket);
      }
      if (form.brand.trim()) formData.append('brand', form.brand.trim());
      if (form.productName.trim()) {
        formData.append('productName', form.productName.trim());
      }
      if (form.skuOrBarcode.trim()) {
        formData.append('skuOrBarcode', form.skuOrBarcode.trim());
      }
      if (form.mrpInr.trim()) formData.append('mrpInr', form.mrpInr.trim());
      if (form.ingredientsText.trim()) {
        formData.append('ingredientsText', form.ingredientsText.trim());
      }
      const cachedWages = loadBrowserMinWageCache();
      if (Object.keys(cachedWages).length > 0) {
        formData.append('clientMinWages', JSON.stringify(cachedWages));
      }

      const res = await fetch('/api/analyze', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Analysis failed');
      }
      const comparison = data as ComparisonResult;
      saveBrowserMinWageCache(comparison.wageAffordability);
      if (!comparison.comparisonUnavailable) {
        setRecentScans((prev) => {
          const deduped = prev.filter((item) => item.cacheKey !== comparison.cacheKey);
          const next = [comparison, ...deduped].slice(0, MAX_RECENT_SCANS);
          saveRecentScans(next);
          return next;
        });
      }
      setResult(comparison);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not analyze product right now.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleClearHistory = () => {
    setRecentScans([]);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(RECENT_SCANS_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
  };

  const handleGoHome = () => {
    setResult(null);
    setError(null);
    setProductUrl('');
    setImageFile(null);
    setPreviewUrl(null);
    setForm({ ...EMPTY_FORM });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <main
      id="main-content"
      className="mx-auto min-h-screen w-full max-w-[min(94vw,76rem)] px-3 pb-14 pt-5 sm:px-6 lg:px-8"
    >
      {/* Screen-reader live region */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {isLoading
          ? LOADING_STEPS[loadingStepIdx].text
          : result
            ? `Comparison ready for ${result.extracted.brand} ${result.extracted.productName}.`
            : ''}
      </div>

      {/* Brand Header (clickable Home button) */}
      <header className="no-print animate-gt-fade-up mb-6 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleGoHome}
          aria-label="Go to Global Twin home page"
          className="group flex items-center gap-3 rounded-2xl text-left transition hover:opacity-90 focus-visible:outline-2"
        >
          <div className="gt-header-bar flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl shadow-lg ring-2 ring-[var(--gt-surface)] transition group-hover:scale-105">
            <Globe2 className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <span className="gt-title-gradient block text-2xl font-black leading-tight tracking-tight sm:text-3xl">
              Global Twin
            </span>
            <span className="gt-text-muted mt-0.5 block text-xs font-medium sm:text-sm">
              India vs Global Quality, Price &amp; Wage Checker
            </span>
          </div>
        </button>

        <ThemeAndA11yControls />
      </header>

      {result ? (
        <ComparisonResultCard
          result={result}
          uploadedPreviewUrl={previewUrl}
          onScanAnother={handleGoHome}
          onSwitchToPhoto={() => {
            setResult(null);
            setError(null);
            setInputMode('photo');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      ) : (
        <div className="animate-gt-fade-up space-y-8">
          {/* HERO: Centered Prominent Search Feature */}
          <section
            aria-label="Search and compare any product"
            className="mx-auto max-w-3xl space-y-4"
          >
            <div className="space-y-2 text-center">
              <h1 className="gt-title-gradient text-2xl font-black tracking-tight sm:text-4xl">
                Compare any product in India with the world
              </h1>
              <p className="gt-text-2 mx-auto max-w-xl text-sm leading-relaxed sm:text-base">
                Paste a link, snap a photo, scan a barcode, or type a name to compare full ingredients, specs, tax-adjusted prices, and minimum-wage affordability.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="gt-surface space-y-4 rounded-3xl border p-4 shadow-2xl shadow-black/10 ring-1 ring-[var(--gt-accent)]/25 sm:p-6"
            >
              {/* 4-Way Input Mode Switcher */}
              <div
                className="gt-surface-2 grid grid-cols-4 gap-1 rounded-2xl border p-1"
                role="tablist"
                aria-label="Search method"
              >
                {(
                  [
                    { id: 'url', label: 'Link', emoji: '🔗', icon: Link2 },
                    { id: 'photo', label: 'Photo', emoji: '📸', icon: Camera },
                    { id: 'barcode', label: 'Barcode', emoji: '🧾', icon: ScanLine },
                    { id: 'manual', label: 'Search', emoji: '🔎', icon: Search },
                  ] as const
                ).map(({ id, label, emoji }) => {
                  const active = inputMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setInputMode(id);
                        setError(null);
                      }}
                      className={`inline-flex min-h-[2.75rem] flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-2 text-xs font-bold transition sm:flex-row sm:gap-1.5 sm:text-sm ${
                        active
                          ? 'gt-btn-accent shadow-xs'
                          : 'gt-text-2 hover:bg-[var(--gt-surface-3)]'
                      }`}
                    >
                      <span className="text-sm leading-none" aria-hidden="true">
                        {emoji}
                      </span>
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Paste Product Link Mode */}
              {inputMode === 'url' && (
                <div className="gt-tone-parity space-y-2 rounded-2xl border p-3.5">
                  <div>
                    <label
                      htmlFor="gt-url-input"
                      className="mb-1.5 block text-xs font-bold uppercase tracking-wide"
                    >
                      Paste Product Link
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Link2 className="gt-text-muted pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
                        <input
                          id="gt-url-input"
                          type="url"
                          inputMode="url"
                          value={productUrl}
                          onChange={(e) => setProductUrl(e.target.value)}
                          placeholder="https://www.amazon.in/... or myntra.com/..."
                          className="gt-input min-h-[2.75rem] w-full rounded-xl py-2.5 pl-9 pr-8 text-sm"
                        />
                        {productUrl && (
                          <button
                            type="button"
                            onClick={() => setProductUrl('')}
                            aria-label="Clear link"
                            className="gt-text-muted hover:text-[var(--gt-text)] absolute right-2.5 top-1/2 -translate-y-1/2"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handlePasteClipboard}
                        className="gt-btn-outline inline-flex min-h-[2.75rem] shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-bold sm:text-sm"
                        title="Paste from clipboard"
                      >
                        <ClipboardPaste className="h-4 w-4" />
                        <span className="hidden sm:inline">Paste</span>
                      </button>
                    </div>
                    <p className="gt-text-2 mt-2 text-xs">
                      Works with Amazon, Walmart, Nike, Under Armour, Myntra, Flipkart, Blinkit, Nykaa, D2C brands &amp; global stores.
                    </p>
                  </div>
                </div>
              )}

              {inputMode === 'photo' && (
                <CaptureUpload
                  file={imageFile}
                  previewUrl={previewUrl}
                  onSelectFile={setImageFile}
                />
              )}

              <ManualEntryForm
                mode={inputMode}
                value={form}
                onChange={setForm}
                onOpenScanner={() => setScannerOpen(true)}
              />

              {error && (
                <div
                  role="alert"
                  className="gt-tone-overpriced flex flex-col gap-2.5 rounded-xl border px-3.5 py-3 text-sm font-medium"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                  {inputMode === 'url' &&
                    /blocked automated|screenshot\/photo/i.test(error) && (
                      <div className="pl-6">
                        <button
                          type="button"
                          onClick={() => {
                            setInputMode('photo');
                            setError(null);
                          }}
                          className="gt-btn-accent inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold shadow-xs transition sm:text-sm"
                        >
                          <span aria-hidden="true">📸</span>
                          Switch to Photo / Screenshot
                        </button>
                      </div>
                    )}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="gt-btn-accent flex min-h-[3rem] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-base font-extrabold shadow-md transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-80"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span aria-hidden="true">{LOADING_STEPS[loadingStepIdx].emoji}</span>
                    <span>{LOADING_STEPS[loadingStepIdx].text}</span>
                  </>
                ) : (
                  <>
                    <span aria-hidden="true">🚀</span>
                    Analyze &amp; Compare Worldwide
                  </>
                )}
              </button>
            </form>

            {/* Recent Scans History */}
            {recentScans.length > 0 && (
              <section
                className="no-print gt-surface space-y-2.5 rounded-3xl border p-4 shadow-md shadow-black/5"
                aria-label="Recent scans"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="gt-text flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide">
                    <Clock className="h-4 w-4 text-[var(--gt-accent)]" />
                    Recent Scans ({recentScans.length})
                  </div>
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="gt-btn-outline inline-flex min-h-[2rem] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {recentScans.map((scan) => {
                    const pill = RATING5_PILL[deriveRating5(scan)];
                    return (
                      <button
                        key={scan.id}
                        type="button"
                        onClick={() => {
                          setError(null);
                          setResult(scan);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="gt-btn-outline flex min-h-[3rem] w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-sm transition"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="gt-text truncate font-bold">
                            {formatScanTitle(
                              scan.extracted.brand,
                              scan.extracted.productName
                            )}
                          </p>
                          <p className="gt-text-muted truncate text-xs">
                            vs {scan.globalTwin?.region ?? 'Global'}
                            {scan.pricing.indiaMrpInr
                              ? ` · ₹${scan.pricing.indiaMrpInr.toLocaleString('en-IN')}`
                              : ''}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold ${pill.tone}`}
                        >
                          {pill.emoji} {pill.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <p className="gt-text-muted px-2 text-center text-xs leading-relaxed">
              Live analysis powered by Gemini AI &middot; Open Food/Beauty/Products Facts &middot; Open Prices &middot; Frankfurter FX &middot; World Bank PPP
            </p>
          </section>

          {/* Below Hero: Full-Width Daily Indian Brands & Micro-Brands Discovery */}
          <IndianGemsShowcase
            onSelectProduct={({ brand, productName, category }) => {
              setInputMode('manual');
              setProductUrl('');
              setImageFile(null);
              setPreviewUrl(null);
              setError(null);
              setForm({
                ...EMPTY_FORM,
                brand,
                productName,
                category,
              });
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </div>
      )}

      <BrandQualityTicker />

      <AiDisclaimer />

      <BarcodeScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(barcode) => {
          const trimmed = barcode.trim();
          if (/^https?:\/\//i.test(trimmed)) {
            setProductUrl(trimmed);
            setInputMode('url');
            setError(null);
            return;
          }
          setForm((prev) => ({
            ...prev,
            skuOrBarcode: trimmed,
          }));
        }}
      />
    </main>
  );
}

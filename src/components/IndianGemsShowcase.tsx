'use client';

import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { ProductCategory } from '@/types/global-twin';

export interface IndianGemProduct {
  id: string;
  brand: string;
  productName: string;
  category: Exclude<ProductCategory, 'other'>;
  brandTag: string;
  globalCounterpart: string;
  whyItWins: string;
  approxPriceNote: string;
  productUrl?: string | null;
}

interface StoredDiscoverEntry {
  dateKey: string;
  fetchedAt: number;
  items: IndianGemProduct[];
}

const DISCOVER_STORAGE_KEY = 'gt_discover_history_v1';
const DISCOVER_RETENTION_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

const CATEGORY_TABS: Array<{
  id: 'all' | Exclude<ProductCategory, 'other'>;
  label: string;
  emoji: string;
}> = [
  { id: 'all', label: 'All', emoji: '✨' },
  { id: 'packaged_food', label: 'FMCG', emoji: '🍿' },
  { id: 'apparel', label: 'Clothing', emoji: '👕' },
  { id: 'skincare', label: 'Skincare', emoji: '🧴' },
  { id: 'electronics', label: 'Tech', emoji: '📱' },
];

const CATEGORY_BADGE: Record<
  Exclude<ProductCategory, 'other'>,
  { emoji: string; label: string; tone: string }
> = {
  packaged_food: { emoji: '🍿', label: 'FMCG', tone: 'gt-tone-tradeoff' },
  apparel: { emoji: '👕', label: 'Clothing', tone: 'gt-tone-indigo' },
  skincare: { emoji: '🧴', label: 'Skincare', tone: 'gt-tone-parity' },
  electronics: { emoji: '📱', label: 'Tech & Audio', tone: 'gt-tone-info' },
};

function getLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadDiscoverHistory(): StoredDiscoverEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DISCOVER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - DISCOVER_RETENTION_MS;
    return parsed.filter(
      (entry): entry is StoredDiscoverEntry =>
        Boolean(
          entry &&
            typeof entry === 'object' &&
            typeof entry.dateKey === 'string' &&
            typeof entry.fetchedAt === 'number' &&
            entry.fetchedAt > cutoff &&
            Array.isArray(entry.items)
        )
    );
  } catch {
    return [];
  }
}

function saveDiscoverHistory(entries: StoredDiscoverEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    const cutoff = Date.now() - DISCOVER_RETENTION_MS;
    const pruned = entries
      .filter((e) => e.fetchedAt > cutoff)
      .sort((a, b) => b.fetchedAt - a.fetchedAt)
      .slice(0, 3);
    window.localStorage.setItem(DISCOVER_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage errors
  }
}

const DEFAULT_VISIBLE_COUNT = 6;

interface IndianGemsShowcaseProps {
  onSelectProduct: (selection: {
    brand: string;
    productName: string;
    category: Exclude<ProductCategory, 'other'>;
  }) => void;
}

export function IndianGemsShowcase({ onSelectProduct }: IndianGemsShowcaseProps) {
  const [gems, setGems] = useState<IndianGemProduct[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retryNonce, setRetryNonce] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState<
    'all' | Exclude<ProductCategory, 'other'>
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    const todayKey = getLocalDateKey();
    const history = loadDiscoverHistory();
    const todayEntry = history.find((e) => e.dateKey === todayKey);

    if (retryNonce === 0 && todayEntry && todayEntry.items.length > 0) {
      setGems(todayEntry.items);
      setStatus('ready');
      return;
    }

    const excludeBrands = Array.from(
      new Set(
        history.flatMap((entry) => entry.items.map((i) => i.brand.trim()))
      )
    ).slice(0, 60);

    (async () => {
      try {
        const res = await fetch('/api/discover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dateKey: todayKey, excludeBrands }),
        });
        if (!res.ok) {
          if (!cancelled) setStatus('error');
          return;
        }
        const data = (await res.json()) as { items?: IndianGemProduct[] };
        if (cancelled) return;
        if (!Array.isArray(data.items) || data.items.length === 0) {
          setGems([]);
          setStatus('error');
          return;
        }
        setGems(data.items);
        setStatus('ready');
        saveDiscoverHistory([
          { dateKey: todayKey, fetchedAt: Date.now(), items: data.items },
          ...history.filter((e) => e.dateKey !== todayKey),
        ]);
      } catch {
        if (!cancelled) {
          setGems([]);
          setStatus('error');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [retryNonce]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredGems = gems.filter((gem) => {
    if (selectedCategory !== 'all' && gem.category !== selectedCategory) {
      return false;
    }
    if (!normalizedQuery) return true;
    const haystack =
      `${gem.brand} ${gem.productName} ${gem.globalCounterpart} ${gem.whyItWins} ${gem.brandTag}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const canCollapse =
    selectedCategory === 'all' &&
    !normalizedQuery &&
    filteredGems.length > DEFAULT_VISIBLE_COUNT;

  const visibleGems =
    canCollapse && !showAll
      ? filteredGems.slice(0, DEFAULT_VISIBLE_COUNT)
      : filteredGems;

  return (
    <section
      className="no-print gt-surface space-y-4 rounded-3xl border p-4 shadow-lg shadow-black/5 sm:p-6"
      aria-label="Daily discovery spotlight of Indian brands and micro-brands"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="gt-tone-better inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold uppercase tracking-wider">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Daily Discovery
          </div>
          <h2 className="gt-text mt-2 text-lg font-black tracking-tight sm:text-xl">
            🇮🇳 Indian Brands &amp; Micro-Brands Doing It Better
          </h2>
          <p className="gt-text-2 mt-1 text-xs leading-relaxed sm:text-sm">
            Fresh homegrown picks updated daily. Tap any card to compare live.
          </p>
        </div>
        <span className="gt-tone-better shrink-0 rounded-full border px-3 py-1 text-xs font-bold">
          {filteredGems.length} {filteredGems.length === 1 ? 'pick' : 'picks'}
        </span>
      </div>

      {/* Category Filter Pills + Inline Search */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label="Filter Indian gems by category"
        >
          {CATEGORY_TABS.map((tab) => {
            const active = selectedCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(tab.id)}
                className={`inline-flex min-h-[2.35rem] items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition ${
                  active ? 'gt-btn-accent shadow-xs' : 'gt-btn-outline'
                }`}
              >
                <span aria-hidden="true">{tab.emoji}</span>
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-56">
          <Search className="gt-text-muted pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter brands or products..."
            aria-label="Filter Indian brands or products"
            className="gt-input min-h-[2.35rem] w-full rounded-full py-1.5 pl-9 pr-8 text-xs sm:text-sm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear filter"
              className="gt-text-muted hover:text-[var(--gt-text)] absolute right-2.5 top-1/2 -translate-y-1/2"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Responsive 1 / 2 / 3 Column Grid */}
      {status === 'loading' ? (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          aria-busy="true"
          aria-label="Loading daily Indian brand discoveries"
        >
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="gt-surface-2 space-y-3 rounded-2xl border p-3.5"
            >
              <div className="flex justify-between gap-2">
                <span className="gt-surface-3 h-5 w-20 animate-pulse rounded-full" />
                <span className="gt-surface-3 h-5 w-24 animate-pulse rounded-full" />
              </div>
              <span className="gt-surface-3 block h-5 w-2/3 animate-pulse rounded" />
              <span className="gt-surface-3 block h-4 w-4/5 animate-pulse rounded" />
              <span className="gt-surface-3 block h-10 w-full animate-pulse rounded-lg" />
              <span className="gt-surface-3 block h-4 w-full animate-pulse rounded" />
            </div>
          ))}
        </div>
      ) : status === 'error' || gems.length === 0 ? (
        <div className="gt-surface-2 gt-text-2 space-y-3 rounded-2xl border border-dashed px-4 py-6 text-center text-sm">
          <p className="font-semibold">
            Not Found — Live Indian brand discoveries could not be loaded right now.
          </p>
          <button
            type="button"
            onClick={() => setRetryNonce((n) => n + 1)}
            className="gt-btn-outline inline-flex min-h-[2.35rem] items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold shadow-2xs transition sm:text-sm"
          >
            Retry
          </button>
        </div>
      ) : visibleGems.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleGems.map((gem) => {
            const catMeta = CATEGORY_BADGE[gem.category];
            return (
              <article
                key={gem.id}
                className="gt-surface-2 flex flex-col justify-between rounded-2xl border p-3.5 transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${catMeta.tone}`}
                    >
                      <span aria-hidden="true">{catMeta.emoji}</span>
                      {catMeta.label}
                    </span>
                    <span className="gt-tone-compromise rounded-full border px-2.5 py-0.5 text-xs font-bold">
                      {gem.brandTag}
                    </span>
                  </div>

                  <h3 className="gt-text mt-2.5 text-sm font-extrabold leading-tight sm:text-base">
                    {gem.brand}
                  </h3>
                  <p className="gt-text-2 mt-0.5 text-xs font-semibold leading-snug sm:text-sm">
                    {gem.productName}
                  </p>

                  <p className="gt-tone-better mt-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold">
                    Outperforms: <span className="font-bold">{gem.globalCounterpart}</span>
                  </p>

                  <p className="gt-text-2 mt-2 text-xs leading-relaxed sm:text-sm">
                    {gem.whyItWins}
                  </p>
                </div>

                <div className="gt-border mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                  <span className="gt-text-muted text-xs font-bold">
                    {gem.approxPriceNote}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {gem.productUrl && (
                      <a
                        href={gem.productUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${gem.brand} product page`}
                        className="gt-btn-outline inline-flex min-h-[2.2rem] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition"
                      >
                        Visit
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onSelectProduct({
                          brand: gem.brand,
                          productName: gem.productName,
                          category: gem.category,
                        })
                      }
                      className="gt-btn-accent inline-flex min-h-[2.2rem] items-center gap-1 rounded-lg px-3 py-1 text-xs font-bold transition"
                    >
                      Compare
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="gt-surface-2 gt-text-muted rounded-2xl border border-dashed px-4 py-6 text-center text-sm">
          No Indian gems match &ldquo;{searchQuery}&rdquo;. Try clearing your filter.
        </div>
      )}

      {canCollapse && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="gt-btn-outline inline-flex min-h-[2.4rem] items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold shadow-2xs transition sm:text-sm"
          >
            {showAll ? (
              <>
                Show fewer
                <ChevronUp className="h-4 w-4" />
              </>
            ) : (
              <>
                Show all {filteredGems.length} picks
                <ChevronDown className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      )}

      <p className="gt-text-muted text-xs leading-relaxed">
        Prices shown are typical retail ranges — tap &ldquo;Compare&rdquo; for a live check.
      </p>
    </section>
  );
}

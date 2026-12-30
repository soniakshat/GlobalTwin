'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, Pause, Play } from 'lucide-react';

export type TickerDirection = 'left-to-right' | 'right-to-left';

/**
 * Tweak scroll direction and speed here:
 * - TICKER_DIRECTION: 'left-to-right' or 'right-to-left'
 * - TICKER_SPEED_MULTIPLIER: lower = faster (e.g., 0.7), higher = slower (e.g., 1.4)
 * - TICKER_SPEED_SECONDS: seconds per full horizontal loop for each bar
 */
export const TICKER_DIRECTION: TickerDirection = 'right-to-left';
export const TICKER_SPEED_MULTIPLIER = 1;
export const TICKER_SPEED_SECONDS = {
  looting: 68,
  fair: 64,
  same: 70,
  indianAlternatives: 66,
} as const;

const TICKER_STORAGE_KEY = 'gt_ticker_history_v2';
const TICKER_RETENTION_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

interface TickerItem {
  brand: string;
  note: string;
  url?: string | null;
}

function resolveCompanyUrl(item: TickerItem): string | null {
  if (!item.url || typeof item.url !== 'string') return null;
  const trimmed = item.url.trim();
  if (!/^https:\/\//i.test(trimmed)) return null;
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    // Never turn ticker items into Google/Bing search queries
    if (/(^|\.)(google|bing|duckduckgo|yahoo)\./i.test(host)) {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

interface TickerDataset {
  dateKey: string;
  fetchedAt: number;
  looting: TickerItem[];
  fair: TickerItem[];
  same: TickerItem[];
  indianAlternatives: TickerItem[];
}

interface StoredTickerEntry {
  dateKey: string;
  fetchedAt: number;
  data: TickerDataset;
}

function getLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function loadTickerHistory(): StoredTickerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TICKER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - TICKER_RETENTION_MS;
    return parsed.filter(
      (entry): entry is StoredTickerEntry =>
        Boolean(
          entry &&
            typeof entry === 'object' &&
            typeof entry.dateKey === 'string' &&
            typeof entry.fetchedAt === 'number' &&
            entry.fetchedAt > cutoff &&
            entry.data &&
            typeof entry.data === 'object'
        )
    );
  } catch {
    return [];
  }
}

function saveTickerHistory(entries: StoredTickerEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    const cutoff = Date.now() - TICKER_RETENTION_MS;
    const pruned = entries
      .filter((e) => e.fetchedAt > cutoff)
      .sort((a, b) => b.fetchedAt - a.fetchedAt)
      .slice(0, 3);
    window.localStorage.setItem(TICKER_STORAGE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function collectBrandsFromDataset(data: TickerDataset): string[] {
  return [
    ...data.looting,
    ...data.fair,
    ...data.same,
    ...data.indianAlternatives,
  ]
    .map((item) => item.brand.trim())
    .filter(Boolean);
}

interface TickerRowProps {
  badgeText: string;
  badgeClass: string;
  barClass: string;
  fadeClass: string;
  dotClass: string;
  brandClass: string;
  direction: TickerDirection;
  durationSeconds: number;
  items: TickerItem[];
  status: 'loading' | 'ready' | 'error';
}

function TickerRow({
  badgeText,
  badgeClass,
  barClass,
  fadeClass,
  dotClass,
  brandClass,
  direction,
  durationSeconds,
  items,
  status,
}: TickerRowProps) {
  const animationClass =
    direction === 'left-to-right'
      ? 'animate-gt-marquee-right'
      : 'animate-gt-marquee-left';

  const renderItems = (prefix: string, ariaHidden?: boolean) => (
    <div
      className="flex shrink-0 items-center"
      aria-hidden={ariaHidden || undefined}
    >
      {items.map((item) => {
        const companyUrl = resolveCompanyUrl(item);
        return (
          <span
            key={`${prefix}-${item.brand}`}
            className="inline-flex shrink-0 items-center whitespace-nowrap px-4 text-xs font-medium text-white/95 sm:text-sm"
          >
            {companyUrl ? (
              <a
                href={companyUrl}
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={ariaHidden ? -1 : undefined}
                title={`Visit ${item.brand}`}
                className="inline-flex items-center gap-1 rounded px-1 py-0.5 transition hover:bg-white/15 hover:underline focus-visible:outline-2 focus-visible:outline-white"
              >
                <strong className={`font-extrabold ${brandClass}`}>{item.brand}</strong>
                <ExternalLink className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
                <span className="ml-1 text-white/85">— {item.note}</span>
              </a>
            ) : (
              <span className="inline-flex items-center gap-1 px-1 py-0.5">
                <strong className={`font-extrabold ${brandClass}`}>{item.brand}</strong>
                <span className="ml-1 text-white/85">— {item.note}</span>
              </span>
            )}
            <span className={`ml-4 text-sm ${dotClass}`} aria-hidden="true">
              •
            </span>
          </span>
        );
      })}
    </div>
  );

  return (
    <div className="gt-ticker-row relative pt-3">
      {/* Uniform-size, high-contrast floating in-border label */}
      <span
        className={`absolute left-3.5 top-0 z-20 inline-flex h-6 w-40 items-center justify-center rounded-full border-2 border-[var(--gt-bg)] px-2 text-center text-[11px] font-black uppercase leading-none tracking-wide shadow-md sm:w-44 sm:text-xs ${badgeClass}`}
      >
        {badgeText}
      </span>

      {/* Full-width seamless rolling marquee bar */}
      <div
        className={`relative flex h-12 w-full items-center overflow-hidden rounded-xl border-2 pt-1.5 shadow-sm ${barClass}`}
      >
        {/* Soft left-edge fade */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r ${fadeClass} to-transparent`}
        />

        {status === 'loading' ? (
          <div className="flex w-full items-center gap-4 px-5" aria-busy="true">
            <span className="h-3 w-28 animate-pulse rounded-full bg-white/20" />
            <span className="h-3 w-44 animate-pulse rounded-full bg-white/15" />
            <span className="hidden h-3 w-36 animate-pulse rounded-full bg-white/20 sm:inline-block" />
            <span className="hidden h-3 w-52 animate-pulse rounded-full bg-white/15 md:inline-block" />
          </div>
        ) : items.length === 0 ? (
          <p className="px-5 text-xs font-semibold text-white/85 sm:text-sm">
            Not Found — Live brand watch data unavailable right now.
          </p>
        ) : (
          <div
            className={`gt-ticker-track flex w-max items-center ${animationClass}`}
            style={{
              animationDuration: `${Math.max(10, durationSeconds * TICKER_SPEED_MULTIPLIER)}s`,
            }}
          >
            {renderItems('a')}
            {renderItems('b', true)}
          </div>
        )}

        {/* Soft right-edge fade */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l ${fadeClass} to-transparent`}
        />
      </div>
    </div>
  );
}

export function BrandQualityTicker() {
  const [looting, setLooting] = useState<TickerItem[]>([]);
  const [fair, setFair] = useState<TickerItem[]>([]);
  const [same, setSame] = useState<TickerItem[]>([]);
  const [indianAlternatives, setIndianAlternatives] = useState<TickerItem[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retryNonce, setRetryNonce] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    const todayKey = getLocalDateKey();
    const history = loadTickerHistory();
    const todayEntry = history.find((entry) => entry.dateKey === todayKey);

    if (retryNonce === 0 && todayEntry) {
      const hasAny =
        (todayEntry.data.looting?.length ?? 0) > 0 ||
        (todayEntry.data.fair?.length ?? 0) > 0 ||
        (todayEntry.data.same?.length ?? 0) > 0 ||
        (todayEntry.data.indianAlternatives?.length ?? 0) > 0;
      if (hasAny) {
        setLooting(todayEntry.data.looting ?? []);
        setFair(todayEntry.data.fair ?? []);
        setSame(todayEntry.data.same ?? []);
        setIndianAlternatives(todayEntry.data.indianAlternatives ?? []);
        setStatus('ready');
        return;
      }
    }

    // Collect brands from previous stored days (up to 3 days) so Gemini picks fresh ones today
    const excludeBrands = Array.from(
      new Set(
        history.flatMap((entry) => collectBrandsFromDataset(entry.data))
      )
    ).slice(0, 60);

    (async () => {
      try {
        const res = await fetch('/api/tickers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dateKey: todayKey,
            excludeBrands,
          }),
        });
        if (!res.ok) {
          if (!cancelled) setStatus('error');
          return;
        }
        const fresh = (await res.json()) as TickerDataset;
        if (cancelled) return;

        const cleanData: TickerDataset = {
          dateKey: todayKey,
          fetchedAt: Date.now(),
          looting: Array.isArray(fresh.looting) ? fresh.looting : [],
          fair: Array.isArray(fresh.fair) ? fresh.fair : [],
          same: Array.isArray(fresh.same) ? fresh.same : [],
          indianAlternatives: Array.isArray(fresh.indianAlternatives)
            ? fresh.indianAlternatives
            : [],
        };

        const hasAny =
          cleanData.looting.length > 0 ||
          cleanData.fair.length > 0 ||
          cleanData.same.length > 0 ||
          cleanData.indianAlternatives.length > 0;

        setLooting(cleanData.looting);
        setFair(cleanData.fair);
        setSame(cleanData.same);
        setIndianAlternatives(cleanData.indianAlternatives);

        if (!hasAny) {
          setStatus('error');
          return;
        }

        setStatus('ready');

        const nextHistory: StoredTickerEntry[] = [
          { dateKey: todayKey, fetchedAt: cleanData.fetchedAt, data: cleanData },
          ...history.filter((entry) => entry.dateKey !== todayKey),
        ];
        saveTickerHistory(nextHistory);
      } catch {
        if (!cancelled) setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [retryNonce]);

  const anyEmpty =
    status === 'error' ||
    (status === 'ready' &&
      (looting.length === 0 ||
        fair.length === 0 ||
        same.length === 0 ||
        indianAlternatives.length === 0));

  return (
    <section
      className={`no-print mt-8 space-y-2.5 overflow-hidden ${
        isPaused ? 'gt-ticker-paused' : ''
      }`}
      aria-label="Global brand quality watch tickers"
    >
      <TickerRow
        badgeText="🔴 Overpriced Gap"
        badgeClass="bg-rose-600 text-white"
        barClass="border-rose-500/80 bg-rose-950"
        fadeClass="from-rose-950"
        dotClass="text-rose-300"
        brandClass="text-rose-200"
        direction={TICKER_DIRECTION}
        durationSeconds={TICKER_SPEED_SECONDS.looting}
        items={looting}
        status={status}
      />

      <TickerRow
        badgeText="🟠 Value-Tuned"
        badgeClass="bg-amber-400 text-slate-950"
        barClass="border-amber-400/80 bg-amber-950"
        fadeClass="from-amber-950"
        dotClass="text-amber-300"
        brandClass="text-amber-200"
        direction={TICKER_DIRECTION}
        durationSeconds={TICKER_SPEED_SECONDS.fair}
        items={fair}
        status={status}
      />

      <TickerRow
        badgeText="🟢 Global Parity"
        badgeClass="bg-emerald-600 text-white"
        barClass="border-emerald-500/80 bg-emerald-950"
        fadeClass="from-emerald-950"
        dotClass="text-emerald-300"
        brandClass="text-emerald-200"
        direction={TICKER_DIRECTION}
        durationSeconds={TICKER_SPEED_SECONDS.same}
        items={same}
        status={status}
      />

      <TickerRow
        badgeText="🇮🇳 Indian Gems"
        badgeClass="bg-teal-600 text-white"
        barClass="border-teal-400/80 bg-teal-950"
        fadeClass="from-teal-950"
        dotClass="text-teal-300"
        brandClass="text-amber-200"
        direction={TICKER_DIRECTION}
        durationSeconds={TICKER_SPEED_SECONDS.indianAlternatives}
        items={indianAlternatives}
        status={status}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
        <p className="gt-text-muted text-xs leading-snug">
          Hover any bar to pause · click any company to explore.
        </p>
        <div className="flex items-center gap-2">
          {anyEmpty && (
            <button
              type="button"
              onClick={() => setRetryNonce((n) => n + 1)}
              className="gt-btn-outline inline-flex min-h-[2.25rem] shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold shadow-2xs transition"
            >
              Retry
            </button>
          )}
          <button
            type="button"
            aria-pressed={isPaused}
            onClick={() => setIsPaused((prev) => !prev)}
            className="gt-btn-outline inline-flex min-h-[2.25rem] shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold shadow-2xs transition"
          >
            {isPaused ? (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Resume Motion
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause Motion
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}

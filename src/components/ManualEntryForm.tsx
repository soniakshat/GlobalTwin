'use client';

import {
  Barcode,
  ChevronDown,
  ChevronUp,
  IndianRupee,
  ScanLine,
} from 'lucide-react';
import { useState } from 'react';
import { SELECTABLE_CATEGORIES, getCategoryMeta } from '@/lib/categories';
import type { ProductCategory, SearchInputMode } from '@/types/global-twin';

export type CategorySelection = 'auto' | ProductCategory;

export interface ManualFormState {
  category: CategorySelection;
  targetMarket: string;
  brand: string;
  productName: string;
  skuOrBarcode: string;
  mrpInr: string;
  ingredientsText: string;
}

const COMPARE_MARKETS = [
  { value: 'auto', label: '🌐 Auto (Best Global Market)' },
  { value: 'CA', label: '🇨🇦 Canada (CAD)' },
  { value: 'UK', label: '🇬🇧 United Kingdom (GBP)' },
  { value: 'DE', label: '🇩🇪 Germany (EUR)' },
  { value: 'FR', label: '🇫🇷 France (EUR)' },
  { value: 'JP', label: '🇯🇵 Japan (JPY)' },
  { value: 'AU', label: '🇦🇺 Australia (AUD)' },
  { value: 'US', label: '🇺🇸 United States (USD)' },
  { value: 'KR', label: '🇰🇷 South Korea (KRW)' },
  { value: 'SG', label: '🇸🇬 Singapore (SGD)' },
];

const CATEGORY_EMOJI: Record<string, string> = {
  packaged_food: '🍿',
  apparel: '👕',
  electronics: '📱',
  skincare: '🧴',
};

interface ManualEntryFormProps {
  mode: SearchInputMode;
  value: ManualFormState;
  onChange: (next: ManualFormState) => void;
  onOpenScanner: () => void;
}

export function ManualEntryForm({
  mode,
  value,
  onChange,
  onOpenScanner,
}: ManualEntryFormProps) {
  const [showOverrides, setShowOverrides] = useState(false);
  const meta =
    value.category === 'auto'
      ? {
          placeholderBrand: 'Enter brand name',
          placeholderProduct: 'Enter product name, model, or pack size',
          placeholderBarcode: 'Enter barcode or SKU',
          placeholderMrp: 'Enter MRP in INR',
          ingredientsLabel: 'Ingredients / GSM / Specs',
          ingredientsPlaceholder:
            'Optional: ingredients, fabric GSM/blend, or hardware specs...',
        }
      : getCategoryMeta(value.category);

  const update = (patch: Partial<ManualFormState>) => {
    onChange({ ...value, ...patch });
  };

  const fieldsBlock = (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="gt-brand-input"
            className="gt-text-2 mb-1.5 block text-xs font-bold"
          >
            Brand Name {mode === 'manual' && <span className="text-[var(--gt-overpriced-text)]">*</span>}
          </label>
          <input
            id="gt-brand-input"
            type="text"
            value={value.brand}
            onChange={(e) => update({ brand: e.target.value })}
            placeholder={meta.placeholderBrand}
            className="gt-input min-h-[2.75rem] w-full rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>
        <div>
          <label
            htmlFor="gt-mrp-input"
            className="gt-text-2 mb-1.5 block text-xs font-bold"
          >
            Indian Price / MRP (INR)
          </label>
          <div className="relative">
            <IndianRupee className="gt-text-muted pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
            <input
              id="gt-mrp-input"
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={value.mrpInr}
              onChange={(e) => update({ mrpInr: e.target.value })}
              placeholder={meta.placeholderMrp}
              className="gt-input min-h-[2.75rem] w-full rounded-xl py-2.5 pl-9 pr-3 text-sm"
            />
          </div>
        </div>
      </div>

      <div>
        <label
          htmlFor="gt-product-input"
          className="gt-text-2 mb-1.5 block text-xs font-bold"
        >
          Product Name / Model / Size{' '}
          {mode === 'manual' && <span className="text-[var(--gt-overpriced-text)]">*</span>}
        </label>
        <input
          id="gt-product-input"
          type="text"
          value={value.productName}
          onChange={(e) => update({ productName: e.target.value })}
          placeholder={meta.placeholderProduct}
          className="gt-input min-h-[2.75rem] w-full rounded-xl px-3.5 py-2.5 text-sm"
        />
      </div>

      <div>
        <label
          htmlFor="gt-ingredients-input"
          className="gt-text-2 mb-1.5 block text-xs font-bold"
        >
          {meta.ingredientsLabel}{' '}
          <span className="gt-text-muted font-normal">(optional)</span>
        </label>
        <textarea
          id="gt-ingredients-input"
          rows={2}
          value={value.ingredientsText}
          onChange={(e) => update({ ingredientsText: e.target.value })}
          placeholder={meta.ingredientsPlaceholder}
          className="gt-input w-full resize-none rounded-xl px-3.5 py-2.5 text-sm"
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Auto-Detect + Optional Manual Category Override */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
          <span className="gt-text-2 text-xs font-bold uppercase tracking-wide">
            Product Type
          </span>
          <span className="text-xs font-semibold text-[var(--gt-parity-text)]">
            {value.category === 'auto'
              ? 'Auto-identifies from photo, link, or name'
              : 'Manual override active'}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => update({ category: 'auto' })}
            className={`inline-flex min-h-[2.4rem] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition sm:text-sm ${
              value.category === 'auto' ? 'gt-btn-accent shadow-xs' : 'gt-btn-outline'
            }`}
          >
            <span aria-hidden="true">✨</span>
            Auto-Detect
          </button>
          {SELECTABLE_CATEGORIES.map((cat) => {
            const active = value.category === cat.id;
            const emoji = CATEGORY_EMOJI[cat.id] ?? '📦';
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => update({ category: cat.id })}
                className={`inline-flex min-h-[2.4rem] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
                  active ? 'gt-btn-active shadow-xs' : 'gt-btn-outline'
                }`}
              >
                <span aria-hidden="true">{emoji}</span>
                {cat.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compare Market Selector */}
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1">
          <label
            htmlFor="gt-market-select"
            className="gt-text-2 text-xs font-bold uppercase tracking-wide"
          >
            Compare Market
          </label>
          <span className="text-xs font-semibold text-[var(--gt-parity-text)]">
            {value.targetMarket === 'auto'
              ? 'Picks brand’s home / best market'
              : `Comparing vs ${value.targetMarket}`}
          </span>
        </div>
        <select
          id="gt-market-select"
          value={value.targetMarket}
          onChange={(e) => update({ targetMarket: e.target.value })}
          className="gt-input min-h-[2.75rem] w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold"
        >
          {COMPARE_MARKETS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      {/* Barcode Mode */}
      {mode === 'barcode' && (
        <div>
          <label
            htmlFor="gt-barcode-input"
            className="gt-text-2 mb-1.5 block text-xs font-bold uppercase tracking-wide"
          >
            Barcode / Clothing Tag SKU / Model No.
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Barcode className="gt-text-muted pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
              <input
                id="gt-barcode-input"
                type="text"
                inputMode="text"
                value={value.skuOrBarcode}
                onChange={(e) => update({ skuOrBarcode: e.target.value })}
                placeholder={meta.placeholderBarcode}
                className="gt-input min-h-[2.75rem] w-full rounded-xl py-2.5 pl-9 pr-3 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={onOpenScanner}
              className="gt-btn-accent inline-flex min-h-[2.75rem] shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-bold transition"
            >
              <ScanLine className="h-4 w-4" />
              Scan Camera
            </button>
          </div>
          <p className="gt-text-muted mt-1.5 text-xs">
            Supports QR codes, EAN-13, UPC-A, clothing article tags, and electronics model numbers.
          </p>
        </div>
      )}

      {/* Manual Search Mode */}
      {mode === 'manual' ? (
        <div className="gt-tone-parity rounded-2xl border p-3.5">
          {fieldsBlock}
        </div>
      ) : (
        <div className="gt-surface-2 rounded-2xl border">
          <button
            type="button"
            onClick={() => setShowOverrides((prev) => !prev)}
            aria-expanded={showOverrides}
            className="gt-text flex min-h-[2.75rem] w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold"
          >
            <span>Optional Overrides (Brand, MRP ₹, GSM / Ingredients)</span>
            {showOverrides ? (
              <ChevronUp className="gt-text-muted h-4 w-4" />
            ) : (
              <ChevronDown className="gt-text-muted h-4 w-4" />
            )}
          </button>
          {showOverrides && (
            <div className="gt-border border-t px-4 pb-4 pt-3">
              {fieldsBlock}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

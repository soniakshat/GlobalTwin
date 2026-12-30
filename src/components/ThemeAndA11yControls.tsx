'use client';

import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

export type ThemeMode = 'light' | 'auto' | 'dark';

const THEME_STORAGE_KEY = 'gt_theme_v1';
const TEXT_SCALE_STORAGE_KEY = 'gt_text_scale_v1';

function applyTheme(mode: ThemeMode) {
  if (typeof window === 'undefined') return;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldBeDark = mode === 'dark' || (mode === 'auto' && prefersDark);
  document.documentElement.classList.toggle('dark', shouldBeDark);
}

function applyTextScale(isLarge: boolean) {
  if (typeof window === 'undefined') return;
  document.documentElement.classList.toggle('gt-text-lg', isLarge);
}

export function ThemeAndA11yControls() {
  const [theme, setTheme] = useState<ThemeMode>('auto');
  const [largeText, setLargeText] = useState(false);

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      const initialTheme: ThemeMode =
        savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'auto'
          ? savedTheme
          : 'auto';
      setTheme(initialTheme);
      applyTheme(initialTheme);

      const savedScale = window.localStorage.getItem(TEXT_SCALE_STORAGE_KEY);
      const initialLarge = savedScale === 'lg';
      setLargeText(initialLarge);
      applyTextScale(initialLarge);
    } catch {
      applyTheme('auto');
    }
  }, []);

  useEffect(() => {
    if (theme !== 'auto') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('auto');
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [theme]);

  const handleSelectTheme = (next: ThemeMode) => {
    setTheme(next);
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleTextSize = () => {
    const next = !largeText;
    setLargeText(next);
    applyTextScale(next);
    try {
      window.localStorage.setItem(TEXT_SCALE_STORAGE_KEY, next ? 'lg' : 'base');
    } catch {
      // Ignore storage errors
    }
  };

  const options: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'auto', label: 'Auto', icon: Monitor },
    { id: 'dark', label: 'Dark', icon: Moon },
  ];

  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      {/* 3-Way Theme Switcher: Light / Auto / Dark */}
      <div
        role="radiogroup"
        aria-label="Color theme"
        className="gt-surface inline-flex items-center rounded-xl border p-1 shadow-xs"
      >
        {options.map(({ id, label, icon: Icon }) => {
          const active = theme === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${label} theme`}
              onClick={() => handleSelectTheme(id)}
              className={`inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition ${
                active
                  ? 'gt-btn-accent shadow-xs'
                  : 'gt-text-2 hover:bg-[var(--gt-surface-2)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Accessible Text Size Toggle (A / A+) */}
      <button
        type="button"
        aria-pressed={largeText}
        aria-label={largeText ? 'Use standard text size' : 'Use larger text size'}
        title="Toggle larger readable text"
        onClick={handleToggleTextSize}
        className={`inline-flex min-h-[2.25rem] items-center gap-1 rounded-xl px-3 text-xs font-extrabold shadow-xs transition ${
          largeText ? 'gt-btn-accent' : 'gt-btn-outline'
        }`}
      >
        <span>{largeText ? 'A+' : 'A'}</span>
        <span className="sr-only">
          {largeText ? 'Large text enabled' : 'Standard text size'}
        </span>
      </button>
    </div>
  );
}

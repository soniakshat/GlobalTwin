# How to Configure Global Twin

Global Twin uses **live data with zero hardcoded fallback datasets**. You need a free **Google Gemini API key** for product extraction, comparison analysis, daily tickers, and daily discovery.

Live FX (**Frankfurter** → **Open Exchange Rates**), barcode/nutrition lookups (**Open Food Facts**, **Open Beauty Facts**, **Open Prices**), **World Bank PPP**, and **Wikidata** work automatically with **no API key**.

---

## Part 1: Get a Free Gemini API Key (~2 Minutes)

1. Open **Google AI Studio API Keys**:  
   [https://aistudio.google.com/apikey](https://aistudio.google.com/apikey)
2. Sign in with your Google account and accept the terms if prompted.
3. Click **"Create API key"**.
4. Copy the generated key (`AIza...`).

> **Security:** Keep your key strictly private. Never commit `.env.local`, share screenshots containing it, or expose it in client-side (`NEXT_PUBLIC_*`) variables.

---

## Part 2: Create `.env.local`

Copy `.env.example` to `.env.local` in the project root:

**macOS / Linux:**
```bash
cp .env.example .env.local
```

**Windows (PowerShell):**
```powershell
Copy-Item .env.example .env.local
```

Open `.env.local` and set your key (no quotes or trailing spaces):

```env
GEMINI_API_KEY=AIzaSyYourActualKeyHere

# Optional: override the default Gemini model
# GEMINI_MODEL=gemini-3.5-flash-lite
```

Restart the dev server after changing `.env.local`:

```bash
npm run dev
```

---

## Part 3: Verify Configuration

1. Open [http://localhost:3000](http://localhost:3000).
2. Confirm the **Daily Discovery** cards and the **4 rolling tickers** load live data (instead of showing `Not Found` with a **Retry** button).
3. Test an analysis in the **Link**, **Photo** (Take Photo / Upload / Paste with `Cmd/Ctrl+V`), **Barcode**, or **Search** tab:
   - Standardized products (e.g., `Maggi 2-Minute Noodles`, `Under Armour UA Tech 2.0`) should return a full 6-step comparison report.
   - Products with no verified ingredient/material/spec data should honestly show **`No Comparison Found`** (never fabricated values).

---

## Part 4: Mobile Camera & Local HTTPS (`npm run dev:https`)

Modern mobile browsers block camera access (`getUserMedia` used by `html5-qrcode`) on plain `http://` local network IPs (like `http://192.168.1.x:3000`).

To scan barcodes from your phone over Wi-Fi:

```bash
npm run dev:https
```

This runs [scripts/dev-https.mjs](./scripts/dev-https.mjs) using local certificates stored in `/certs/` (already ignored by `.gitignore`). Accept the self-signed certificate warning on your phone when opening the printed `https://<your-lan-ip>:3000` URL.

*(On desktop `http://localhost:3000`, browsers treat `localhost` as a secure context, so regular `npm run dev` supports the camera directly.)*

---

## Part 5: Customizing the Rolling Tickers

Edit the exported constants at the top of [src/components/BrandQualityTicker.tsx](./src/components/BrandQualityTicker.tsx):

```ts
export const TICKER_DIRECTION: TickerDirection = 'right-to-left'; // or 'left-to-right'
export const TICKER_SPEED_MULTIPLIER = 1; // lower = faster (e.g. 0.7), higher = slower (e.g. 1.4)
export const TICKER_SPEED_SECONDS = {
  looting: 68,
  fair: 64,
  same: 70,
  indianAlternatives: 66,
} as const;
```

---

## Part 6: Optional Extras

### 1. Additional Live Retail Search Providers
Global Twin already uses keyless live web search + FOSS APIs. Optionally add one of these to `.env.local` for richer retail shopping results:

```env
# Option A: SerpAPI (Google Shopping) — https://serpapi.com/
SERPAPI_API_KEY=

# Option B: Brave Search API — https://brave.com/search/api/
BRAVE_SEARCH_API_KEY=
```

### 2. Persistent Cache (Supabase / Postgres)
By default, repeat analyses are cached in a bounded in-memory LRU cache (`src/lib/cache/repository.ts`, max 500 entries). To persist across server restarts:
1. Run the SQL `CREATE TABLE global_twin_comparisons ...` snippet in `src/lib/cache/repository.ts` inside your Supabase SQL Editor.
2. Run `npm install @supabase/supabase-js`.
3. Add to `.env.local`:
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   ```
4. Uncomment `SupabaseComparisonRepository` in `src/lib/cache/repository.ts` and return it from `getCacheRepository()`.

### 3. Production Hosting (Vercel / Netlify)
Add `GEMINI_API_KEY` (and any optional keys above) under **Settings → Environment Variables** in your hosting provider, then trigger a redeploy.

---

## Troubleshooting

| Symptom | Cause & Fix |
| --- | --- |
| `GEMINI_API_KEY is not configured` | Ensure the file is named exactly `.env.local` next to `package.json`, has no quotes around the key, and restart `npm run dev`. |
| `Gemini HTTP 400` or `403` | Verify the full `AIza...` key is valid and not revoked in Google AI Studio. |
| `Gemini HTTP 429` (Rate limited) | Free-tier requests-per-minute quota hit. Wait ~60 seconds and retry. *(Note: do not enable paid Google Search grounding on a free-tier key.)* |
| `Gemini HTTP 503` (Service unavailable) | Transient upstream overload; retry in a few seconds. |
| `HTTP 422` (`blocked automated page access`) | Retailers like H&M block automated fetches on opaque ID-only URLs. Click **Switch to Photo / Screenshot** and upload or paste (`Cmd/Ctrl+V`) a screenshot of the product page. |
| `No Comparison Found` | Global Twin found insufficient verified ingredients, fabric blend %, or specs on both sides to judge quality honestly. Upload/paste a label or composition screenshot to compare accurately. |
| Tickers / Discovery show `Not Found` | Check internet connectivity and `GEMINI_API_KEY`, then click **Retry**. |
| Camera unavailable on phone over Wi-Fi | Use `npm run dev:https` instead of `npm run dev` so `html5-qrcode` runs in a secure HTTPS context. |

---

## Privacy & `.env.local` Hygiene

- `.env.local` is ignored by `.gitignore` (along with `.env`, `.env.*`, `.env*.local`, and `/certs/`).
- Only server-side API routes read `GEMINI_API_KEY` and other secrets; they are never bundled into browser JavaScript.
- Rotate your key immediately in Google AI Studio if it is ever accidentally shared or committed.

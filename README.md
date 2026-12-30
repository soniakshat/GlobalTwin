# Global Twin

**Global Twin** is a consumer-ready Next.js (App Router) + TypeScript + Tailwind CSS v4 Progressive Web App (PWA) that compares products sold in **India** against their **global counterparts** (`US`, `CA`, `UK`, `DE`, `FR`, `EU`, `JP`, `AU`, `SG`, `KR`, `CH`) — bidirectionally.

It compares **full ingredients, fabric blends/GSM, hardware specs, country of origin, tax-adjusted prices, and minimum-wage affordability**, flags why differences exist and what India is doing to close the gap, and surfaces **Indian brands and micro-brands** offering equal or better quality at the same or lower price.

> **Setup required:** Live analysis uses **Google Gemini AI** with **no hardcoded fallback datasets**. Read **[HOW_TO_CONFIGURE.md](./HOW_TO_CONFIGURE.md)** for a 2-minute setup guide.

---

## Key Features

- **Bidirectional India ↔ Global Analysis**
  - Paste or scan either an Indian product or a foreign product (`US`, `CA`, `UK`, `DE`, `FR`, `EU`, `JP`, `AU`, `SG`, `KR`, `CH`) and Global Twin resolves the counterpart on the other side.
  - Follows a clear 3-tier match hierarchy surfaced in plain English: **Same Product**, **Similar Product**, or **Different Product (Similar Quality)**.

- **4 Input Modes (Prioritized Link → Photo → Barcode → Search)**
  1. **Universal Product Link:** Works with **any brand or store worldwide** (Amazon, Walmart, Target, Flipkart, Myntra, Blinkit, Nykaa, Zepto, BigBasket, Ajio, Croma, Nike, Under Armour, D2C Shopify stores, and more). Includes SSRF protection, safe redirect handling, locale/TLD region detection, tracking-parameter stripping, recursive JSON-LD (`@graph` / `ProductGroup`) parsing, and a **1-click Switch to Photo / Screenshot** fallback when a retailer blocks automated fetching.
  2. **Photo / Screenshot:** **Take Photo** (mobile rear camera), **Upload / Drag-and-Drop**, or **Paste** (`Paste` button or `Cmd/Ctrl+V`) product photos, ingredient labels, clothing wash-care tags, or webpage screenshots.
  3. **Live Camera Barcode & QR Scanner:** In-browser scanning via `html5-qrcode` (use `npm run dev:https` for mobile camera access on a local Wi-Fi network).
  4. **Manual Search:** Search by brand and product name when a link, photo, or barcode isn't available.

- **Mandatory Category-Specific Comparisons**
  - **FMCG / Packaged Food:** Always compares `Top Ingredients` (full ordered list), `Cooking Oil / Fat Base` (automatically extracted even if only one side lists it), `Sugar / 100g`, `Sodium / 100g`, `Country of Origin`, plus saturated fat, protein, Nutri-Score, and NOVA when available.
  - **Textiles / Apparel:** Always compares `Fabric Blend (Cotton / Fiber %)`, `Country of Origin`, `Fabric GSM (Weight)`, and `Material Spec List`.
  - **Skincare:** Always compares `Top INCI Ingredients` (full list), `Key Actives`, `Fragrance / Sensitizers`, and `Country of Origin`.
  - **Electronics:** Always compares `Chipset / SoC`, `RAM / Storage`, `Body / Build Material`, `Battery / Charging`, and `Country of Origin`.
  - **Human-Friendly Semantic Normalization:** Recognizes regional phrasing equivalents (`Palmolein` / `Palmonil` = `Palm Oil`, `Acidity Regulator (Phosphoric Acid)` = `Phosphoric Acid`, `Colour (150d)` = `Caramel Color`, `Iodised Salt` = `Salt`, `Spandex` = `Elastane`) while keeping nutritionally distinct items separate (`Sugar` vs. `High Fructose Corn Syrup`).

- **Strict Zero-Fallback Accuracy Policy**
  - **No hardcoded sample catalogs, ticker lists, discovery grids, or FX rates.**
  - Missing fields display **`Not Found`** instead of blank space or invented defaults.
  - Unverified `countryOfOrigin` stays `null` (never assumed to be `"India"` or the store region).
  - If verified ingredient/material/spec data is missing for both markets (including price-only matches), Global Twin renders a clean **No Comparison Found** view instead of empty comparison tables or fake ratings.
  - Standard AI-generated accuracy disclaimer included on every page and report.

- **5-Level Comparison Spectrum & Logical 6-Step Report**
  - **5 Levels:** `Better in India`, `Global Parity`, `Value-Tuned`, `Regional Difference`, and `Overpriced Gap`.
  - **Linear 6-Step Flow:** (1) Products with verified source links, (2) Verdict & 5-level spectrum, (3) Tax-adjusted price & minimum-wage affordability (`My Wage` editor + World Bank PPP context), (4) Quality, full ingredients/materials, highlighted key differences & breakdown table, (5) Why it differs & what India is doing (Quality, Price, Affordability + tentative parity year), and (6) Better Indian alternatives with verified store links (exact product page → store search query → no link).
  - Collapsible sections, sticky filter/quick-nav bar, **Share Summary**, and **Card View** toggle.

- **Dynamic Daily Discovery & Brand Quality Tickers**
  - Daily non-repeating **Indian Brands & Micro-Brands Discovery** grid (3-day `localStorage` rotation, category & search filters).
  - **4 Full-Width Rolling Brand Tickers** (`Overpriced Gap`, `Value-Tuned`, `Global Parity`, `Indian Gems`) with configurable direction & speed, pause/resume toggle, and verified official company website links.

- **Live FOSS & AI Data Pipeline**
  - **Gemini AI** (`gemini-3.5-flash-lite` default, configurable via `GEMINI_MODEL`).
  - **Open Food Facts / Open Beauty Facts / Open Prices** (queried first with freshness checks on both India and scanned foreign FMCG items).
  - **Frankfurter FX** primary live exchange rates with automatic **Open Exchange Rates** (`open.er-api.com`) failover.
  - **World Bank PPP** context & **Wikidata `P856`** official website lookup.
  - Keyless **Bing RSS** live web search with bounded caching and strict relevance filtering.

- **Theme, Accessibility & Security**
  - Bespoke **Light / Auto / Dark** palettes (no blind color inversion) + fluid `clamp()` typography + **`A / A+`** text scaling.
  - Skip-to-content link, ARIA live regions, keyboard focus rings, and `prefers-reduced-motion` support via Pause/Resume motion toggle.
  - Hardened with per-IP sliding-window rate limiting, MIME & 8 MB image caps, SSRF-safe redirect checks, CSP & security headers, and `<untrusted_data>` prompt-injection boundaries.

---

## Quick Start

```bash
npm install
cp .env.example .env.local
# Add your GEMINI_API_KEY inside .env.local
npm run dev
```

Open **http://localhost:3000**.

For mobile camera barcode scanning over local Wi-Fi (browsers require HTTPS on LAN IPs):

```bash
npm run dev:https
```

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start local development server (`http://localhost:3000`) |
| `npm run dev:https` | Start local HTTPS dev server for mobile camera/barcode scanning |
| `npm run typecheck` | Run TypeScript strict type checking (`tsc --noEmit`) |
| `npm run build` | Build production Next.js bundle |
| `npm run start` | Start production server |
| `npm run lint` | Run Next.js ESLint checks |
| `npm run test:search` | Run search smoke tests (`scripts/test-search-all.mjs`) |

---

## Folder Structure

```text
├── HOW_TO_CONFIGURE.md            # Gemini API, local HTTPS, tickers & optional keys
├── .env.example                   # Template for environment variables
├── .gitignore                     # Ignores .env*, local certs, builds, logs & caches
├── next.config.ts                 # Security headers & CSP
├── public/
│   ├── icons/                     # PWA icons
│   └── sw.js                      # Service worker (stale-while-revalidate static assets)
├── scripts/
│   ├── dev-https.mjs              # Local HTTPS wrapper for mobile LAN camera access
│   └── test-search-all.mjs        # Multi-category search verification script
└── src/
    ├── app/
    │   ├── api/
    │   │   ├── analyze/route.ts   # Main bidirectional analysis pipeline
    │   │   ├── discover/route.ts  # Daily fresh Indian brands & micro-brands
    │   │   └── tickers/route.ts   # Daily fresh rolling ticker datasets
    │   ├── manifest.ts            # PWA web app manifest
    │   ├── globals.css            # Dual Light/Dark semantic palettes & fluid sizing
    │   ├── layout.tsx             # Zero-flash theme script, skip link & metadata
    │   └── page.tsx
    ├── components/
    │   ├── GlobalTwinApp.tsx          # Hero search, 4 input modes, recent scans
    │   ├── CaptureUpload.tsx          # Take Photo, Upload/Drag-and-Drop & Paste image
    │   ├── BarcodeScannerModal.tsx    # Live html5-qrcode camera scanner
    │   ├── ManualEntryForm.tsx        # Auto-detect category & optional hint fields
    │   ├── ComparisonResultCard.tsx   # 6-step report, No Comparison Found view & Share
    │   ├── BrandQualityTicker.tsx     # 4 rolling brand watch bars (configurable speed/dir)
    │   ├── IndianGemsShowcase.tsx     # Daily discovery grid w/ filters & loading states
    │   ├── ThemeAndA11yControls.tsx   # Light/Auto/Dark + A/A+ controls
    │   ├── AmbientBackdrop.tsx        # Theme-aware background gradients
    │   ├── AiDisclaimer.tsx           # Standard AI accuracy notice
    │   └── PwaRegistrar.tsx
    ├── lib/
    │   ├── categories.ts              # Category registry & auto-detection
    │   ├── cache/repository.ts        # Bounded LRU in-memory cache + Supabase template
    │   ├── security/rate-limit.ts     # Sliding-window per-IP rate limiter
    │   └── services/
    │       ├── url-extractor.ts       # Universal store/brand URL parser & SSRF guard
    │       ├── web-search.ts          # Cached Bing RSS + Wikidata official site lookup
    │       ├── open-food-facts.ts     # Open Food/Beauty Facts & Open Prices client
    │       ├── gemini.ts              # Gemini extraction & structured JSON caller
    │       ├── global-search.ts       # Bidirectional IN ↔ Global matching & standards
    │       ├── ingredient-normalizer.ts # Semantic ingredient & oil base normalizer
    │       ├── currency.ts            # Frankfurter → Open ER live FX & tax normalization
    │       ├── min-wage.ts            # 24h-cached min wage & World Bank PPP context
    │       ├── affordability.ts       # Per-hour / per-day min-wage effort comparison
    │       ├── alternatives.ts        # Indian alternatives & strict 3-level link logic
    │       └── comparator.ts          # Mandatory category rows, tie fixes & No Comparison gate
    └── types/
        └── global-twin.ts
```

---

## API Endpoints

### `POST /api/analyze`
Accepts `application/json` or `multipart/form-data` (for photo uploads).

```bash
# Universal product link (auto-detects region, store, brand & category)
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "productUrl": "https://www.underarmour.ca/en-ca/p/shirts_and_tops/mens_ua_tech_2.0_short_sleeve/1326413.html"
  }'

# Manual search (brand + productName)
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "brand": "Maggi",
    "productName": "2-Minute Noodles",
    "category": "packaged_food"
  }'
```

Key response fields: `mode`, `cached`, `scannedSide`, `matchTier`, `overallRating5`, `comparisonUnavailable`, `unavailableReason`, `extracted`, `globalTwin`, `pricing` (`fxSource`: `'frankfurter' | 'open_er' | 'unavailable'`), `wageAffordability`, `ingredientComparison`, `differences[]`, `standardsAndDrivers`, `indiaAlternatives[]`, and `transparencyWarnings[]`.

### `POST /api/tickers`
Returns daily rotating brand watch items (`looting`, `fair`, `same`, `indianAlternatives`) excluding recent `excludeBrands`.

### `POST /api/discover`
Returns daily rotating Indian brands & micro-brands across FMCG, Clothing, Skincare, and Electronics.

---

## Configuration

See **[HOW_TO_CONFIGURE.md](./HOW_TO_CONFIGURE.md)** for:
- Getting a free **Gemini API key** (`gemini-3.5-flash-lite` default).
- Enabling **local HTTPS** for mobile camera barcode scanning.
- Tweaking **ticker direction & scroll speed**.
- Optional **SerpAPI**, **Brave Search**, and **Supabase** cache setup.

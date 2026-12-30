import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { buildCacheKey, getCacheRepository } from '@/lib/cache/repository';
import { checkRateLimit } from '@/lib/security/rate-limit';
import { computeWageAffordability } from '@/lib/services/affordability';
import {
  enrichAlternativesWithLiveLinks,
  findBetterIndiaAlternatives,
} from '@/lib/services/alternatives';
import { buildComparisonVerdict } from '@/lib/services/comparator';
import { normalizePricing } from '@/lib/services/currency';
import {
  extractProductFromImageOrInput,
  GeminiServiceError,
} from '@/lib/services/gemini';
import {
  fetchStandardsAnalysisWithGemini,
  resolveBidirectionalComparison,
} from '@/lib/services/global-search';
import type {
  AnalysisMode,
  CachedMinWageEntry,
  ManualInputPayload,
  ProductCategory,
} from '@/types/global-twin';

function parseClientMinWages(raw: unknown): Record<string, CachedMinWageEntry> | undefined {
  let obj: unknown = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return undefined;
  }
  const out: Record<string, CachedMinWageEntry> = {};
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const e = val as Partial<CachedMinWageEntry>;
    if (
      typeof e.currency === 'string' &&
      typeof e.hourlyLocal === 'number' &&
      Number.isFinite(e.hourlyLocal) &&
      e.hourlyLocal > 0 &&
      typeof e.dailyLocal === 'number' &&
      Number.isFinite(e.dailyLocal) &&
      e.dailyLocal > 0 &&
      e.workdayHours === 8 &&
      typeof e.fetchedAt === 'number' &&
      Number.isFinite(e.fetchedAt) &&
      typeof e.benchmarkLabel === 'string' &&
      typeof e.source === 'string'
    ) {
      out[key] = {
        region: typeof e.region === 'string' ? e.region : key.split(':')[0] || '',
        regionLabel: typeof e.regionLabel === 'string' ? e.regionLabel : '',
        currency: e.currency,
        hourlyLocal: e.hourlyLocal,
        dailyLocal: e.dailyLocal,
        workdayHours: 8,
        benchmarkLabel: e.benchmarkLabel,
        source: e.source,
        fetchedAt: e.fetchedAt,
      };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export const runtime = 'nodejs';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_BASE64_LENGTH = 11_500_000; // ~8 MB binary base64-encoded
const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function normalizeImageMime(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().split(';')[0] ?? '';
  if (!ALLOWED_IMAGE_MIMES.has(cleaned)) return null;
  return cleaned === 'image/jpg' ? 'image/jpeg' : cleaned;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'local';
}

function parseOptionalNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const cleaned = val.replace(/[₹,\s]/g, '');
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseCategory(val: unknown): ProductCategory | undefined {
  if (
    val === 'packaged_food' ||
    val === 'skincare' ||
    val === 'electronics' ||
    val === 'apparel' ||
    val === 'other'
  ) {
    return val;
  }
  // Treat 'auto', '', or unknown values as undefined so auto-detection kicks in
  return undefined;
}

/**
 * POST /api/analyze
 * Supports multipart/form-data OR application/json.
 * Bidirectional India <-> US/UK/EU comparison using live Gemini AI,
 * international URL parsing, and multi-registry barcode lookups.
 */
export async function POST(req: Request) {
  try {
    const rateLimit = checkRateLimit(getClientIp(req));
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please wait a moment and try again.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) },
        }
      );
    }

    const contentType = req.headers.get('content-type') || '';
    let imageBase64: string | null = null;
    let mimeType: string | null = null;
    let fileName: string | null = null;
    let productUrl: string | null = null;
    let bypassCache = false;
    let clientMinWages: Record<string, CachedMinWageEntry> | undefined;
    let manualInput: ManualInputPayload = {};

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const imageField = formData.get('image');
      if (imageField instanceof File && imageField.size > 0) {
        if (imageField.size > MAX_IMAGE_BYTES) {
          return NextResponse.json(
            {
              error:
                'Image is too large (max 8 MB). Please upload a compressed photo.',
            },
            { status: 400 }
          );
        }
        const normalizedMime = normalizeImageMime(imageField.type || 'image/jpeg');
        if (!normalizedMime) {
          return NextResponse.json(
            {
              error:
                'Unsupported image format. Please upload a JPEG, PNG, WebP, or HEIC photo.',
            },
            { status: 400 }
          );
        }
        const buffer = Buffer.from(await imageField.arrayBuffer());
        imageBase64 = buffer.toString('base64');
        mimeType = normalizedMime;
        fileName = imageField.name;
      }

      productUrl = (formData.get('productUrl') as string | null)?.trim() || null;
      bypassCache = formData.get('bypassCache') === 'true';
      clientMinWages = parseClientMinWages(formData.get('clientMinWages'));
      manualInput = {
        brand: (formData.get('brand') as string | null)?.trim() || undefined,
        productName:
          (formData.get('productName') as string | null)?.trim() || undefined,
        skuOrBarcode:
          (formData.get('skuOrBarcode') as string | null)?.trim() || undefined,
        category: parseCategory(formData.get('category')),
        targetMarket:
          (formData.get('targetMarket') as string | null)?.trim() || undefined,
        mrpInr: parseOptionalNumber(formData.get('mrpInr')),
        ingredientsText:
          (formData.get('ingredientsText') as string | null)?.trim() ||
          undefined,
        productUrl: productUrl || undefined,
      };
    } else {
      const body = (await req.json()) as Record<string, unknown>;
      productUrl =
        typeof body.productUrl === 'string' && body.productUrl.trim()
          ? body.productUrl.trim()
          : null;
      bypassCache = body.bypassCache === true;
      clientMinWages = parseClientMinWages(body.clientMinWages);
      imageBase64 =
        typeof body.imageBase64 === 'string' && body.imageBase64.length > 0
          ? body.imageBase64
          : null;
      mimeType = typeof body.mimeType === 'string' ? body.mimeType : null;
      if (imageBase64) {
        if (imageBase64.length > MAX_BASE64_LENGTH) {
          return NextResponse.json(
            {
              error:
                'Image payload is too large (max 8 MB). Please upload a compressed photo.',
            },
            { status: 400 }
          );
        }
        const normalizedMime = normalizeImageMime(mimeType || 'image/jpeg');
        if (!normalizedMime) {
          return NextResponse.json(
            {
              error:
                'Unsupported image format. Please use JPEG, PNG, WebP, or HEIC.',
            },
            { status: 400 }
          );
        }
        mimeType = normalizedMime;
      }
      fileName = typeof body.fileName === 'string' ? body.fileName : null;

      manualInput = {
        brand: typeof body.brand === 'string' ? body.brand.trim() : undefined,
        productName:
          typeof body.productName === 'string'
            ? body.productName.trim()
            : undefined,
        skuOrBarcode:
          typeof body.skuOrBarcode === 'string'
            ? body.skuOrBarcode.trim()
            : undefined,
        category: parseCategory(body.category),
        targetMarket:
          typeof body.targetMarket === 'string' && body.targetMarket.trim()
            ? body.targetMarket.trim()
            : undefined,
        mrpInr: parseOptionalNumber(body.mrpInr),
        ingredientsText:
          typeof body.ingredientsText === 'string'
            ? body.ingredientsText.trim()
            : undefined,
        productUrl: productUrl || undefined,
      };
    }

    const hasAnyInput = Boolean(
      imageBase64 ||
        productUrl ||
        manualInput.brand ||
        manualInput.productName ||
        manualInput.skuOrBarcode
    );

    if (!hasAnyInput) {
      return NextResponse.json(
        {
          error:
            'Please paste a product link, upload a tag/product photo, scan a barcode, or enter a brand and product name.',
        },
        { status: 400 }
      );
    }

    const cache = getCacheRepository();

    // Step A: Live Gemini Extraction (URL / Image / Barcode / Manual) + Auto-Detect Category & Region
    const extraction = await extractProductFromImageOrInput({
      imageBase64,
      mimeType,
      fileName,
      productUrl,
      manualInput,
    });

    if (!extraction.ok) {
      return NextResponse.json(
        { error: extraction.error },
        { status: extraction.httpStatus }
      );
    }

    const baseKey = buildCacheKey(
      extraction.extracted.brand,
      extraction.extracted.skuOrBarcode,
      extraction.extracted.productName
    );
    const targetMarketKey =
      manualInput.targetMarket?.trim().toUpperCase() || 'AUTO';
    const cacheKey = `${baseKey}::${extraction.extracted.sourceRegion ?? 'IN'}::${targetMarketKey}::${
      extraction.extracted.mrpInr ?? 'nomrp'
    }`;

    if (!bypassCache && !productUrl) {
      const cachedHit = await cache.get(cacheKey);
      if (cachedHit) {
        return NextResponse.json({
          ...cachedHit,
          cached: true,
        });
      }
    }

    // Step B: Bidirectional Resolution (India <-> Dynamic Global Market) + Open Prices + Indian MRP fetch
    const resolution = await resolveBidirectionalComparison(
      extraction.extracted,
      manualInput.targetMarket
    );

    // Step C: Currency & Tax Normalization
    const pricing = await normalizePricing(
      resolution.indiaProduct.mrpInr,
      resolution.globalTwin,
      resolution.indiaProduct.category
    );

    const mode: AnalysisMode =
      resolution.usedLiveProvider &&
      (pricing.fxSource === 'frankfurter' || pricing.fxSource === 'open_er')
        ? 'live'
        : 'hybrid';

    // Step D1: Build Verdict
    const provisional = buildComparisonVerdict({
      id: crypto.randomUUID(),
      cacheKey,
      mode,
      scannedSide: resolution.scannedSide,
      matchTier: resolution.matchTier,
      indiaVariantNotSold: resolution.indiaVariantNotSold,
      isSimilarSubstitute: resolution.isSimilarSubstitute,
      similarityDisclaimer: resolution.similarityDisclaimer,
      extractionSource: extraction.extractionSource,
      extracted: resolution.indiaProduct,
      globalTwin: resolution.globalTwin,
      pricing,
      indiaAlternatives: [],
      standardsAndDrivers: resolution.standardsAndDrivers,
      upstreamWarnings: [...extraction.warnings, ...resolution.warnings],
    });

    // Step D2: Live Wage Affordability (24h cached Gemini wages + World Bank PPP), Standards (if skipped), & Alternatives
    const [wageResult, standardsResult, rawIndiaAlternatives] = await Promise.all([
      computeWageAffordability({
        pricing,
        globalTwin: resolution.globalTwin,
        qualityDelta: provisional.qualityDelta,
        valueVerdict: provisional.valueVerdict,
        clientMinWages,
      }),
      resolution.standardsAndDrivers
        ? Promise.resolve(resolution.standardsAndDrivers)
        : resolution.skippedGemini
          ? fetchStandardsAnalysisWithGemini(
              resolution.indiaProduct,
              resolution.globalTwin
            )
          : Promise.resolve(null),
      resolution.aiAlternatives.length > 0
        ? Promise.resolve(resolution.aiAlternatives)
        : resolution.skippedGemini
          ? findBetterIndiaAlternatives(
              resolution.indiaProduct,
              resolution.globalTwin,
              pricing,
              provisional.qualityDelta,
              provisional.valueVerdict
            )
          : Promise.resolve([]),
    ]);

    const indiaAlternatives = await enrichAlternativesWithLiveLinks(rawIndiaAlternatives);

    const result = {
      ...provisional,
      wageAffordability: wageResult.affordability,
      standardsAndDrivers: standardsResult,
      indiaAlternatives,
      transparencyWarnings: Array.from(
        new Set([...provisional.transparencyWarnings, ...wageResult.warnings])
      ),
    };

    await cache.set(cacheKey, result);

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.httpStatus }
      );
    }
    console.error('[/api/analyze] Unexpected error:', err);
    return NextResponse.json(
      {
        error: 'Product analysis failed unexpectedly. Please try again.',
      },
      { status: 500 }
    );
  }
}

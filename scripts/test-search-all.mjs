import zlib from 'node:zlib';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const RUN_ALL = process.argv.includes('--all');
const DELAY_MS = 1600;

// ---------------------------------------------------------------------------
// Zero-dependency crisp PNG label generator (5x7 bitmap font + zlib)
// ---------------------------------------------------------------------------
const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '/': ['00001', '00010', '00100', '00100', '01000', '10000', '00000'],
  '%': ['11001', '11010', '00100', '00100', '01011', '10011', '00000'],
  '$': ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  "'": ['00100', '00100', '00000', '00000', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderLabelPngBase64(lines, opts = {}) {
  const scale = opts.scale || 3;
  const padX = opts.padX || 28;
  const padY = opts.padY || 28;
  const lineGap = opts.lineGap || 14;
  const maxCols = Math.max(...lines.map((l) => l.length), 1);
  const charW = 6 * scale;
  const charH = 7 * scale;
  const width = Math.max(420, padX * 2 + maxCols * charW);
  const height = Math.max(140, padY * 2 + lines.length * (charH + lineGap));

  const stride = 1 + width; // grayscale 8-bit
  const raw = Buffer.alloc(stride * height, 255);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter byte = None
  }

  // Border frame so it looks like a crisp retail tag
  for (let x = 8; x < width - 8; x++) {
    raw[8 * stride + 1 + x] = 40;
    raw[(height - 9) * stride + 1 + x] = 40;
  }
  for (let y = 8; y < height - 8; y++) {
    raw[y * stride + 1 + 8] = 40;
    raw[y * stride + 1 + width - 9] = 40;
  }

  lines.forEach((line, lineIdx) => {
    const upper = line.toUpperCase();
    const y0 = padY + lineIdx * (charH + lineGap);
    for (let i = 0; i < upper.length; i++) {
      const glyph = FONT_5X7[upper[i]] || FONT_5X7[' '];
      const x0 = padX + i * charW;
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] !== '1') continue;
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const px = x0 + gx * scale + sx;
              const py = y0 + gy * scale + sy;
              if (px >= 0 && px < width && py >= 0 && py < height) {
                raw[py * stride + 1 + px] = 15;
              }
            }
          }
        }
      }
    }
  });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

const BLANK_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

// ---------------------------------------------------------------------------
// Randomized Test Pool covering all 4 categories, 4 modes, and both directions
// ---------------------------------------------------------------------------
const TEST_POOL = [
  // Manual search (NO MRP — verifies Indian MRP is still fetched!)
  {
    id: 'manual-food-oreo',
    group: 'manual',
    category: 'packaged_food',
    direction: 'india->global',
    body: { brand: 'Oreo', productName: 'Original Vanilla Sandwich Biscuits 120g', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },
  {
    id: 'manual-food-nutella',
    group: 'manual',
    category: 'packaged_food',
    direction: 'india->global',
    body: { brand: 'Nutella', productName: 'Hazelnut Spread 350g', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },
  {
    id: 'manual-apparel-levis',
    group: 'manual',
    category: 'apparel',
    direction: 'india->global',
    body: { brand: "Levi's", productName: '511 Slim Fit Jeans', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },
  {
    id: 'manual-apparel-uniqlo',
    group: 'manual',
    category: 'apparel',
    direction: 'india->global',
    body: { brand: 'Uniqlo', productName: 'Supima Cotton Crew Neck T-Shirt', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },
  {
    id: 'manual-electronics-xm5',
    group: 'manual',
    category: 'electronics',
    direction: 'india->global',
    body: { brand: 'Sony', productName: 'WH-1000XM5 Wireless Headphones', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },
  {
    id: 'manual-electronics-airpods',
    group: 'manual',
    category: 'electronics',
    direction: 'india->global',
    body: { brand: 'Apple', productName: 'AirPods Pro 2nd Gen USB-C', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },
  {
    id: 'manual-skincare-ordinary',
    group: 'manual',
    category: 'skincare',
    direction: 'india->global',
    body: { brand: 'The Ordinary', productName: 'Niacinamide 10% + Zinc 1% 30ml', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },
  {
    id: 'manual-skincare-cetaphil',
    group: 'manual',
    category: 'skincare',
    direction: 'india->global',
    body: { brand: 'Cetaphil', productName: 'Gentle Skin Cleanser 250ml', bypassCache: true },
    expectStatus: 200,
    expectIndiaMrp: true,
    expectGlobalTwin: true,
  },

  // URL search (Indian stores AND foreign stores)
  {
    id: 'url-in-myntra-tee',
    group: 'url-in',
    category: 'apparel',
    direction: 'india->global',
    body: {
      productUrl: 'https://www.myntra.com/tshirts/h&m/regular-fit-crewneck-t-shirt/2000491827364/buy',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'india',
    expectIndiaMrp: true,
  },
  {
    id: 'url-in-nykaa-cerave',
    group: 'url-in',
    category: 'skincare',
    direction: 'india->global',
    body: {
      productUrl: 'https://www.nykaa.com/cerave-moisturising-lotion-236ml/p/3337875597395',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'india',
    expectIndiaMrp: true,
  },
  {
    id: 'url-in-blinkit-lays',
    group: 'url-in',
    category: 'packaged_food',
    direction: 'india->global',
    body: {
      productUrl: 'https://blinkit.com/prn/lays-classic-salted-potato-chips-90g/prid/8901491101837',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'india',
    expectIndiaMrp: true,
  },
  {
    id: 'url-in-amazon-s24',
    group: 'url-in',
    category: 'electronics',
    direction: 'india->global',
    body: {
      productUrl: 'https://www.amazon.in/Samsung-Galaxy-S24-5G-128GB/dp/B0CS69DGSW',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'india',
    expectIndiaMrp: true,
  },
  {
    id: 'url-us-amazon-s24',
    group: 'url-foreign',
    category: 'electronics',
    direction: 'global->india',
    body: {
      productUrl: 'https://www.amazon.com/Samsung-Galaxy-S24-5G-128GB/dp/B0CMDWC436',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'global',
    expectIndiaMrp: true,
  },
  {
    id: 'url-us-sephora-ordinary',
    group: 'url-foreign',
    category: 'skincare',
    direction: 'global->india',
    body: {
      productUrl: 'https://www.sephora.com/product/the-ordinary-deciem-niacinamide-10-zinc-1-P427417',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'global',
    expectIndiaMrp: true,
  },
  {
    id: 'url-uk-boots-cerave',
    group: 'url-foreign',
    category: 'skincare',
    direction: 'global->india',
    body: {
      productUrl: 'https://www.boots.com/cerave-moisturising-lotion-236ml-10246704',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'global',
    expectIndiaMrp: true,
  },

  // Real Barcode lookups (India, EU, US, Skincare)
  {
    id: 'barcode-in-lays',
    group: 'barcode-in',
    category: 'packaged_food',
    direction: 'india->global',
    body: { skuOrBarcode: '8901491101837', bypassCache: true },
    expectStatus: 200,
    expectScannedSide: 'india',
    expectIndiaMrp: true,
  },
  {
    id: 'barcode-eu-nutella',
    group: 'barcode-foreign',
    category: 'packaged_food',
    direction: 'global->india',
    body: { skuOrBarcode: '3017620422003', bypassCache: true },
    expectStatus: 200,
    expectScannedSide: 'global',
    expectIndiaMrp: true,
  },
  {
    id: 'barcode-us-oreo',
    group: 'barcode-foreign',
    category: 'packaged_food',
    direction: 'global->india',
    body: { skuOrBarcode: '0044000032029', bypassCache: true },
    expectStatus: 200,
    expectScannedSide: 'global',
    expectIndiaMrp: true,
  },
  {
    id: 'barcode-eu-cerave',
    group: 'barcode-foreign',
    category: 'skincare',
    direction: 'global->india',
    body: { skuOrBarcode: '3337875597395', bypassCache: true },
    expectStatus: 200,
    expectScannedSide: 'global',
    expectIndiaMrp: true,
  },

  // Photo Vision OCR (generated crisp label PNGs — zero external deps!)
  {
    id: 'photo-in-label',
    group: 'photo',
    category: 'packaged_food',
    direction: 'india->global',
    body: {
      imageBase64: renderLabelPngBase64([
        'MAGGI 2-MINUTE NOODLES',
        'MASALA 70G PACK',
        'MRP RS 14 INCL GST',
        'MADE IN INDIA',
        'PALM OIL, WHEAT FLOUR',
      ]),
      mimeType: 'image/png',
      fileName: 'maggi-in.png',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'india',
    expectIndiaMrp: true,
  },
  {
    id: 'photo-us-label',
    group: 'photo',
    category: 'skincare',
    direction: 'global->india',
    body: {
      imageBase64: renderLabelPngBase64([
        'CERAVE MOISTURIZING LOTION',
        '8 FL OZ / 236 ML',
        'PRICE: $15.99 USD',
        'MADE IN USA',
        'CERAMIDES, HYALURONIC ACID',
      ]),
      mimeType: 'image/png',
      fileName: 'cerave-us.png',
      bypassCache: true,
    },
    expectStatus: 200,
    expectScannedSide: 'global',
    expectIndiaMrp: true,
  },

  // Negative / Failure cases (MUST fail cleanly, NEVER fall back to examples!)
  {
    id: 'neg-bad-barcode',
    group: 'negative',
    category: 'n/a',
    direction: 'n/a',
    body: { skuOrBarcode: '0000000000000', bypassCache: true },
    expectStatus: 422,
  },
  {
    id: 'neg-blank-photo',
    group: 'negative',
    category: 'n/a',
    direction: 'n/a',
    body: {
      imageBase64: BLANK_PNG_BASE64,
      mimeType: 'image/png',
      fileName: 'blank.png',
      bypassCache: true,
    },
    expectStatus: 422,
  },
  {
    id: 'neg-invalid-url',
    group: 'negative',
    category: 'n/a',
    direction: 'n/a',
    body: { productUrl: 'http://localhost:3000/secret', bypassCache: true },
    expectStatus: 400,
  },
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickRandomTestSet() {
  if (RUN_ALL) return TEST_POOL;

  const picked = [];
  const used = new Set();
  const add = (tc) => {
    if (tc && !used.has(tc.id)) {
      used.add(tc.id);
      picked.push(tc);
    }
  };

  // Pick 1 random manual test from each of the 4 categories
  for (const cat of ['packaged_food', 'apparel', 'electronics', 'skincare']) {
    const candidates = shuffle(TEST_POOL.filter((t) => t.group === 'manual' && t.category === cat));
    add(candidates[0]);
  }
  // Pick 1 random Indian URL + 1 random foreign URL
  add(shuffle(TEST_POOL.filter((t) => t.group === 'url-in'))[0]);
  add(shuffle(TEST_POOL.filter((t) => t.group === 'url-foreign'))[0]);
  // Pick 1 Indian barcode + 1 random foreign barcode
  add(shuffle(TEST_POOL.filter((t) => t.group === 'barcode-in'))[0]);
  add(shuffle(TEST_POOL.filter((t) => t.group === 'barcode-foreign'))[0]);
  // Both photo OCR directions (India label & US label)
  for (const t of TEST_POOL.filter((t) => t.group === 'photo')) add(t);
  // All negative failure checks
  for (const t of TEST_POOL.filter((t) => t.group === 'negative')) add(t);

  return picked;
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runCase(tc) {
  const started = Date.now();
  let res;
  let data = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch(`${BASE_URL}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tc.body),
      signal: AbortSignal.timeout(45000),
    });
    data = await res.json().catch(() => null);
    if (res.status === 429 && attempt === 0) {
      await sleep(4000);
      continue;
    }
    break;
  }

  const ms = Date.now() - started;
  const failures = [];

  if (res.status !== tc.expectStatus) {
    failures.push(`expected HTTP ${tc.expectStatus}, got ${res.status} (${data?.error || ''})`);
  }

  if (tc.expectStatus === 200 && data) {
    if (tc.expectScannedSide && data.scannedSide !== tc.expectScannedSide) {
      failures.push(`expected scannedSide=${tc.expectScannedSide}, got ${data.scannedSide}`);
    }
    if (tc.expectIndiaMrp && !(typeof data.pricing?.indiaMrpInr === 'number' && data.pricing.indiaMrpInr > 0)) {
      failures.push(`expected positive indiaMrpInr, got ${data.pricing?.indiaMrpInr}`);
    }
    if (tc.expectGlobalTwin && !data.globalTwin) {
      failures.push('expected non-null globalTwin');
    }
    if (
      tc.group !== 'negative' &&
      data.globalTwin &&
      typeof data.globalTwin.source === 'string' &&
      /Curated|Estimated Reference/i.test(data.globalTwin.source)
    ) {
      failures.push(`unexpected placeholder source: ${data.globalTwin.source}`);
    }
  }

  return {
    id: tc.id,
    category: tc.category,
    direction: tc.direction,
    status: res.status,
    ms,
    passed: failures.length === 0,
    failures,
    summary:
      tc.expectStatus === 200 && data
        ? `${data.scannedSide} | IN: ${data.extracted?.brand} ${data.extracted?.productName} (₹${data.pricing?.indiaMrpInr ?? '—'} ${data.extracted?.mrpSource ?? ''}) | GL: ${data.globalTwin ? `${data.globalTwin.region} ${data.globalTwin.currency} ${data.pricing?.globalRawPrice ?? '—'}` : 'null'} | ${data.extracted?.category}`
        : data?.error || '',
  };
}

async function main() {
  const cases = pickRandomTestSet();
  console.log(`\nRunning ${cases.length} Global Twin search tests against ${BASE_URL}...\n`);

  const results = [];
  for (const tc of cases) {
    try {
      const r = await runCase(tc);
      results.push(r);
      const icon = r.passed ? 'PASS' : 'FAIL';
      console.log(`[${icon}] ${r.id} (HTTP ${r.status}, ${r.ms}ms) -> ${r.summary}`);
      if (!r.passed) {
        console.log(`       ${r.failures.join('; ')}`);
      }
    } catch (err) {
      results.push({ id: tc.id, passed: false, failures: [err.message] });
      console.log(`[FAIL] ${tc.id} -> ${err.message}`);
    }
    await sleep(DELAY_MS);
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} passed.\n`);
  process.exit(passedCount === results.length ? 0 : 1);
}

main();

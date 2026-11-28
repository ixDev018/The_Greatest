import { COLOR_PALETTE } from './svg-studio';
import type { GarmentCategory, GarmentSilhouette, TexturePrepResponse } from './types';

export interface ClientGarmentAnalysis {
  dominantHex: string;
  suggestedColor: string;
  suggestedCategory: GarmentCategory;
  suggestedGarmentType: string;
  suggestedSilhouette: GarmentSilhouette;
  deepFashionClass: string;
  confidence: number;
}

const NEUTRAL_SET = new Set(['black', 'white', 'ivory', 'charcoal', 'silver']);

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }
  return [h, s, max];
}

/**
 * Perceptual HSV + RGB color matcher so blue/pastel garments match their true hue
 * (`cobalt`/`navy`) instead of accidentally matching neutrals (`silver`/`charcoal`).
 */
export function matchPaletteColor(r: number, g: number, b: number): string {
  const [h, s, v] = rgbToHsv(r, g, b);
  let bestKey = 'charcoal';
  let bestScore = Infinity;

  for (const [name, info] of Object.entries(COLOR_PALETTE)) {
    const [pr, pg, pb] = hexToRgb(info.hex);
    const [ph, ps, pv] = rgbToHsv(pr, pg, pb);
    const rgbD = Math.hypot(r - pr, g - pg, b - pb) / 441.67;
    let sc: number;
    if (s >= 0.22 && v >= 0.16) {
      const hueDiff = Math.min(Math.abs(h - ph), 1 - Math.abs(h - ph));
      const neutralPen = NEUTRAL_SET.has(name) ? 0.55 : 0;
      sc = hueDiff * 1.9 + Math.abs(s - ps) * 0.85 + Math.abs(v - pv) * 0.55 + rgbD * 0.45 + neutralPen;
    } else {
      const chromaPen = !NEUTRAL_SET.has(name) && ps > 0.35 ? 0.35 : 0;
      sc = rgbD * 1.1 + Math.abs(v - pv) * 0.5 + chromaPen;
    }
    if (sc < bestScore) {
      bestScore = sc;
      bestKey = name;
    }
  }
  return bestKey;
}

/**
 * Returns true if the URL points to a real photographic garment image rather than an SVG placeholder.
 */
export function isRealGarmentImage(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/svg')) return false;
  if (/\.svg($|\?)/i.test(trimmed)) return false;
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  );
}

/**
 * Deterministic 32-bit FNV-1a hash for fast cache keying (item.id + image hash).
 */
export function fastHash(input: string): string {
  let hash = 0x811c9dc5;
  const len = input.length;
  if (len <= 4096) {
    for (let i = 0; i < len; i++) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  } else {
    const step = Math.max(1, Math.floor(len / 2048));
    for (let i = 0; i < len; i += step) {
      hash ^= input.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    hash ^= len;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = err => reject(err);
    img.src = src;
  });
}

function encodeCanvas(canvas: HTMLCanvasElement, preferWebp = true, quality = 0.86): string {
  if (preferWebp) {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp')) return webp;
  }
  return canvas.toDataURL('image/png');
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + ((1 << 24) + (clamp(r) << 16) + (clamp(g) << 8) + clamp(b)).toString(16).slice(1);
}

function medianOf(arr: number[], fallback: number): number {
  if (arr.length === 0) return fallback;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function rowRunsFromMask(mask: Uint8Array, w: number, y: number, minLen: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  const off = y * w;
  let inRun = false;
  let start = 0;
  for (let x = 0; x < w; x++) {
    if (mask[off + x]) {
      if (!inRun) {
        inRun = true;
        start = x;
      }
    } else if (inRun) {
      if (x - start >= minLen) runs.push([start, x - 1]);
      inRun = false;
    }
  }
  if (inRun && w - start >= minLen) runs.push([start, w - 1]);
  return runs;
}

/**
 * Downscales any uploaded photo to at most `maxDim x maxDim` (default 1024x1024)
 * before uploading/storing so SQLite JSON payloads and Three.js textures stay fast.
 */
export async function downscaleImageDataUrl(
  dataUrl: string,
  maxDim = 1024,
  preferWebp = false,
  quality = 0.88
): Promise<string> {
  if (typeof document === 'undefined' || !isRealGarmentImage(dataUrl)) return dataUrl;
  const img = await loadHtmlImage(dataUrl);
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return encodeCanvas(canvas, preferWebp, quality);
}

function classifyCutoutPixels(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  hintName = ''
): ClientGarmentAnalysis {
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const aspect = bh / bw;

  // Build cropped solid mask + sample interior RGB (away from borders)
  const cropMask = new Uint8Array(bw * bh);
  let fgTotal = 0;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const inY0 = Math.floor(bh * 0.22);
  const inY1 = Math.max(inY0 + 1, Math.floor(bh * 0.84));
  const inX0 = Math.floor(bw * 0.24);
  const inX1 = Math.max(inX0 + 1, Math.floor(bw * 0.76));

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = ((minY + y) * w + (minX + x)) * 4;
      if (d[i + 3] > 160) {
        cropMask[y * bw + x] = 1;
        fgTotal++;
        if (y >= inY0 && y <= inY1 && x >= inX0 && x <= inX1 && ((x + y) & 3) === 0) {
          rs.push(d[i]);
          gs.push(d[i + 1]);
          bs.push(d[i + 2]);
        }
      }
    }
  }

  // Fallback if interior crop was sparse
  if (rs.length < 16) {
    for (let y = 0; y < bh; y += 2) {
      for (let x = 0; x < bw; x += 2) {
        const i = ((minY + y) * w + (minX + x)) * 4;
        if (d[i + 3] > 160) {
          rs.push(d[i]);
          gs.push(d[i + 1]);
          bs.push(d[i + 2]);
        }
      }
    }
  }

  const r = medianOf(rs, 38);
  const g = medianOf(gs, 38);
  const b = medianOf(bs, 42);
  const dominantHex = rgbToHex(r, g, b);
  const suggestedColor = matchPaletteColor(r, g, b);
  const fillRatio = fgTotal / Math.max(1, bw * bh);

  // Row-profile silhouette anatomy
  const minRun = Math.max(3, Math.floor(bw * 0.04));
  const upperSpans: number[] = [];
  const midWidths: number[] = [];
  const lowerSpans: number[] = [];
  let legGapHits = 0;
  let legGapTotal = 0;
  let threeHits = 0;
  let threeTotal = 0;

  const stepY = Math.max(1, Math.floor(bh / 80));
  for (let y = 0; y < bh; y += stepY) {
    const yf = y / Math.max(1, bh - 1);
    const runs = rowRunsFromMask(cropMask, bw, y, minRun);
    if (runs.length === 0) continue;
    const totalSpan = runs[runs.length - 1][1] - runs[0][0] + 1;
    if (yf >= 0.12 && yf <= 0.38) upperSpans.push(totalSpan);
    if (yf >= 0.50 && yf <= 0.78) {
      let central = runs[0];
      let bestDist = Infinity;
      for (const run of runs) {
        const dist = Math.abs((run[0] + run[1]) * 0.5 - bw * 0.5);
        if (dist < bestDist) {
          bestDist = dist;
          central = run;
        }
      }
      midWidths.push(central[1] - central[0] + 1);
      threeTotal++;
      if (runs.length >= 3) threeHits++;
    }
    if (yf >= 0.78 && yf <= 0.94) lowerSpans.push(totalSpan);
    if (yf >= 0.48 && yf <= 0.90) {
      legGapTotal++;
      if (runs.length >= 2 && runs[runs.length - 1][0] - runs[0][1] >= Math.max(4, Math.floor(bw * 0.04))) {
        legGapHits++;
      }
    }
  }

  const legGapRatio = legGapHits / Math.max(1, legGapTotal);
  const threeRunRatio = threeHits / Math.max(1, threeTotal);
  const uMed = medianOf(upperSpans, bw);
  const mMed = medianOf(midWidths, bw * 0.6);
  const lMed = medianOf(lowerSpans, mMed);
  const sleeveRatio = uMed / Math.max(1, mMed);
  const skirtFlare = lMed / Math.max(1, uMed);

  let suggestedCategory: GarmentCategory = 'tops';
  let suggestedGarmentType = 'tee';
  let deepFashionClass = 'short sleeve top';

  if (legGapRatio >= 0.35 && aspect >= 1.0) {
    suggestedCategory = 'bottoms';
    suggestedGarmentType = suggestedColor === 'navy' || suggestedColor === 'cobalt' ? 'jeans' : 'trousers';
    deepFashionClass = 'trousers';
  } else if (skirtFlare >= 1.22 && legGapRatio < 0.15 && aspect >= 0.85) {
    suggestedCategory = 'bottoms';
    suggestedGarmentType = 'skirt';
    deepFashionClass = 'skirt';
  } else if (threeRunRatio >= 0.22) {
    suggestedCategory = aspect >= 1.18 ? 'outerwear' : 'tops';
    suggestedGarmentType = aspect >= 1.18 ? 'blazer' : 'shirt';
    deepFashionClass = aspect >= 1.18 ? 'long sleeve outwear' : 'long sleeve top';
  } else if (sleeveRatio >= 1.20) {
    suggestedCategory = 'tops';
    suggestedGarmentType = 'tee';
    deepFashionClass = 'short sleeve top';
  } else if (aspect >= 1.45) {
    suggestedCategory = 'bottoms';
    suggestedGarmentType = 'trousers';
    deepFashionClass = 'trousers';
  } else if (aspect >= 1.20 && fillRatio > 0.58) {
    suggestedCategory = 'outerwear';
    suggestedGarmentType = 'blazer';
    deepFashionClass = 'long sleeve outwear';
  }

  // Refine with explicit filename hints if meaningful
  const lower = hintName.toLowerCase();
  let explicit = false;
  if (/(tee|t-shirt|tshirt|polo|tank)/i.test(lower)) {
    suggestedCategory = 'tops';
    suggestedGarmentType = 'tee';
    deepFashionClass = 'short sleeve top';
    explicit = true;
  } else if (/(blazer|coat|trench|jacket|outer|cardigan)/i.test(lower)) {
    suggestedCategory = 'outerwear';
    suggestedGarmentType = lower.includes('trench') ? 'trench' : lower.includes('jacket') ? 'jacket' : 'blazer';
    deepFashionClass = 'long sleeve outwear';
    explicit = true;
  } else if (/(skirt)/i.test(lower)) {
    suggestedCategory = 'bottoms';
    suggestedGarmentType = 'skirt';
    deepFashionClass = 'skirt';
    explicit = true;
  } else if (/(pant|trouser|jean|denim|cargo|short)/i.test(lower)) {
    suggestedCategory = 'bottoms';
    suggestedGarmentType = lower.includes('cargo') ? 'cargo' : /(jean|denim)/.test(lower) ? 'jeans' : 'trousers';
    deepFashionClass = 'trousers';
    explicit = true;
  } else if (/(hoodie|sweatshirt|knit|sweater|pullover|shirt)/i.test(lower)) {
    suggestedCategory = 'tops';
    suggestedGarmentType = /(hoodie|sweatshirt)/.test(lower) ? 'hoodie' : /(knit|sweater|pullover)/.test(lower) ? 'knit' : 'shirt';
    deepFashionClass = 'long sleeve top';
    explicit = true;
  } else if (/(boot|shoe|sneaker|loafer|heel)/i.test(lower)) {
    suggestedCategory = 'shoes';
    suggestedGarmentType = lower.includes('sneaker') ? 'sneakers' : lower.includes('loafer') ? 'loafers' : 'boots';
    deepFashionClass = 'footwear';
    explicit = true;
  } else if (/(hat|cap|beanie|beret|fedora)/i.test(lower)) {
    suggestedCategory = 'accessories';
    suggestedGarmentType = 'hat';
    deepFashionClass = 'headwear';
    explicit = true;
  } else if (/(bag|tote|glass|belt|purse|clutch)/i.test(lower)) {
    suggestedCategory = 'accessories';
    suggestedGarmentType = lower.includes('glass') ? 'sunglasses' : lower.includes('belt') ? 'belt' : 'bag';
    deepFashionClass = 'accessory';
    explicit = true;
  }

  const suggestedSilhouette: GarmentSilhouette =
    /(oversiz|boxy|baggy)/i.test(lower) || fillRatio > 0.72
      ? 'oversized'
      : /(fit|crop|slim)/i.test(lower)
        ? 'fitted'
        : /(relax)/i.test(lower) || suggestedGarmentType === 'tee'
          ? 'relaxed'
          : 'tailored';

  return {
    dominantHex,
    suggestedColor,
    suggestedCategory,
    suggestedGarmentType,
    suggestedSilhouette,
    deepFashionClass,
    confidence: explicit ? 0.94 : 0.88,
  };
}

/**
 * Client-side Salient Object Detection + consistent centered studio aspect ratio crop/pad
 * (transparent PNG, tight bounding box with uniform margin, <= 1024px) + real pixel classification.
 */
export async function clientStudioCutout(
  dataUrl: string,
  tolerance = 42,
  hintName = '',
  targetW = 640,
  targetH = 800,
  marginRatio = 0.075
): Promise<{ cutoutUrl: string; dominantHex: string; analysis: ClientGarmentAnalysis }> {
  const img = await loadHtmlImage(dataUrl);
  const maxWork = 768;
  const scale = Math.min(1, maxWork / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const wctx = work.getContext('2d')!;
  wctx.drawImage(img, 0, 0, w, h);

  const idata = wctx.getImageData(0, 0, w, h);
  const d = idata.data;

  // Check if image already has transparent borders (pre-cutout PNG)
  let borderTotal = 0;
  let borderTransparent = 0;
  for (let x = 0; x < w; x++) {
    borderTotal += 2;
    if (d[x * 4 + 3] < 16) borderTransparent++;
    if (d[((h - 1) * w + x) * 4 + 3] < 16) borderTransparent++;
  }
  for (let y = 0; y < h; y++) {
    borderTotal += 2;
    if (d[y * w * 4 + 3] < 16) borderTransparent++;
    if (d[(y * w + (w - 1)) * 4 + 3] < 16) borderTransparent++;
  }

  if (borderTransparent / Math.max(1, borderTotal) <= 0.75) {
    const patch = Math.max(2, Math.min(6, Math.floor(Math.min(w, h) / 20)));
    let br = 0, bg = 0, bb = 0, cnt = 0;
    const samplePatch = (sx: number, sy: number) => {
      for (let py = sy; py < sy + patch; py++) {
        for (let px = sx; px < sx + patch; px++) {
          const i = (py * w + px) * 4;
          br += d[i]; bg += d[i + 1]; bb += d[i + 2];
          cnt++;
        }
      }
    };
    samplePatch(0, 0);
    samplePatch(w - patch, 0);
    samplePatch(0, h - patch);
    samplePatch(w - patch, h - patch);
    br /= Math.max(1, cnt);
    bg /= Math.max(1, cnt);
    bb /= Math.max(1, cnt);

    const visited = new Uint8Array(w * h);
    const q = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    const featherMax = tolerance * 1.48;

    const dist = (p: number) => {
      const i = p * 4;
      return Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
    };
    const push = (x: number, y: number) => {
      const p = y * w + x;
      if (!visited[p] && dist(p) <= featherMax) {
        visited[p] = 1;
        q[tail++] = p;
      }
    };

    for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
    for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }

    while (head < tail) {
      const p = q[head++];
      const x = p % w;
      const y = (p - x) / w;
      const dd = dist(p);
      d[p * 4 + 3] =
        dd < tolerance
          ? 0
          : Math.round(d[p * 4 + 3] * Math.min(1, Math.max(0, (dd - tolerance) / (tolerance * 0.48))));
      if (x > 0) push(x - 1, y);
      if (x < w - 1) push(x + 1, y);
      if (y > 0) push(x, y - 1);
      if (y < h - 1) push(x, y + 1);
    }
    wctx.putImageData(idata, 0, 0);
  }

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX - minX < 8 || maxY - minY < 8) {
    minX = 0; minY = 0; maxX = w - 1; maxY = h - 1;
  }

  const analysis = classifyCutoutPixels(d, w, h, minX, minY, maxX, maxY, hintName);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const tw = Math.min(1024, targetW);
  const th = Math.min(1024, targetH);
  const padX = Math.max(4, Math.round(tw * marginRatio));
  const padY = Math.max(4, Math.round(th * marginRatio));
  const innerW = Math.max(16, tw - padX * 2);
  const innerH = Math.max(16, th - padY * 2);
  const fitScale = Math.min(innerW / cropW, innerH / cropH);
  const drawW = Math.max(1, Math.round(cropW * fitScale));
  const drawH = Math.max(1, Math.round(cropH * fitScale));

  const out = document.createElement('canvas');
  out.width = tw;
  out.height = th;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(work, minX, minY, cropW, cropH, Math.floor((tw - drawW) / 2), Math.floor((th - drawH) / 2), drawW, drawH);

  return {
    cutoutUrl: out.toDataURL('image/png'),
    dominantHex: analysis.dominantHex,
    analysis,
  };
}

/**
 * Extracts a 100% seamless, PRINT-FREE base-cloth swatch for sleeves, shoulders, and collar rib.
 * Prioritizes:
 *   1. Uploaded Back cutout (usually pure solid cloth on graphic tees)
 *   2. Real sleeve regions outside torso [tx0, tx1]
 *   3. Clean low-variance unprinted cloth patches (strictly rejecting high-contrast graphic ink!)
 *   4. Fine woven cloth synthesis strictly from verified unprinted inlier pixels
 */
function extractSeamlessFabricSwatch(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  tx0: number,
  tx1: number,
  y0: number,
  y1: number,
  outSize = 256,
  auxBack?: { d: Uint8ClampedArray; w: number; h: number } | null
): { swatch: Uint8ClampedArray; dominantRgb: [number, number, number] } {
  // Prefer actual sleeve pixels to anchor true unprinted base-cloth tone
  const slvR: number[] = [];
  const slvG: number[] = [];
  const slvB: number[] = [];
  const ySlvMax = Math.floor(h * 0.72);
  for (let y = 0; y < ySlvMax; y += 2) {
    for (let x = 0; x < Math.max(0, tx0 - 4); x += 2) {
      const i = (y * w + x) * 4;
      if (d[i + 3] >= 235) { slvR.push(d[i]); slvG.push(d[i + 1]); slvB.push(d[i + 2]); }
    }
    for (let x = Math.min(w, tx1 + 4); x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (d[i + 3] >= 235) { slvR.push(d[i]); slvG.push(d[i + 1]); slvB.push(d[i + 2]); }
    }
  }

  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = y0; y <= y1; y += 2) {
    for (let x = tx0; x <= tx1; x += 2) {
      const i = (y * w + x) * 4;
      if (d[i + 3] >= 225) {
        rs.push(d[i]);
        gs.push(d[i + 1]);
        bs.push(d[i + 2]);
      }
    }
  }
  const useSlvDom = slvR.length >= 60;
  const dom: [number, number, number] = useSlvDom
    ? [medianOf(slvR, 42), medianOf(slvG, 42), medianOf(slvB, 46)]
    : [medianOf(rs, 42), medianOf(gs, 42), medianOf(bs, 46)];

  interface PatchPick {
    srcD: Uint8ClampedArray;
    srcW: number;
    srcH: number;
    x: number;
    y: number;
    sz: number;
    score: number;
  }

  const findCleanPatch = (
    srcD: Uint8ClampedArray,
    srcW: number,
    srcH: number,
    rx0: number,
    rx1: number,
    ry0: number,
    ry1: number,
    minP = 20,
    weight = 1.0
  ): PatchPick | null => {
    const rw = rx1 - rx0;
    const rh = ry1 - ry0;
    const primarySz = Math.max(minP, Math.min(72, Math.floor(Math.min(rw, rh) * 0.35)));
    const sizes = primarySz <= minP + 2 ? [primarySz] : [primarySz, minP];

    for (const patchSz of sizes) {
      if (rw < patchSz || rh < patchSz) continue;
      let best: PatchPick | null = null;
      const gridN = patchSz === primarySz ? 6 : 8;

      for (let gy = 0; gy < gridN; gy++) {
        const cy = Math.round(ry0 + ((ry1 - patchSz - ry0) * gy) / Math.max(1, gridN - 1));
        for (let gx = 0; gx < gridN; gx++) {
          const cx = Math.round(rx0 + ((rx1 - patchSz - rx0) * gx) / Math.max(1, gridN - 1));
          let solidCnt = 0;
          let mr = 0, mg = 0, mb = 0;
          let outlierCnt = 0;
          const sampledTotal = Math.ceil(patchSz / 2) * Math.ceil(patchSz / 2);

          for (let py = 0; py < patchSz; py += 2) {
            for (let px = 0; px < patchSz; px += 2) {
              const i = ((cy + py) * srcW + (cx + px)) * 4;
              if (srcD[i + 3] >= 235) {
                solidCnt++;
                const r = srcD[i], g = srcD[i + 1], b = srcD[i + 2];
                mr += r; mg += g; mb += b;
                if (Math.hypot(r - dom[0], g - dom[1], b - dom[2]) > 34) {
                  outlierCnt++;
                }
              }
            }
          }
          if (solidCnt < sampledTotal * 0.99) continue;
          // Strictly reject ANY patch containing high-contrast chest graphic/print ink!
          if (outlierCnt / Math.max(1, solidCnt) > 0.04) continue;

          mr /= solidCnt; mg /= solidCnt; mb /= solidCnt;
          let varSum = 0;
          for (let py = 0; py < patchSz; py += 2) {
            for (let px = 0; px < patchSz; px += 2) {
              const i = ((cy + py) * srcW + (cx + px)) * 4;
              const dr = srcD[i] - mr;
              const dg = srcD[i + 1] - mg;
              const db = srcD[i + 2] - mb;
              varSum += dr * dr + dg * dg + db * db;
            }
          }
          const std = Math.sqrt(varSum / Math.max(1, solidCnt * 3));
          if (std > 14) continue;

          const colorDev = Math.hypot(mr - dom[0], mg - dom[1], mb - dom[2]);
          const score = (std + colorDev * 0.75) * weight;
          if (!best || score < best.score) {
            best = { srcD, srcW, srcH, x: cx, y: cy, sz: patchSz, score };
          }
        }
      }
      if (best) return best;
    }
    return null;
  };

  const picks: PatchPick[] = [];
  if (auxBack) {
    const bp = findCleanPatch(
      auxBack.d,
      auxBack.w,
      auxBack.h,
      Math.floor(auxBack.w * 0.18),
      Math.floor(auxBack.w * 0.82),
      Math.floor(auxBack.h * 0.18),
      Math.floor(auxBack.h * 0.84),
      20,
      0.75
    );
    if (bp) picks.push(bp);
  }
  const lp = findCleanPatch(d, w, h, 0, Math.max(1, tx0 - 2), 0, ySlvMax, 18, 0.80);
  if (lp) picks.push(lp);
  const rp = findCleanPatch(d, w, h, Math.min(w - 1, tx1 + 2), w, 0, ySlvMax, 18, 0.80);
  if (rp) picks.push(rp);
  const fp = findCleanPatch(d, w, h, tx0, tx1, y0, y1, 24, 1.0);
  if (fp) picks.push(fp);

  picks.sort((a, b) => a.score - b.score);
  const chosen = picks[0] || null;

  const half = outSize >> 1;
  const tile = new Uint8ClampedArray(outSize * outSize * 4);

  if (chosen) {
    const { srcD, srcW, srcH, x: bestX, y: bestY, sz: patchSz } = chosen;
    const sampleSrc = (fx: number, fy: number): [number, number, number] => {
      const sx = bestX + Math.min(patchSz - 1, Math.max(0, fx * (patchSz - 1)));
      const sy = bestY + Math.min(patchSz - 1, Math.max(0, fy * (patchSz - 1)));
      const x0 = Math.floor(sx);
      const y0i = Math.floor(sy);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1i = Math.min(srcH - 1, y0i + 1);
      const dx = sx - x0;
      const dy = sy - y0i;
      const i00 = (y0i * srcW + x0) * 4;
      const i10 = (y0i * srcW + x1) * 4;
      const i01 = (y1i * srcW + x0) * 4;
      const i11 = (y1i * srcW + x1) * 4;
      const bilerp = (c: number) =>
        (srcD[i00 + c] * (1 - dx) + srcD[i10 + c] * dx) * (1 - dy) +
        (srcD[i01 + c] * (1 - dx) + srcD[i11 + c] * dx) * dy;
      return [Math.round(bilerp(0)), Math.round(bilerp(1)), Math.round(bilerp(2))];
    };

    for (let y = 0; y < half; y++) {
      for (let x = 0; x < half; x++) {
        const [r, g, b] = sampleSrc(x / Math.max(1, half - 1), y / Math.max(1, half - 1));
        const coords = [
          [x, y],
          [outSize - 1 - x, y],
          [x, outSize - 1 - y],
          [outSize - 1 - x, outSize - 1 - y],
        ];
        for (const [ox, oy] of coords) {
          const idx = (oy * outSize + ox) * 4;
          tile[idx] = r;
          tile[idx + 1] = g;
          tile[idx + 2] = b;
          tile[idx + 3] = 255;
        }
      }
    }
  } else {
    // Clean woven base-cloth synthesis strictly around verified unprinted cloth tone (zero graphic ink!)
    for (let y = 0; y < outSize; y++) {
      const wy = Math.sin(y * 1.4) * 1.2;
      for (let x = 0; x < outSize; x++) {
        const wx = Math.sin(x * 1.4) * 0.8;
        const hash = (((x * 374761393 + y * 668265263) ^ 0x5bd1e995) >>> 0) % 255;
        const noise = (hash / 255 - 0.5) * 4.2 + wy + wx;
        const idx = (y * outSize + x) * 4;
        tile[idx] = Math.max(0, Math.min(255, Math.round(dom[0] + noise)));
        tile[idx + 1] = Math.max(0, Math.min(255, Math.round(dom[1] + noise)));
        tile[idx + 2] = Math.max(0, Math.min(255, Math.round(dom[2] + noise)));
        tile[idx + 3] = 255;
      }
    }
  }

  return { swatch: tile, dominantRgb: dom };
}

function sampleSleeveRgb(
  d: Uint8ClampedArray,
  w: number,
  h: number,
  tx0: number,
  tx1: number,
  dom: [number, number, number]
): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const yMax = Math.floor(h * 0.72);
  for (let y = 0; y < yMax; y += 2) {
    for (let x = 0; x < Math.max(0, tx0 - 4); x += 2) {
      const i = (y * w + x) * 4;
      if (d[i + 3] >= 230) { rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]); }
    }
    for (let x = Math.min(w, tx1 + 4); x < w; x += 2) {
      const i = (y * w + x) * 4;
      if (d[i + 3] >= 230) { rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]); }
    }
  }
  if (rs.length < 30) return dom;
  return [medianOf(rs, dom[0]), medianOf(gs, dom[1]), medianOf(bs, dom[2])];
}

function cropImagePixels(img: HTMLImageElement): { d: Uint8ClampedArray; w: number; h: number } {
  const sw = Math.min(768, Math.max(1, img.width));
  const sh = Math.min(768, Math.max(1, img.height));
  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const tctx = tmp.getContext('2d')!;
  tctx.drawImage(img, 0, 0, sw, sh);
  const full = tctx.getImageData(0, 0, sw, sh).data;

  let minX = sw, minY = sh, maxX = -1, maxY = -1;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (full[(y * sw + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX - minX < 8 || maxY - minY < 8) {
    minX = 0; minY = 0; maxX = sw - 1; maxY = sh - 1;
  }
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  return { d: tctx.getImageData(minX, minY, w, h).data, w, h };
}

function rectifyGarmentPanel(
  img: HTMLImageElement,
  panelSize: number,
  isBackView = false,
  auxBackImg?: HTMLImageElement | null
): {
  panel: Uint8ClampedArray;
  swatch: Uint8ClampedArray;
  dominantRgb: [number, number, number];
  sleeveRgb: [number, number, number];
} {
  const { d, w, h } = cropImagePixels(img);
  const auxBack = auxBackImg ? cropImagePixels(auxBackImg) : null;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    solid[i] = d[i * 4 + 3] >= 190 ? 1 : 0;
  }

  const minRun = Math.max(3, Math.floor(w * 0.04));
  const midLefts: number[] = [];
  const midRights: number[] = [];
  let legGapHits = 0;
  let legGapTotal = 0;
  let crotchY = Math.floor(h * 0.36);

  for (let y = Math.floor(h * 0.45); y < Math.floor(h * 0.88); y++) {
    const runs = rowRunsFromMask(solid, w, y, minRun);
    if (runs.length === 0) continue;
    legGapTotal++;
    if (runs.length >= 2 && runs[runs.length - 1][0] - runs[0][1] >= Math.max(4, Math.floor(w * 0.04))) {
      legGapHits++;
    }
    let central = runs[0];
    let bestD = Infinity;
    for (const r of runs) {
      const dist = Math.abs((r[0] + r[1]) * 0.5 - w * 0.5);
      if (dist < bestD) { bestD = dist; central = r; }
    }
    midLefts.push(central[0]);
    midRights.push(central[1]);
  }

  const isTrousers = legGapHits / Math.max(1, legGapTotal) >= 0.35 && h / Math.max(1, w) >= 1.0;

  let tx0 = 0;
  let tx1 = w - 1;
  let yStart = Math.max(0, Math.floor(h * 0.02));
  let yEnd = Math.max(yStart + 8, h - Math.max(2, Math.floor(h * 0.02)));

  if (isTrousers) {
    for (let y = Math.floor(h * 0.22); y < Math.floor(h * 0.60); y++) {
      const runs = rowRunsFromMask(solid, w, y, minRun);
      if (runs.length >= 2 && runs[runs.length - 1][0] - runs[0][1] >= Math.max(3, Math.floor(w * 0.03))) {
        crotchY = y;
        break;
      }
    }
  } else {
    const rawTx0 = medianOf(midLefts, Math.floor(w * 0.15));
    const rawTx1 = medianOf(midRights, Math.floor(w * 0.85));
    const tw = Math.max(16, rawTx1 - rawTx0);
    const insetX = Math.max(2, Math.round(tw * 0.035));
    tx0 = Math.max(0, Math.min(w - 8, rawTx0 + insetX));
    tx1 = Math.max(tx0 + 8, Math.min(w - 1, rawTx1 - insetX));

    // Locate bottom of the front collar opening / inside-back-neck / neck-tag zone
    // so hollow flatlay necklines never print onto the 3D mannequin's upper chest.
    const cx = Math.floor((tx0 + tx1) / 2);
    const cHalf = Math.max(3, Math.floor((tx1 - tx0) * 0.14));
    const cx0 = Math.max(0, cx - cHalf);
    const cx1 = Math.min(w - 1, cx + cHalf);
    const cSpan = Math.max(1, cx1 - cx0 + 1);

    // Sample reference torso cloth median color from clean lower-mid torso
    const refRs: number[] = [];
    const refGs: number[] = [];
    const refBs: number[] = [];
    for (let y = Math.floor(h * 0.36); y < Math.floor(h * 0.80); y += 2) {
      for (let x = tx0; x <= tx1; x += 2) {
        if (solid[y * w + x]) {
          const i = (y * w + x) * 4;
          refRs.push(d[i]); refGs.push(d[i + 1]); refBs.push(d[i + 2]);
        }
      }
    }
    const refR = medianOf(refRs, 64);
    const refG = medianOf(refGs, 64);
    const refB = medianOf(refBs, 64);

    let firstCenterY = 0;
    for (let y = 0; y < Math.floor(h * 0.35); y++) {
      let sCnt = 0;
      for (let x = cx0; x <= cx1; x++) if (solid[y * w + x]) sCnt++;
      if (sCnt / cSpan > 0.85) {
        firstCenterY = y;
        break;
      }
    }

    if (!isBackView) {
      const searchEnd = Math.min(h - 3, Math.max(firstCenterY + 8, Math.floor(h * 0.19)));
      const grads: Array<[number, number]> = [];
      let lastCollarAnomaly = firstCenterY;
      let maxGrad = 0;

      for (let y = firstCenterY; y < searchEnd; y++) {
        let sCnt = 0;
        let mr = 0, mg = 0, mb = 0;
        for (let x = cx0; x <= cx1; x++) {
          if (solid[y * w + x]) sCnt++;
          const i = (y * w + x) * 4;
          mr += d[i]; mg += d[i + 1]; mb += d[i + 2];
        }
        const rowColDiff = Math.hypot(mr / cSpan - refR, mg / cSpan - refG, mb / cSpan - refB);
        if (sCnt / cSpan < 0.90 || rowColDiff > 28) {
          lastCollarAnomaly = y;
        }
        if (y >= firstCenterY + 1) {
          let gSum = 0;
          for (let x = cx0; x <= cx1; x++) {
            const up = ((y - 1) * w + x) * 4;
            const dn = ((y + 1) * w + x) * 4;
            const lUp = 0.299 * d[up] + 0.587 * d[up + 1] + 0.114 * d[up + 2];
            const lDn = 0.299 * d[dn] + 0.587 * d[dn + 1] + 0.114 * d[dn + 2];
            gSum += Math.abs(lDn - lUp);
          }
          const avgG = gSum / cSpan;
          grads.push([y, avgG]);
          if (avgG > maxGrad) maxGrad = avgG;
        }
      }

      // Clear past the DEEPEST strong horizontal collar-rib edge inside the neck zone
      let lastStrongEdge = firstCenterY;
      if (maxGrad >= 10) {
        const edgeThresh = Math.max(10, maxGrad * 0.55);
        for (const [y, g] of grads) {
          if (g >= edgeThresh) lastStrongEdge = y;
        }
      }

      const collarBottom = Math.max(lastCollarAnomaly, lastStrongEdge);
      yStart = Math.min(
        Math.floor(h * 0.22),
        Math.max(firstCenterY + Math.floor(h * 0.03), collarBottom + Math.max(4, Math.floor(h * 0.025)))
      );
    } else {
      yStart = Math.min(Math.floor(h * 0.10), firstCenterY + Math.max(2, Math.floor(h * 0.03)));
    }
    yEnd = Math.max(yStart + 16, h - Math.max(2, Math.floor(h * 0.025)));
  }

  const swatchSz = 256;
  const { swatch, dominantRgb } = extractSeamlessFabricSwatch(d, w, h, tx0, tx1, yStart, yEnd, swatchSz, auxBack);
  const sleeveRgb = sampleSleeveRgb(d, w, h, tx0, tx1, dominantRgb);

  // Initialize output panel with seamlessly tiled real cloth (ZERO barcode streaks!)
  const panel = new Uint8ClampedArray(panelSize * panelSize * 4);
  for (let y = 0; y < panelSize; y++) {
    const sy = y % swatchSz;
    for (let x = 0; x < panelSize; x++) {
      const sx = x % swatchSz;
      const src = (sy * swatchSz + sx) * 4;
      const dst = (y * panelSize + x) * 4;
      panel[dst] = swatch[src];
      panel[dst + 1] = swatch[src + 1];
      panel[dst + 2] = swatch[src + 2];
      panel[dst + 3] = 255;
    }
  }

  const writeRowSegment = (
    oy: number,
    sy: number,
    srcX0: number,
    srcX1: number,
    dstX0: number,
    dstW: number
  ) => {
    const spanX = Math.max(0, srcX1 - srcX0);
    for (let ox = 0; ox < dstW; ox++) {
      const fx = srcX0 + (dstW > 1 ? (ox / (dstW - 1)) * spanX : 0);
      const x0 = Math.floor(fx);
      const x1 = Math.min(w - 1, x0 + 1);
      const frac = fx - x0;
      const i0 = (sy * w + x0) * 4;
      const i1 = (sy * w + x1) * 4;
      const r = d[i0] * (1 - frac) + d[i1] * frac;
      const g = d[i0 + 1] * (1 - frac) + d[i1 + 1] * frac;
      const b = d[i0 + 2] * (1 - frac) + d[i1 + 2] * frac;
      const a = (d[i0 + 3] * (1 - frac) + d[i1 + 3] * frac) / 255;
      const wFg = Math.max(0, Math.min(1, (a - 0.55) / 0.40));
      const dst = (oy * panelSize + (dstX0 + ox)) * 4;
      panel[dst] = Math.round(r * wFg + panel[dst] * (1 - wFg));
      panel[dst + 1] = Math.round(g * wFg + panel[dst + 1] * (1 - wFg));
      panel[dst + 2] = Math.round(b * wFg + panel[dst + 2] * (1 - wFg));
      panel[dst + 3] = 255;
    }
  };

  const spanY = Math.max(1, yEnd - yStart);
  const halfW = panelSize >> 1;

  for (let oy = 0; oy < panelSize; oy++) {
    const sy = Math.min(h - 1, Math.max(0, Math.round(yStart + (oy / Math.max(1, panelSize - 1)) * spanY)));

    if (isTrousers) {
      const runs = rowRunsFromMask(solid, w, sy, minRun);
      if (sy >= crotchY && runs.length >= 2) {
        const [lx0, lx1] = runs[0];
        const [rx0, rx1] = runs[runs.length - 1];
        const li = Math.max(1, Math.floor((lx1 - lx0) * 0.04));
        const ri = Math.max(1, Math.floor((rx1 - rx0) * 0.04));
        if (lx1 - lx0 > li * 2 + 2) writeRowSegment(oy, sy, lx0 + li, lx1 - li, 0, halfW);
        if (rx1 - rx0 > ri * 2 + 2) writeRowSegment(oy, sy, rx0 + ri, rx1 - ri, halfW, panelSize - halfW);
      } else if (runs.length > 0) {
        const x0 = runs[0][0];
        const x1 = runs[runs.length - 1][1];
        const ins = Math.max(2, Math.floor((x1 - x0) * 0.03));
        if (x1 - x0 > ins * 2 + 4) writeRowSegment(oy, sy, x0 + ins, x1 - ins, 0, panelSize);
      }
    } else {
      let lx = -1;
      let rx = -1;
      for (let x = tx0; x <= tx1; x++) {
        if (solid[sy * w + x]) {
          if (lx < 0) lx = x;
          rx = x;
        }
      }
      if (lx >= 0 && rx - lx >= Math.max(8, Math.floor((tx1 - tx0) * 0.45))) {
        writeRowSegment(oy, sy, lx, rx, 0, panelSize);
      }
    }
  }

  return { panel, swatch, dominantRgb, sleeveRgb };
}

function generateSobelBumpCanvas(rgba: Uint8ClampedArray, w: number, h: number, strength = 0.72): HTMLCanvasElement {
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    lum[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }

  const blurH = new Float32Array(w * h);
  const smooth = new Float32Array(w * h);
  const rad = 3;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -rad; k <= rad; k++) {
        const xx = x + k < 0 ? 0 : x + k >= w ? w - 1 : x + k;
        sum += lum[row + xx];
      }
      blurH[row + x] = sum / (rad * 2 + 1);
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -rad; k <= rad; k++) {
        const yy = y + k < 0 ? 0 : y + k >= h ? h - 1 : y + k;
        sum += blurH[yy * w + x];
      }
      smooth[y * w + x] = sum / (rad * 2 + 1);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(w, h);
  const bd = imgData.data;

  for (let y = 0; y < h; y++) {
    const ym1 = y > 0 ? y - 1 : 0;
    const yp1 = y + 1 < h ? y + 1 : h - 1;
    for (let x = 0; x < w; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x + 1 < w ? x + 1 : w - 1;
      const idx = y * w + x;

      const gx =
        -lum[ym1 * w + xm1] + lum[ym1 * w + xp1]
        - 2 * lum[y * w + xm1] + 2 * lum[y * w + xp1]
        - lum[yp1 * w + xm1] + lum[yp1 * w + xp1];
      const gy =
        -lum[ym1 * w + xm1] - 2 * lum[ym1 * w + x] - lum[ym1 * w + xp1]
        + lum[yp1 * w + xm1] + 2 * lum[yp1 * w + x] + lum[yp1 * w + xp1];

      const sobel = Math.hypot(gx, gy) * 0.25;
      const hp = lum[idx] - smooth[idx];
      const v = Math.max(24, Math.min(232, Math.round(128 + (hp * 1.55 + (sobel - 8) * 0.38) * strength)));

      bd[idx * 4] = v;
      bd[idx * 4 + 1] = v;
      bd[idx * 4 + 2] = v;
      bd[idx * 4 + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Generates v2 streak-free rectified Front+Back UV Texture Atlas (1024x512),
 * seamless mirror-tiled fabric swatch (256x256) for sleeves/collars/trims,
 * and gentle tactile Sobel/luminance bump maps purely in browser Canvas.
 */
export async function buildClientGarmentTextures(
  frontUrl: string,
  backUrl?: string | null,
  maxWidth = 1024
): Promise<TexturePrepResponse> {
  const panelSize = Math.max(256, Math.min(512, Math.floor(maxWidth / 2)));
  const atlasW = panelSize * 2;
  const atlasH = panelSize;
  const swatchSz = 256;

  const frontImg = await loadHtmlImage(frontUrl);
  let loadedBackImg: HTMLImageElement | null = null;
  if (backUrl && isRealGarmentImage(backUrl)) {
    loadedBackImg = await loadHtmlImage(backUrl).catch(() => null);
  }

  const frontRect = rectifyGarmentPanel(frontImg, panelSize, false, loadedBackImg);

  let backPixels: Uint8ClampedArray;
  let hasBackView = false;

  if (loadedBackImg) {
    try {
      backPixels = rectifyGarmentPanel(loadedBackImg, panelSize, true).panel;
      hasBackView = true;
    } catch {
      backPixels = new Uint8ClampedArray(panelSize * panelSize * 4);
    }
  } else {
    backPixels = new Uint8ClampedArray(panelSize * panelSize * 4);
  }

  if (!hasBackView) {
    // Mirror front drape + gently blend seamless cloth swatch for natural back look
    for (let y = 0; y < panelSize; y++) {
      const sy = y % swatchSz;
      for (let x = 0; x < panelSize; x++) {
        const srcX = panelSize - 1 - x;
        const sIdx = (y * panelSize + srcX) * 4;
        const tIdx = (sy * swatchSz + (x % swatchSz)) * 4;
        const dIdx = (y * panelSize + x) * 4;
        backPixels[dIdx] = Math.round(frontRect.panel[sIdx] * 0.70 + frontRect.swatch[tIdx] * 0.30);
        backPixels[dIdx + 1] = Math.round(frontRect.panel[sIdx + 1] * 0.70 + frontRect.swatch[tIdx + 1] * 0.30);
        backPixels[dIdx + 2] = Math.round(frontRect.panel[sIdx + 2] * 0.70 + frontRect.swatch[tIdx + 2] * 0.30);
        backPixels[dIdx + 3] = 255;
      }
    }
  }

  // Combine Front (left) + Back (right) into 1024x512 atlas
  const atlasCanvas = document.createElement('canvas');
  atlasCanvas.width = atlasW;
  atlasCanvas.height = atlasH;
  const actx = atlasCanvas.getContext('2d')!;
  const atlasImgData = actx.createImageData(atlasW, atlasH);
  const ad = atlasImgData.data;

  for (let y = 0; y < atlasH; y++) {
    for (let x = 0; x < panelSize; x++) {
      const src = (y * panelSize + x) * 4;
      const dstF = (y * atlasW + x) * 4;
      const dstB = (y * atlasW + panelSize + x) * 4;
      ad[dstF] = frontRect.panel[src];
      ad[dstF + 1] = frontRect.panel[src + 1];
      ad[dstF + 2] = frontRect.panel[src + 2];
      ad[dstF + 3] = 255;

      ad[dstB] = backPixels[src];
      ad[dstB + 1] = backPixels[src + 1];
      ad[dstB + 2] = backPixels[src + 2];
      ad[dstB + 3] = 255;
    }
  }
  actx.putImageData(atlasImgData, 0, 0);

  // Build color-matched seamless sleeve/trim fabric swatch (256x256)
  const swatchCanvas = document.createElement('canvas');
  swatchCanvas.width = swatchSz;
  swatchCanvas.height = swatchSz;
  const sctx = swatchCanvas.getContext('2d')!;
  const swatchImgData = sctx.createImageData(swatchSz, swatchSz);
  const sd = swatchImgData.data;

  const [dr, dg, db] = frontRect.dominantRgb;
  const [sr, sg, sb] = frontRect.sleeveRgb;
  let meanR = 0, meanG = 0, meanB = 0;
  const nPx = swatchSz * swatchSz;
  for (let i = 0; i < nPx; i++) {
    meanR += frontRect.swatch[i * 4];
    meanG += frontRect.swatch[i * 4 + 1];
    meanB += frontRect.swatch[i * 4 + 2];
  }
  meanR /= nPx;
  meanG /= nPx;
  meanB /= nPx;
  const deltaR = sr - meanR;
  const deltaG = sg - meanG;
  const deltaB = sb - meanB;
  const applyTint = Math.abs(deltaR) + Math.abs(deltaG) + Math.abs(deltaB) >= 4;

  for (let i = 0; i < nPx; i++) {
    const idx = i * 4;
    if (applyTint) {
      sd[idx] = Math.max(0, Math.min(255, Math.round(frontRect.swatch[idx] + deltaR * 0.92)));
      sd[idx + 1] = Math.max(0, Math.min(255, Math.round(frontRect.swatch[idx + 1] + deltaG * 0.92)));
      sd[idx + 2] = Math.max(0, Math.min(255, Math.round(frontRect.swatch[idx + 2] + deltaB * 0.92)));
    } else {
      sd[idx] = frontRect.swatch[idx];
      sd[idx + 1] = frontRect.swatch[idx + 1];
      sd[idx + 2] = frontRect.swatch[idx + 2];
    }
    sd[idx + 3] = 255;
  }
  sctx.putImageData(swatchImgData, 0, 0);

  const bumpCanvas = generateSobelBumpCanvas(ad, atlasW, atlasH, 0.72);
  const swatchBumpCanvas = generateSobelBumpCanvas(sd, swatchSz, swatchSz, 0.62);

  return {
    engine: 'Client Canvas v3 (Anatomical UV Rectifier + Print-Free Cloth Swatch)',
    textureAtlasUrl: encodeCanvas(atlasCanvas, true, 0.86),
    bumpMapUrl: encodeCanvas(bumpCanvas, true, 0.82),
    fabricSwatchUrl: encodeCanvas(swatchCanvas, true, 0.86),
    fabricBumpUrl: encodeCanvas(swatchBumpCanvas, true, 0.82),
    dominantHex: rgbToHex(dr, dg, db),
    sleeveHex: rgbToHex(sr, sg, sb),
    atlasWidth: atlasW,
    atlasHeight: atlasH,
    hasBackView,
    atlasVersion: 3,
  };
}

/**
 * Composes a 1024x1024 sewing-pattern texture aligned to `/models/tshirt.glb`'s 5 native UV islands:
 *  - Base (all islands: sleeves u=[0.015..0.754], v=[0.723..0.937], collar v=[0.944..0.981]):
 *    seamless mirror-tiled real garment cloth swatch (with sleeve color match & subtle collar shade)
 *  - Front torso island (u=[0.015..0.500], v=[0.018..0.719], front neck at v=0.105, hem at v=0.699)
 *  - Back torso island  (u=[0.505..0.989], v=[0.021..0.719], back neck at v=0.055, hem at v=0.702)
 * Must be applied with `texture.flipY = false` (standard glTF UV origin = top-left).
 */
export async function buildTshirtPatternTexture(
  atlasUrl: string,
  fabricSwatchUrl?: string | null
): Promise<string> {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const atlasImg = await loadHtmlImage(atlasUrl);
  const halfW = Math.max(1, Math.floor(atlasImg.width / 2));
  const atlasH = Math.max(1, atlasImg.height);

  // 1. Tile seamless real fabric swatch across the entire 1024x1024 pattern sheet (sleeves, collar, side seams)
  if (fabricSwatchUrl && isRealGarmentImage(fabricSwatchUrl)) {
    try {
      const swatchImg = await loadHtmlImage(fabricSwatchUrl);
      const tile = 256;
      for (let ty = 0; ty < size; ty += tile) {
        for (let tx = 0; tx < size; tx += tile) {
          ctx.drawImage(swatchImg, tx, ty, tile, tile);
        }
      }
    } catch {
      ctx.drawImage(atlasImg, 0, 0, halfW, atlasH, 0, 0, size, size);
    }
  } else {
    // Fallback: tile central fabric sample from atlas
    ctx.drawImage(atlasImg, Math.floor(halfW * 0.2), Math.floor(atlasH * 0.5), Math.floor(halfW * 0.6), Math.floor(atlasH * 0.4), 0, 0, size, size);
  }

  // Helper to composite a feathered front/back panel smoothly onto the seamless cloth base
  const drawFeatheredPanel = (
    srcX: number,
    srcW: number,
    dstX: number,
    dstY: number,
    dstW: number,
    dstH: number
  ) => {
    const tmp = document.createElement('canvas');
    tmp.width = dstW;
    tmp.height = dstH;
    const tctx = tmp.getContext('2d')!;
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(atlasImg, srcX, 0, srcW, atlasH, 0, 0, dstW, dstH);

    // Gentle edge fade (top & sides) so shoulder seams and side seams blend invisibly into the fabric swatch
    tctx.globalCompositeOperation = 'destination-in';
    const padX = Math.round(dstW * 0.05);
    const padTop = Math.round(dstH * 0.04);

    // Horizontal mask
    const gx = tctx.createLinearGradient(0, 0, dstW, 0);
    gx.addColorStop(0, 'rgba(0,0,0,0)');
    gx.addColorStop(padX / dstW, 'rgba(0,0,0,1)');
    gx.addColorStop(1 - padX / dstW, 'rgba(0,0,0,1)');
    gx.addColorStop(1, 'rgba(0,0,0,0)');
    tctx.fillStyle = gx;
    tctx.fillRect(0, 0, dstW, dstH);

    // Top fade mask
    const gy = tctx.createLinearGradient(0, 0, 0, dstH);
    gy.addColorStop(0, 'rgba(0,0,0,0)');
    gy.addColorStop(padTop / dstH, 'rgba(0,0,0,1)');
    gy.addColorStop(1, 'rgba(0,0,0,1)');
    tctx.fillStyle = gy;
    tctx.fillRect(0, 0, dstW, dstH);

    ctx.drawImage(tmp, dstX, dstY);
  };

  // 2. Front torso island (aligned to front neck v=0.105 -> hem v=0.700, side-to-side u=0.05..0.465)
  drawFeatheredPanel(0, halfW, 50, 96, 428, 624);

  // 3. Back torso island (aligned to back neck v=0.055 -> hem v=0.702, side-to-side u=0.54..0.955)
  drawFeatheredPanel(halfW, atlasImg.width - halfW, 548, 62, 428, 658);

  // 4. Subtle ribbed shade on the collar strip (v in [0.94..1.00] -> y in [962..1024])
  ctx.fillStyle = 'rgba(0, 0, 0, 0.045)';
  ctx.fillRect(0, 960, size, 64);

  return encodeCanvas(canvas, true, 0.88);
}

/**
 * Calls FastAPI `/ml/texture-prep` when available, with identical v2 browser Canvas fallback.
 */
export async function prepareGarmentTexturesAuto(
  frontUrl: string,
  backUrl?: string | null
): Promise<TexturePrepResponse> {
  try {
    const res = await fetch('/api/ai/texture-prep', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        frontImage: frontUrl,
        backImage: backUrl || undefined,
        maxSize: 1024,
        preferWebp: true,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.textureAtlasUrl && data.bumpMapUrl && !data.fallback && Number(data.atlasVersion || 0) >= 3) {
        return data as TexturePrepResponse;
      }
    }
  } catch {
    // Fallback below
  }
  return buildClientGarmentTextures(frontUrl, backUrl, 1024);
}

/**
 * Generates a realistic textured studio Front + Back sample blazer pair so users can
 * immediately test multi-view SOD cutout, UV atlas baking, and Sobel bump mapping.
 */
export function createSampleFrontBackPhotos(): { front: string; back: string } {
  const drawView = (isBack: boolean) => {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 560;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = '#EFECE6';
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(142, 105);
    ctx.lineTo(200, 82);
    ctx.lineTo(240, isBack ? 94 : 132);
    ctx.lineTo(280, 82);
    ctx.lineTo(338, 105);
    ctx.lineTo(412, 286);
    ctx.lineTo(354, 304);
    ctx.lineTo(322, 204);
    ctx.lineTo(326, 468);
    ctx.lineTo(154, 468);
    ctx.lineTo(158, 204);
    ctx.lineTo(126, 304);
    ctx.lineTo(68, 286);
    ctx.closePath();

    const grad = ctx.createLinearGradient(120, 90, 360, 470);
    grad.addColorStop(0, '#E83A21');
    grad.addColorStop(0.5, '#D43019');
    grad.addColorStop(1, '#B82612');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1.4;
    for (let i = -560; i < 960; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 560, 560);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(20,10,10,0.12)';
    for (let i = -560; i < 960; i += 12) {
      ctx.beginPath();
      ctx.moveTo(i + 3, 0);
      ctx.lineTo(i + 563, 560);
      ctx.stroke();
    }

    if (!isBack) {
      ctx.fillStyle = '#A8200E';
      ctx.beginPath();
      ctx.moveTo(200, 82); ctx.lineTo(240, 215); ctx.lineTo(186, 178); ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(280, 82); ctx.lineTo(240, 215); ctx.lineTo(294, 178); ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(24,24,27,0.42)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(240, 215);
      ctx.lineTo(240, 468);
      ctx.stroke();

      [255, 315].forEach(by => {
        ctx.fillStyle = '#18181B';
        ctx.beginPath();
        ctx.arc(226, by, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      ctx.fillStyle = '#9C1C0B';
      ctx.fillRect(172, 336, 48, 12);
      ctx.fillRect(260, 336, 48, 12);
    } else {
      ctx.strokeStyle = 'rgba(24,24,27,0.34)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(240, 96); ctx.lineTo(240, 468);
      ctx.moveTo(156, 142); ctx.lineTo(324, 142);
      ctx.moveTo(192, 142); ctx.quadraticCurveTo(198, 290, 186, 468);
      ctx.moveTo(288, 142); ctx.quadraticCurveTo(282, 290, 294, 468);
      ctx.stroke();

      ctx.fillStyle = '#18181B';
      ctx.fillRect(222, 110, 36, 10);
    }
    ctx.restore();

    ctx.strokeStyle = '#6B1307';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(142, 105);
    ctx.lineTo(200, 82);
    ctx.lineTo(240, isBack ? 94 : 132);
    ctx.lineTo(280, 82);
    ctx.lineTo(338, 105);
    ctx.lineTo(412, 286);
    ctx.lineTo(354, 304);
    ctx.lineTo(322, 204);
    ctx.lineTo(326, 468);
    ctx.lineTo(154, 468);
    ctx.lineTo(158, 204);
    ctx.lineTo(126, 304);
    ctx.lineTo(68, 286);
    ctx.closePath();
    ctx.stroke();

    return c.toDataURL('image/png');
  };

  return { front: drawView(false), back: drawView(true) };
}

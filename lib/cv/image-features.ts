/** Classic computer vision on a grey image, written out in plain arrays so the same code runs in the browser (before an upload)
 *  and on the server (the audit): focus and exposure measures, and a perceptual hash for finding the same picture again. */

export interface Gray {
  data: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

export interface ImageStats {
  /** Variance of the Laplacian: how much fine detail there is. */
  lapVar: number;
  /** The same at half the size: a blurred picture loses its fine detail but keeps the coarse one. */
  lapVarHalf: number;
  /** Mean squared Sobel gradient. */
  tenengrad: number;
  /** Share of pixels on an edge. */
  edgeShare: number;
  contrast: number;
  brightness: number;
}

/** The size the analysis works at: big enough to see text, small enough to be fast. */
export const ANALYSIS_WIDTH = 800;

/** Halves the picture by averaging 2x2 blocks. */
export function halve(g: Gray): Gray {
  const w = Math.floor(g.width / 2);
  const h = Math.floor(g.height / 2);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 2 * y * g.width + 2 * x;
      out[y * w + x] = (g.data[i] + g.data[i + 1] + g.data[i + g.width] + g.data[i + g.width + 1]) >> 2;
    }
  }
  return { data: out, width: w, height: h };
}

function laplacianVariance(g: Gray): number {
  const { data, width: w, height: h } = g;
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

export function imageStats(g: Gray): ImageStats {
  const { data, width: w, height: h } = g;
  let tenSum = 0;
  let edges = 0;
  let n = 0;
  let sum = 0;
  let sumSq = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = data[i - w + 1] + 2 * data[i + 1] + data[i + w + 1] - data[i - w - 1] - 2 * data[i - 1] - data[i + w - 1];
      const gy = data[i + w - 1] + 2 * data[i + w] + data[i + w + 1] - data[i - w - 1] - 2 * data[i - w] - data[i - w + 1];
      const m = gx * gx + gy * gy;
      tenSum += m;
      if (m > 120 * 120) edges++;
      const v = data[i];
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  const mean = n ? sum / n : 0;
  return {
    lapVar: laplacianVariance(g),
    lapVarHalf: laplacianVariance(halve(g)),
    tenengrad: n ? tenSum / n : 0,
    edgeShare: n ? edges / n : 0,
    contrast: n ? Math.sqrt(Math.max(sumSq / n - mean * mean, 0)) : 0,
    brightness: mean,
  };
}

export const BLUR_FEATURES = ["log_detail", "detail_loss", "log_gradient", "edge_share", "contrast", "brightness"];

/** What the blur model reads. `detail_loss` is the drop from half-size to full-size detail: near zero or negative when the picture
 *  has been smoothed, and it does not depend on how busy the picture is. */
export function blurFeatureVector(s: ImageStats): number[] {
  return [Math.log1p(s.lapVar), Math.log1p(s.lapVar) - Math.log1p(s.lapVarHalf), Math.log1p(s.tenengrad), s.edgeShare * 10, s.contrast / 64, s.brightness / 128];
}

// ---------- perceptual hash ----------

/** A 64-bit "difference hash": the picture shrunk to 9x8, each bit says whether a pixel is brighter than its right neighbour.
 *  The same picture resized, recompressed or brightened gives (almost) the same bits. Returned as 16 hex characters. */
export function dHash(g: Gray): string {
  const W = 9;
  const H = 8;
  const cells = new Float64Array(W * H);
  for (let cy = 0; cy < H; cy++) {
    const y0 = Math.floor((cy * g.height) / H);
    const y1 = Math.max(Math.floor(((cy + 1) * g.height) / H), y0 + 1);
    for (let cx = 0; cx < W; cx++) {
      const x0 = Math.floor((cx * g.width) / W);
      const x1 = Math.max(Math.floor(((cx + 1) * g.width) / W), x0 + 1);
      let s = 0;
      let c = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) (s += g.data[y * g.width + x]), c++;
      cells[cy * W + cx] = s / c;
    }
  }
  let bits = "";
  for (let y = 0; y < H; y++) for (let x = 0; x < W - 1; x++) bits += cells[y * W + x] > cells[y * W + x + 1] ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hamming(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

/** A hash of a nearly blank or flat picture matches every other blank picture: such hashes are left out of duplicate search. */
export function isInformative(s: ImageStats): boolean {
  return s.contrast > 12 && s.edgeShare > 0.0005;
}

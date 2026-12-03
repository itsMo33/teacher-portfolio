import { describe, expect, it } from "vitest";
import { blurFeatureVector, dHash, hamming, imageStats, isInformative, type Gray } from "./image-features";
import { mulberry32 } from "../ml/logistic";

/** A page-like picture: dark "text" strokes on a light background, drawn from a seed. */
function page(seed: number, w = 400, h = 300): Gray {
  const rand = mulberry32(seed);
  const data = new Uint8Array(w * h).fill(235);
  for (let line = 0; line < 14; line++) {
    const y = 15 + line * 19;
    let x = 20;
    while (x < w - 30) {
      const len = 6 + Math.floor(rand() * 26);
      for (let yy = y; yy < y + 7; yy++) for (let xx = x; xx < Math.min(x + len, w - 20); xx++) data[yy * w + xx] = 40;
      x += len + 5;
    }
  }
  return { data, width: w, height: h };
}

function boxBlur(g: Gray, radius: number): Gray {
  const { width: w, height: h } = g;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let c = 0;
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const yy = y + dy;
        const xx = x + dx;
        if (yy >= 0 && yy < h && xx >= 0 && xx < w) (s += g.data[yy * w + xx]), c++;
      }
      out[y * w + x] = s / c;
    }
  }
  return { data: out, width: w, height: h };
}

describe("image statistics", () => {
  it("a blurred page has less fine detail and a lower detail score", () => {
    const sharp = imageStats(page(1));
    const blurred = imageStats(boxBlur(page(1), 3));
    expect(blurred.lapVar).toBeLessThan(sharp.lapVar / 4);
    const [, lossSharp] = blurFeatureVector(sharp);
    const [, lossBlurred] = blurFeatureVector(blurred);
    expect(lossBlurred).toBeLessThan(lossSharp);
  });

  it("brightness and contrast read what is there", () => {
    const dark = imageStats({ data: new Uint8Array(100 * 100).fill(20), width: 100, height: 100 });
    expect(dark.brightness).toBeCloseTo(20, 0);
    expect(dark.contrast).toBeCloseTo(0, 0);
    expect(isInformative(dark)).toBe(false);
    expect(isInformative(imageStats(page(2)))).toBe(true);
  });
});

describe("perceptual hash", () => {
  it("is the same for the same picture, and survives a mild blur and a brightness change", () => {
    const a = page(3);
    const brighter: Gray = { ...a, data: a.data.map((v) => Math.min(255, v + 15)) };
    expect(hamming(dHash(a), dHash(a))).toBe(0);
    expect(hamming(dHash(a), dHash(brighter))).toBeLessThanOrEqual(4);
    expect(hamming(dHash(a), dHash(boxBlur(a, 1)))).toBeLessThanOrEqual(8);
  });

  it("is far apart for different pages", () => {
    const ds = [11, 12, 13, 14, 15, 16].map((s) => dHash(page(s)));
    let min = 64;
    for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) min = Math.min(min, hamming(ds[i], ds[j]));
    expect(min).toBeGreaterThan(6);
  });

  it("hamming counts differing bits", () => {
    expect(hamming("0000000000000000", "000000000000000f")).toBe(4);
    expect(dHash(page(5))).toHaveLength(16);
  });
});

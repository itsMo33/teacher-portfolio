import "server-only";
import sharp from "sharp";
import { blurFeatureVector, dHash, imageStats, isInformative } from "@/lib/cv/image-features";
import { toGray } from "@/lib/cv/server";
import { predictProba } from "@/lib/ml/logistic";
import quality from "@/lib/cv/models/image-quality.json";

/** What the reviewing model sees in a picture: how sharp it is, whether it looks like a page of a document or a photo,
 *  how big it is, and its perceptual hash (to find the same picture among files already judged). */
export interface VisualFeatures {
  blur: number; // the blur model's probability, 0..1
  detail: number; // log(1 + Laplacian variance)
  contrast: number;
  brightness: number;
  edgeShare: number;
  /** share of near-white pixels: high for a page of text, low for a photo */
  whiteShare: number;
  /** mean colour saturation 0..1: low for scans and screenshots of documents, high for photos */
  saturation: number;
  megapixels: number;
  aspect: number; // width / height
  hash: string;
  informative: boolean;
}

export async function visualFeatures(buffer: Buffer): Promise<VisualFeatures> {
  const meta = await sharp(buffer, { failOn: "none" }).rotate().metadata();
  const gray = await toGray(buffer);
  const stats = imageStats(gray);
  let white = 0;
  for (let i = 0; i < gray.data.length; i++) if (gray.data[i] >= 200) white++;

  const { data: rgb } = await sharp(buffer, { failOn: "none" }).rotate().resize(64, 64, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  let sat = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const mx = Math.max(rgb[i], rgb[i + 1], rgb[i + 2]);
    const mn = Math.min(rgb[i], rgb[i + 1], rgb[i + 2]);
    sat += mx === 0 ? 0 : (mx - mn) / mx;
  }
  const width = meta.width ?? gray.width;
  const height = meta.height ?? gray.height;
  return {
    blur: predictProba(quality.model, blurFeatureVector(stats)),
    detail: Math.log1p(stats.lapVar),
    contrast: stats.contrast / 64,
    brightness: stats.brightness / 128,
    edgeShare: stats.edgeShare * 10,
    whiteShare: white / gray.data.length,
    saturation: sat / (rgb.length / 3),
    megapixels: (width * height) / 1e6,
    aspect: width / height,
    hash: dHash(gray),
    informative: isInformative(stats),
  };
}

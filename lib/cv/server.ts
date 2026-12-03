import "server-only";
import sharp from "sharp";
import { ANALYSIS_WIDTH, dHash, imageStats, isInformative, type Gray, type ImageStats } from "@/lib/cv/image-features";

/** Decodes any picture the app accepts to a grey image of at most ANALYSIS_WIDTH pixels wide, turned upright by its camera data. */
export async function toGray(buffer: Buffer, maxWidth = ANALYSIS_WIDTH): Promise<Gray> {
  const { data, info } = await sharp(buffer, { failOn: "none" }).rotate().resize({ width: maxWidth, withoutEnlargement: true }).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
}

export interface ImageAnalysis {
  stats: ImageStats;
  hash: string;
  informative: boolean;
  width: number;
  height: number;
}

export async function analyzeImage(buffer: Buffer): Promise<ImageAnalysis> {
  const meta = await sharp(buffer, { failOn: "none" }).rotate().metadata();
  const gray = await toGray(buffer);
  const stats = imageStats(gray);
  return { stats, hash: dHash(gray), informative: isInformative(stats), width: meta.width ?? gray.width, height: meta.height ?? gray.height };
}

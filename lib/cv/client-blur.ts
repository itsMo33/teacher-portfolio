import { ANALYSIS_WIDTH, blurFeatureVector, imageStats } from "@/lib/cv/image-features";
import { predictProba } from "@/lib/ml/logistic";
import quality from "@/lib/cv/models/image-quality.json";

/** Checks a picture in the browser, before it is uploaded: nothing leaves the device. Returns the model's probability that the
 *  picture is out of focus, or null when it cannot be read (then the upload simply goes on). */
export async function blurProbability(file: File): Promise<number | null> {
  if (!/^image\/(jpeg|png)$/.test(file.type)) return null;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, ANALYSIS_WIDTH / bitmap.width);
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const gray = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = (rgba[4 * i] * 299 + rgba[4 * i + 1] * 587 + rgba[4 * i + 2] * 114) / 1000;
    return predictProba(quality.model, blurFeatureVector(imageStats({ data: gray, width: w, height: h })));
  } catch {
    return null;
  }
}

export const BLUR_ALARM = quality.threshold;

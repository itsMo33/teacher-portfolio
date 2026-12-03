/** The reviewing assistant's features and neighbour search, shared by the training script and the live scoring. Pure: no database. */
import { hamming } from "@/lib/cv/image-features";

export interface ReviewItem {
  id: string;
  teacherId: string;
  slot: string; // "category:subcategory"
  mime: string;
  uploadedAt: string;
  /** the reviewer's verdict, when it is known */
  verdict: "accepted" | "needs_revision" | null;
  note: string | null;
  visual: {
    blur: number;
    detail: number;
    contrast: number;
    brightness: number;
    edgeShare: number;
    whiteShare: number;
    saturation: number;
    megapixels: number;
    aspect: number;
    hash: string;
    informative: boolean;
  } | null;
}

export const NEAR = 6; // out of 64 bits

export function isImage(item: ReviewItem): boolean {
  return item.mime.startsWith("image/");
}

/** The nearest earlier-judged picture of another teacher in the same section: how close a copy of an accepted one is, and of a
 *  sent-back one. Pictures of the same teacher are left out so that, when a teacher's rows are being judged, nothing about that
 *  teacher's own verdicts leaks in. */
export function neighbours(item: ReviewItem, reference: ReviewItem[]): { acceptedDistance: number; revisionDistance: number } {
  let acc = 64;
  let rev = 64;
  if (item.visual?.informative) {
    for (const r of reference) {
      if (r.id === item.id || r.teacherId === item.teacherId || !r.visual?.informative || r.slot !== item.slot || !r.verdict) continue;
      const d = hamming(item.visual.hash, r.visual.hash);
      if (r.verdict === "accepted") acc = Math.min(acc, d);
      else rev = Math.min(rev, d);
    }
  }
  return { acceptedDistance: acc, revisionDistance: rev };
}

/** The slots that have enough pictures for the model to learn a rule of their own (the rule is usually "this section wants a PDF
 *  report, not a photo"). */
export function ruleSlots(items: ReviewItem[], minImages = 12): string[] {
  const count = new Map<string, number>();
  for (const i of items) if (isImage(i)) count.set(i.slot, (count.get(i.slot) ?? 0) + 1);
  return [...count].filter(([, n]) => n >= minImages).map(([s]) => s).sort();
}

export function featureNames(slots: string[]): string[] {
  return [
    "is_image",
    "is_pdf",
    ...slots.map((s) => `image_in:${s}`),
    "blur",
    "detail",
    "contrast",
    "brightness",
    "edge_share",
    "white_share",
    "saturation",
    "log_megapixels",
    "aspect",
    "near_accepted",
    "near_revision",
  ];
}

export function featureVector(item: ReviewItem, slots: string[], reference: ReviewItem[]): number[] {
  const img = isImage(item);
  const v = item.visual;
  const n = img ? neighbours(item, reference) : { acceptedDistance: 64, revisionDistance: 64 };
  return [
    img ? 1 : 0,
    item.mime === "application/pdf" ? 1 : 0,
    ...slots.map((s) => (img && item.slot === s ? 1 : 0)),
    img && v ? v.blur : 0,
    img && v ? v.detail : 0,
    img && v ? v.contrast : 0,
    img && v ? v.brightness : 0,
    img && v ? v.edgeShare : 0,
    img && v ? v.whiteShare : 0,
    img && v ? v.saturation : 0,
    img && v ? Math.log(v.megapixels + 0.1) : 0,
    img && v ? Math.min(v.aspect, 3) : 0,
    n.acceptedDistance <= NEAR ? 1 : 0,
    n.revisionDistance <= NEAR ? 1 : 0,
  ];
}

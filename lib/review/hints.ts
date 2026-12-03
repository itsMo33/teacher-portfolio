import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { reviewSectionLabel, type ReviewFile } from "@/lib/weekly-review";
import { loadAudit } from "@/lib/cv/audit-store";
import quality from "@/lib/cv/models/image-quality.json";

/** What the reviewer is told about each file, from his own past verdicts and from what the picture audit saw.
 *  It is advice for ordering and saving typing: the decision stays his. (A trained model could not beat the file-type rule
 *  on these verdicts, see docs/review-assistant.md, so this is the rule and its history, stated openly.) */
export interface FileHint {
  lane: "likely_accept" | "look";
  text: string;
  /** a picture the audit found out of focus */
  blurry: boolean;
  /** notes he used before for sent-back files of this section, most frequent first */
  suggestedNotes: string[];
}

type Kind = "image" | "document";
const kindOf = (mime: string): Kind => (mime.startsWith("image/") ? "image" : "document");

interface History {
  byKind: Record<Kind, { n: number; back: number }>;
  byCell: Map<string, { n: number; back: number }>;
  notes: Map<string, Map<string, number>>;
}

async function loadHistory(): Promise<History> {
  const h: History = { byKind: { image: { n: 0, back: 0 }, document: { n: 0, back: 0 } }, byCell: new Map(), notes: new Map() };
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin
      .from("attachments")
      .select("category, subcategory, mime_type, review_status, review_note")
      .is("deleted_at", null)
      .not("review_status", "is", null)
      .order("id")
      .range(from, from + 999);
    for (const r of (data ?? []) as { category: string; subcategory: string | null; mime_type: string | null; review_status: string; review_note: string | null }[]) {
      const kind = kindOf(r.mime_type ?? "");
      const label = reviewSectionLabel(r.category, r.subcategory);
      const back = r.review_status === "needs_revision" ? 1 : 0;
      h.byKind[kind].n++;
      h.byKind[kind].back += back;
      const key = `${label}|${kind}`;
      const cell = h.byCell.get(key) ?? { n: 0, back: 0 };
      cell.n++;
      cell.back += back;
      h.byCell.set(key, cell);
      if (back && r.review_note?.trim()) {
        const m = h.notes.get(label) ?? new Map<string, number>();
        const note = r.review_note.trim();
        m.set(note, (m.get(note) ?? 0) + 1);
        h.notes.set(label, m);
      }
    }
    if ((data ?? []).length < 1000) break;
  }
  return h;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Hints for the files that have no verdict yet. */
export async function buildHints(files: ReviewFile[]): Promise<{ hints: Record<string, FileHint>; documentShare: string }> {
  const open = files.filter((f) => f.kind === "attachment" && !f.reviewStatus);
  if (open.length === 0) return { hints: {}, documentShare: "" };
  const [history, audit] = await Promise.all([loadHistory(), loadAudit()]);
  const out: Record<string, FileHint> = {};
  for (const f of open) {
    const kind = kindOf(f.mimeType);
    const all = history.byKind[kind];
    const cell = history.byCell.get(`${f.sectionLabel}|${kind}`);
    const cellRate = cell && cell.n >= 8 ? cell.back / cell.n : null;
    const allRate = all.n ? all.back / all.n : 0;
    const blurry = kind === "image" && (audit.entries[f.id]?.b ?? 0) >= quality.threshold;
    const notes = [...(history.notes.get(f.sectionLabel) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => n);

    let lane: FileHint["lane"] = "look";
    let text: string;
    if (kind === "document") {
      // PDF and Word: the great majority were accepted
      lane = allRate <= 0.03 && (cellRate === null || cellRate <= 0.05) ? "likely_accept" : "look";
      text = `ملفات PDF وWord سابقًا: أُعيد ${pct(allRate)} فقط (${all.back} من ${all.n})${cellRate !== null ? ` · في هذا القسم ${pct(cellRate)}` : ""}`;
    } else {
      text = `الصور سابقًا: أُعيد ${pct(allRate)} منها (${all.back} من ${all.n})${cellRate !== null ? ` · في هذا القسم ${pct(cellRate)} (${cell!.back} من ${cell!.n})` : ""}`;
    }
    out[f.id] = { lane, text, blurry, suggestedNotes: notes };
  }
  const docs = history.byKind.document;
  return { hints: out, documentShare: docs.n ? pct(docs.back / docs.n) : "" };
}

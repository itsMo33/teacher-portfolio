import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PORTFOLIO_BUCKET } from "@/lib/supabase/storage";
import { canReview } from "@/lib/weekly-review";
import { analyzeImage } from "@/lib/cv/server";
import { blurFeatureVector } from "@/lib/cv/image-features";
import { predictProba } from "@/lib/ml/logistic";
import { loadAudit, saveAudit } from "@/lib/cv/audit-store";
import quality from "@/lib/cv/models/image-quality.json";

export const maxDuration = 60;

const BATCH = 24;
const CONCURRENCY = 4;

/** Looks at the next batch of uploaded pictures that were not audited yet, and saves what it finds. */
export async function POST() {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const audit = await loadAudit();
  const done = new Set([...Object.keys(audit.entries), ...audit.failed]);

  const todo: { id: string; file_path: string }[] = [];
  let total = 0;
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin.from("attachments").select("id, file_path").is("deleted_at", null).in("mime_type", ["image/jpeg", "image/png"]).order("id").range(from, from + 999);
    for (const r of (data ?? []) as { id: string; file_path: string }[]) {
      total++;
      if (!done.has(r.id)) todo.push(r);
    }
    if ((data ?? []).length < 1000) break;
  }

  const batch = todo.slice(0, BATCH);
  for (let i = 0; i < batch.length; i += CONCURRENCY) {
    await Promise.all(
      batch.slice(i, i + CONCURRENCY).map(async (r) => {
        try {
          const { data, error } = await supabaseAdmin.storage.from(PORTFOLIO_BUCKET).download(r.file_path);
          if (error || !data) throw new Error("download");
          const a = await analyzeImage(Buffer.from(await data.arrayBuffer()));
          audit.entries[r.id] = {
            b: Math.round(predictProba(quality.model, blurFeatureVector(a.stats)) * 1000) / 1000,
            br: Math.round(a.stats.brightness),
            w: a.width,
            h: a.height,
            hash: a.hash,
            inf: a.informative ? 1 : 0,
          };
        } catch {
          audit.failed.push(r.id);
        }
      }),
    );
  }
  if (batch.length > 0) await saveAudit(audit);
  return NextResponse.json({ scanned: batch.length, remaining: todo.length - batch.length, total, audited: Object.keys(audit.entries).length });
}

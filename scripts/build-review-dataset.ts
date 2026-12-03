/**
 * Reads every uploaded picture once and keeps its visual features in .cache/review-image-features.json, so the training
 * experiments do not download the pictures again.
 * Run:  npx tsx --conditions react-server --env-file=.env.local scripts/build-review-dataset.ts
 */
import fs from "fs";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PORTFOLIO_BUCKET } from "@/lib/supabase/storage";
import { visualFeatures, type VisualFeatures } from "@/lib/review/visual-features";

const OUT = ".cache/review-image-features.json";

async function main() {
  fs.mkdirSync(".cache", { recursive: true });
  const done: Record<string, VisualFeatures> = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  const rows: { id: string; file_path: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin.from("attachments").select("id, file_path").is("deleted_at", null).in("mime_type", ["image/jpeg", "image/png"]).order("id").range(from, from + 999);
    rows.push(...((data ?? []) as typeof rows));
    if ((data ?? []).length < 1000) break;
  }
  const todo = rows.filter((r) => !done[r.id]);
  console.log(`pictures: ${rows.length}, to read: ${todo.length}`);
  let failed = 0;
  for (let i = 0; i < todo.length; i += 6) {
    await Promise.all(
      todo.slice(i, i + 6).map(async (r) => {
        try {
          const { data, error } = await supabaseAdmin.storage.from(PORTFOLIO_BUCKET).download(r.file_path);
          if (error || !data) throw new Error("download");
          done[r.id] = await visualFeatures(Buffer.from(await data.arrayBuffer()));
        } catch {
          failed++;
        }
      }),
    );
    if ((i / 6) % 10 === 9) fs.writeFileSync(OUT, JSON.stringify(done));
  }
  fs.writeFileSync(OUT, JSON.stringify(done));
  console.log(`saved ${Object.keys(done).length} (failed ${failed})`);
  process.exit(0);
}

main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});

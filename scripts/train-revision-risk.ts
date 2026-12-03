/**
 * A second question for the same method: can a file's chance of being sent back for revision be told from its section and its
 * file's own traits, on teachers the model has never seen?
 * Run:  npx tsx --conditions react-server --env-file=.env.local scripts/train-revision-risk.ts
 * Writes docs/revision-risk-model.md (and a model file only if it passes the same bar as the inquiry model).
 */
import fs from "fs";
import { supabaseAdmin } from "@/lib/supabase/server";
import { fitLogistic, groupedCrossValidate, groupedPermutationPValue } from "@/lib/ml/logistic";

interface Row {
  teacher_id: string;
  category: string;
  subcategory: string | null;
  file_name: string;
  mime_type: string | null;
  uploaded_at: string;
  review_status: string;
}

async function main() {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin.from("attachments").select("teacher_id, category, subcategory, file_name, mime_type, uploaded_at, review_status").is("deleted_at", null).not("review_status", "is", null).order("id").range(from, from + 999);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const slots = [...new Set(rows.map((r) => `${r.category}:${r.subcategory ?? ""}`))].sort();
  const y: number[] = rows.map((r) => (r.review_status === "needs_revision" ? 1 : 0));
  const groups = rows.map((r) => r.teacher_id);
  const positives = y.reduce((s, v) => s + v, 0);
  const local = (r: Row) => new Date(new Date(r.uploaded_at).getTime() + 3 * 3600_000);
  const fileCols = ["is_image", "is_pdf", "log_name_len", "night_upload", "late_week_upload"];
  const fileRow = (r: Row) => [r.mime_type?.startsWith("image/") ? 1 : 0, r.mime_type === "application/pdf" ? 1 : 0, Math.log1p(r.file_name.length), local(r).getUTCHours() >= 18 || local(r).getUTCHours() < 6 ? 1 : 0, [3, 4].includes(local(r).getUTCDay()) ? 1 : 0];
  const slotRow = (r: Row) => slots.map((s) => (`${r.category}:${r.subcategory ?? ""}` === s ? 1 : 0));
  const full = rows.map((r) => [...slotRow(r), ...fileRow(r)]);
  const names = [...slots.map((s) => `slot:${s}`), ...fileCols];

  const cvOf = (X: number[][], f: string[]) => groupedCrossValidate(X, y, groups, f, { k: 5, repeats: 20, seed: 3 });
  const cvFull = cvOf(full, names);
  const cvSlot = cvOf(rows.map(slotRow), slots);
  const cvFile = cvOf(rows.map(fileRow), fileCols);
  const p = groupedPermutationPValue(full, y, groups, names, cvFull.meanAuc, { permutations: 200, seed: 2 });
  const useful = cvFull.meanAuc >= 0.6 && p < 0.05;
  if (useful) {
    fs.mkdirSync("lib/ml/models", { recursive: true });
    fs.writeFileSync("lib/ml/models/revision-risk.json", JSON.stringify({ model: fitLogistic(full, y, names), meta: { trainedAt: new Date().toISOString(), examples: rows.length, revisions: positives, cvAuc: cvFull.meanAuc, permutationP: p } }, null, 2) + "\n");
  }

  const fmt = (v: number) => v.toFixed(3);
  const rate = slots.map((s) => {
    const r = rows.filter((x) => `${x.category}:${x.subcategory ?? ""}` === s);
    return { s, n: r.length, rev: r.filter((x) => x.review_status === "needs_revision").length };
  }).filter((x) => x.rev > 0).sort((a, b) => b.rev / b.n - a.rev / a.n);
  const lines = [
    `# هل يمكن توقّع أن يحتاج ملف إلى تعديل؟ (انحدار لوجستي)`,
    ``,
    `- الملفات التي راجعتها الإدارة: ${rows.length}، منها ${positives} أُعيدت للتعديل (${((positives / rows.length) * 100).toFixed(1)}%)، من ${new Set(groups).size} معلمًا.`,
    `- الخصائص: القسم (${slots.length} قسمًا)، ونوع الملف (صورة أو PDF)، وطول اسمه، وهل رُفع ليلًا، وهل رُفع الأربعاء أو الخميس.`,
    ``,
    `## التقييم (تحقق مجمّع بحسب المعلم، 5 طيّات مكرر 20 مرة)`,
    `| النموذج | AUC |`,
    `|---|---|`,
    `| الصدفة | 0.500 |`,
    `| القسم فقط | ${fmt(cvSlot.meanAuc)} ± ${fmt(cvSlot.sdAuc)} |`,
    `| الملف فقط (النوع والاسم ووقت الرفع) | ${fmt(cvFile.meanAuc)} ± ${fmt(cvFile.sdAuc)} |`,
    `| **الكل** | **${fmt(cvFull.meanAuc)} ± ${fmt(cvFull.sdAuc)}** |`,
    ``,
    `- Brier: ${fmt(cvFull.meanBrier)} مقابل ${fmt(cvFull.baselineBrier)} لمن يقول نسبة الإعادة الأساسية دائمًا (الأقل أفضل).`,
    `- اختبار التبديل على مستوى المعلم: p = ${p.toFixed(3)}.`,
    ``,
    `## الحكم`,
    useful
      ? `- النموذج اجتاز الشرط (AUC ≥ 0.60 و p < 0.05) فحُفظ في lib/ml/models/revision-risk.json.`
      : `- **لا إشارة موثوقة**: لم يتجاوز الشرط (AUC ≥ 0.60 و p < 0.05)، فلم يُحفظ نموذج ولم يُربط بالنظام. نسب الإعادة تختلف بين الأقسام في الأرقام الخام، لكن هذا الفرق لم يصمد حين جُرّب على معلمين جدد.`,
    ``,
    `## نسب الإعادة الخام بحسب القسم (للاطلاع؛ عينات صغيرة)`,
    ...rate.map((x) => `- ${x.s}: ${x.rev} من ${x.n}`),
    ``,
  ];
  fs.writeFileSync("docs/revision-risk-model.md", lines.join("\n"));
  console.log(lines.join("\n"));
  process.exit(0);
}

main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});

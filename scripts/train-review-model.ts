/**
 * Can the reviewer's old verdicts (accepted / sent back) teach a model to tell which new files need his eyes?
 * Run:  npx tsx --conditions react-server --env-file=.env.local scripts/build-review-dataset.ts   (once)
 *       npx tsx --conditions react-server --env-file=.env.local scripts/train-review-model.ts
 *
 * Every number comes from files of teachers the model has not seen (all of a teacher's files sit in one fold), and the
 * "near a copy of an accepted / sent-back picture" features only use OTHER teachers' verdicts from the training folds.
 * Writes docs/review-assistant.md, and lib/review/models/review-model.json only if the model is worth using.
 */
import fs from "fs";
import { supabaseAdmin } from "@/lib/supabase/server";
import { auc, fitLogistic, mulberry32, predictProba, shuffle } from "@/lib/ml/logistic";
import { featureNames, featureVector, isImage, ruleSlots, type ReviewItem } from "@/lib/review/model";

interface Row {
  id: string;
  teacher_id: string;
  category: string;
  subcategory: string | null;
  mime_type: string | null;
  uploaded_at: string;
  review_status: string | null;
  review_note: string | null;
}

export async function loadItems(): Promise<ReviewItem[]> {
  const cache = JSON.parse(fs.readFileSync(".cache/review-image-features.json", "utf8")) as Record<string, ReviewItem["visual"]>;
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin.from("attachments").select("id, teacher_id, category, subcategory, mime_type, uploaded_at, review_status, review_note").is("deleted_at", null).order("id").range(from, from + 999);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  return rows.map((r) => ({
    id: r.id,
    teacherId: r.teacher_id,
    slot: `${r.category}:${r.subcategory ?? ""}`,
    mime: r.mime_type ?? "",
    uploadedAt: r.uploaded_at,
    verdict: r.review_status === "accepted" || r.review_status === "needs_revision" ? r.review_status : null,
    note: r.review_note,
    visual: cache[r.id] ?? null,
  }));
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const f3 = (v: number) => v.toFixed(3);

async function main() {
  const all = await loadItems();
  const labeled = all.filter((i) => i.verdict && (!isImage(i) || i.visual));
  const y: number[] = labeled.map((i) => (i.verdict === "needs_revision" ? 1 : 0));
  const positives = y.reduce((s, v) => s + v, 0);
  const teachers = [...new Set(labeled.map((i) => i.teacherId))];
  const slots = ruleSlots(labeled);
  const names = featureNames(slots);
  console.log(`labelled files: ${labeled.length}, sent back: ${positives}, teachers: ${teachers.length}, rule slots: ${slots.length}`);

  // repeated teacher-grouped folds; out-of-fold probabilities are averaged over the repeats
  const REPEATS = 12;
  const K = 5;
  const rand = mulberry32(99);
  const oofSum = new Array(labeled.length).fill(0);
  const aucs: number[] = [];
  const typeOnlyAucs: number[] = [];
  for (let r = 0; r < REPEATS; r++) {
    const order = shuffle(teachers, rand);
    const foldOf = new Map(order.map((t, i) => [t, i % K]));
    const oof = new Array(labeled.length).fill(0.5);
    for (let f = 0; f < K; f++) {
      const trainIdx = labeled.map((_, i) => i).filter((i) => foldOf.get(labeled[i].teacherId) !== f);
      const testIdx = labeled.map((_, i) => i).filter((i) => foldOf.get(labeled[i].teacherId) === f);
      const reference = trainIdx.map((i) => labeled[i]);
      const model = fitLogistic(
        trainIdx.map((i) => featureVector(labeled[i], slots, reference)),
        trainIdx.map((i) => y[i]),
        names,
        { l2: 2 },
      );
      for (const i of testIdx) oof[i] = predictProba(model, featureVector(labeled[i], slots, reference));
    }
    oof.forEach((p, i) => (oofSum[i] += p / REPEATS));
    aucs.push(auc(y, oof));
    // the rule "a picture is suspicious, a PDF or Word file is not"
    typeOnlyAucs.push(auc(y, labeled.map((i) => (isImage(i) ? 1 : 0))));
  }
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const sd = (a: number[]) => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));

  // workload: files the model is sure about are accepted without a look, the rest go to the reviewer
  const idx = labeled.map((_, i) => i).sort((a, b) => oofSum[a] - oofSum[b]);
  const rows: { target: number; coverage: number; missed: number }[] = [];
  for (const target of [0.8, 0.9, 0.95, 0.99]) {
    // the lowest-risk files that can be auto-accepted while the reviewer still sees `target` of all the sent-back ones
    let auto = 0;
    let missedPositives = 0;
    for (const i of idx) {
      const wouldMiss = missedPositives + y[i];
      if (wouldMiss > positives * (1 - target)) break;
      missedPositives = wouldMiss;
      auto++;
    }
    rows.push({ target, coverage: auto / labeled.length, missed: missedPositives });
  }
  // the simple rule for comparison: auto-accept every PDF and Word file
  const nonImage = labeled.filter((i) => !isImage(i));
  const ruleCoverage = nonImage.length / labeled.length;
  const ruleMissed = nonImage.filter((i) => i.verdict === "needs_revision").length;
  const ruleRecall = 1 - ruleMissed / positives;

  const meanAuc = mean(aucs);
  const useful = rows.find((r) => r.target === 0.9)!.coverage >= ruleCoverage + 0.1 && meanAuc >= 0.7;
  const finalModel = fitLogistic(labeled.map((i) => featureVector(i, slots, labeled)), y, names, { l2: 2 });
  if (useful) {
    fs.mkdirSync("lib/review/models", { recursive: true });
    fs.writeFileSync("lib/review/models/review-model.json", JSON.stringify({ model: finalModel, slots, meta: { trainedAt: new Date().toISOString(), files: labeled.length, sentBack: positives, cvAuc: meanAuc } }, null, 2) + "\n");
  }

  const order = names.map((n, i) => ({ n, w: finalModel.weights[i] })).sort((a, b) => Math.abs(b.w) - Math.abs(a.w)).slice(0, 10);
  const lines = [
    `# مساعد المراجعة: هل يتعلم من قرارات المراجع القديمة؟`,
    ``,
    `**الفكرة:** المراجع قبِل أو أعاد ${labeled.length} ملفًا (${positives} أُعيد للتعديل). النموذج يتعلم من هذي القرارات أي الملفات الجديدة تحتاج عين المراجع، وأيها واضح قبوله فيمرّ بلا مراجعة.`,
    ``,
    `**الخصائص:** نوع الملف، وللصور: الوضوح، وهل هي صفحة مستند أم صورة التقاط (نسبة البياض والتشبع اللوني)، والحجم والأبعاد، وهل هي نسخة من صورة قُبلت أو أُعيدت سابقًا عند معلمين آخرين (بصمة dHash)، وقاعدة لكل قسم فيه صور كثيرة.`,
    ``,
    `**الاختبار:** كل الأرقام على معلمين لم يرهم النموذج (ملفات المعلم الواحد كلها في طيّة واحدة)، 5 طيّات مكررة ${REPEATS} مرات؛ وخصائص «قريب من نسخة قُبلت» لا تستعمل إلا قرارات معلمين آخرين من طيّات التدريب.`,
    ``,
    `| المقياس | القيمة |`,
    `|---|---|`,
    `| AUC للنموذج | **${f3(meanAuc)} ± ${f3(sd(aucs))}** |`,
    `| AUC لقاعدة «الصورة مشبوهة وPDF/Word مقبول» | ${f3(mean(typeOnlyAucs))} |`,
    ``,
    `## عبء المراجعة مقابل ما يفوت`,
    `حين يُقبل آليًا ما نسبته x من الملفات (الأقل خطرًا بحسب النموذج)، كم من الملفات التي يجب إعادتها يفوت المراجع؟`,
    ``,
    `| نريد أن يرى المراجع من الملفات المعادة | تُقبل آليًا (بلا مراجعة) | تفوت (عدد من ${positives}) |`,
    `|---|---|---|`,
    ...rows.map((r) => `| ${pct(r.target)} | **${pct(r.coverage)}** من الملفات | ${r.missed} |`),
    ``,
    `للمقارنة، القاعدة البسيطة «اقبل كل PDF وWord آليًا وراجع الصور فقط»: تُقبل آليًا ${pct(ruleCoverage)} من الملفات، ويرى المراجع ${pct(ruleRecall)} من الملفات المعادة (يفوته ${ruleMissed}).`,
    ``,
    `## الحكم`,
    useful
      ? `- النموذج أفضل من القاعدة البسيطة بوضوح: عند رؤية 90% من الملفات المعادة يوفّر مراجعة ${pct(rows.find((r) => r.target === 0.9)!.coverage)} من الملفات مقابل ${pct(ruleCoverage)} للقاعدة. حُفظ في lib/review/models/review-model.json.`
      : `- **النموذج لا يتفوق على القاعدة البسيطة بما يكفي** (يجب أن يوفّر 10 نقاط مئوية إضافية على الأقل عند رؤية 90% من الملفات المعادة، وAUC ≥ 0.70). لذلك لم يُحفظ ولم يُربط بالنظام، وتُعتمد القاعدة البسيطة (PDF/Word تُقبل آليًا والصور تُراجع).`,
    ``,
    `## أهم الأوزان (للاطلاع)`,
    ...order.map((o) => `- ${o.n}: ${o.w >= 0 ? "+" : ""}${o.w.toFixed(2)}`),
    ``,
    `## حدود`,
    `- ${positives} حالة إعادة فقط، فالتقدير غير مستقر. تعليقات المراجع تكشف أن أغلب الإعادات «المطلوب كذا» أي نوع ملف أو محتوى غير مطابق للمطلوب في القسم، وهذا لا يُرى بمقاييس الصورة وحدها دائمًا.`,
    `- قرار الرفض يبقى للمراجع في كل الأحوال: النموذج يقترح ويرتّب فقط.`,
    ``,
  ];
  fs.writeFileSync("docs/review-assistant.md", lines.join("\n"));
  console.log(lines.join("\n"));
  process.exit(0);
}

main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});

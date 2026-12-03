/**
 * Trains and tests the "is this photo out of focus?" model, and tests the duplicate finder.
 * Run:  npx tsx --conditions react-server --env-file=.env.local scripts/train-image-quality.ts
 *
 * There are no hand-labelled examples, so the labels are made: real uploaded pictures are the "sharp" class and the same pictures
 * made blurry on purpose (Gaussian blur at three strengths, and a shrink-and-stretch) are the "blurry" class. The model is tested
 * on pictures of teachers it was never trained on. Writes lib/cv/models/image-quality.json and docs/image-vision.md.
 */
import fs from "fs";
import sharp from "sharp";

type Sharp = ReturnType<typeof sharp>;
import { supabaseAdmin } from "@/lib/supabase/server";
import { PORTFOLIO_BUCKET } from "@/lib/supabase/storage";
import { toGray } from "@/lib/cv/server";
import { BLUR_FEATURES, blurFeatureVector, dHash, hamming, imageStats, isInformative, type Gray } from "@/lib/cv/image-features";
import { auc, fitLogistic, mulberry32, predictProba, shuffle } from "@/lib/ml/logistic";

const SAMPLE = 170;
const PER_TEACHER = 4;

interface Sample {
  teacherId: string;
  name: string;
  gray: Gray;
}

async function raw(g: Gray, op: (s: Sharp) => Sharp): Promise<Gray> {
  const { data, info } = await op(sharp(Buffer.from(g.data), { raw: { width: g.width, height: g.height, channels: 1 } }))
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 1) throw new Error(`expected one grey channel, got ${info.channels}`);
  return { data: new Uint8Array(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
}

const lowRes = async (g: Gray, share: number) => {
  const small = await raw(g, (s) => s.resize({ width: Math.round(g.width * share) }));
  return raw(small, (s) => s.resize({ width: g.width, height: g.height, kernel: "linear" }));
};

/** Pictures made blurry on purpose: these are the "blurry" class the model learns. */
const DEGRADATIONS: { name: string; apply: (g: Gray) => Promise<Gray> }[] = [
  { name: "تمويه خفيف (σ=1.2)", apply: (g) => raw(g, (s) => s.blur(1.2)) },
  { name: "تمويه (σ=1.8)", apply: (g) => raw(g, (s) => s.blur(1.8)) },
  { name: "تمويه متوسط (σ=2.5)", apply: (g) => raw(g, (s) => s.blur(2.5)) },
  { name: "تمويه شديد (σ=4)", apply: (g) => raw(g, (s) => s.blur(4)) },
  { name: "دقة منخفضة (تصغير إلى 35% ثم تكبير)", apply: (g) => lowRes(g, 0.35) },
];

/** Milder changes that are NOT counted as blurry in training: shown only to see where the alarm starts. */
const BORDERLINE: { name: string; apply: (g: Gray) => Promise<Gray> }[] = [
  { name: "تمويه طفيف جدًا (σ=0.6)", apply: (g) => raw(g, (s) => s.blur(0.6)) },
  { name: "تمويه طفيف (σ=0.9)", apply: (g) => raw(g, (s) => s.blur(0.9)) },
  { name: "تصغير إلى 60% ثم تكبير", apply: (g) => lowRes(g, 0.6) },
];

async function loadSamples(): Promise<Sample[]> {
  const rows: { teacher_id: string; file_path: string; file_name: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin.from("attachments").select("teacher_id, file_path, file_name, mime_type").is("deleted_at", null).in("mime_type", ["image/jpeg", "image/png"]).order("id").range(from, from + 999);
    rows.push(...((data ?? []) as typeof rows));
    if ((data ?? []).length < 1000) break;
  }
  const rand = mulberry32(42);
  const perTeacher = new Map<string, number>();
  const chosen = shuffle(rows, rand).filter((r) => {
    const n = perTeacher.get(r.teacher_id) ?? 0;
    if (n >= PER_TEACHER) return false;
    perTeacher.set(r.teacher_id, n + 1);
    return true;
  }).slice(0, SAMPLE);
  const out: Sample[] = [];
  for (let i = 0; i < chosen.length; i += 6) {
    await Promise.all(
      chosen.slice(i, i + 6).map(async (r) => {
        const { data, error } = await supabaseAdmin.storage.from(PORTFOLIO_BUCKET).download(r.file_path);
        if (error || !data) return;
        try {
          const gray = await toGray(Buffer.from(await data.arrayBuffer()));
          if (gray.width >= 300 && gray.height >= 200) out.push({ teacherId: r.teacher_id, name: r.file_name, gray });
        } catch {
          /* not a readable picture */
        }
      }),
    );
  }
  return out;
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const f3 = (v: number) => v.toFixed(3);
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
const sd = (a: number[]) => Math.sqrt(mean(a.map((v) => (v - mean(a)) ** 2)));

async function main() {
  const samples = await loadSamples();
  const teachers = [...new Set(samples.map((s) => s.teacherId))];
  console.log(`pictures: ${samples.length} from ${teachers.length} teachers`);

  // features of every clean picture and of each blurred version
  const clean = samples.map((s) => blurFeatureVector(imageStats(s.gray)));
  const degraded: number[][][] = [];
  for (const d of DEGRADATIONS) {
    const rows: number[][] = [];
    for (const s of samples) rows.push(blurFeatureVector(imageStats(await d.apply(s.gray))));
    degraded.push(rows);
    console.log("made:", d.name);
  }

  // repeated holdout: train on 70% of the TEACHERS, test on the other 30%
  const trainShare = 0.7;
  const aucs: number[] = [];
  const aucDetail: number[] = [];
  const aucLoss: number[] = [];
  const fprs: number[] = [];
  const recalls = DEGRADATIONS.map(() => [] as number[]);
  const borderRecalls = BORDERLINE.map(() => [] as number[]);
  const borderRows: number[][][] = [];
  for (const d of BORDERLINE) {
    const rows: number[][] = [];
    for (const smp of samples) rows.push(blurFeatureVector(imageStats(await d.apply(smp.gray))));
    borderRows.push(rows);
  }
  const rand = mulberry32(2024);
  for (let rep = 0; rep < 20; rep++) {
    const order = shuffle(teachers, rand);
    const train = new Set(order.slice(0, Math.round(teachers.length * trainShare)));
    const idxTrain = samples.map((s, i) => (train.has(s.teacherId) ? i : -1)).filter((i) => i >= 0);
    const idxTest = samples.map((s, i) => (!train.has(s.teacherId) ? i : -1)).filter((i) => i >= 0);
    const X: number[][] = [];
    const y: number[] = [];
    for (const i of idxTrain) {
      X.push(clean[i]);
      y.push(0);
      for (const d of degraded) (X.push(d[i]), y.push(1));
    }
    const model = fitLogistic(X, y, BLUR_FEATURES);
    // the alarm level: only 1% of the sharp training pictures are flagged
    const trainClean = idxTrain.map((i) => predictProba(model, clean[i])).sort((a, b) => a - b);
    const threshold = trainClean[Math.min(Math.floor(trainClean.length * 0.99), trainClean.length - 1)];
    const testClean = idxTest.map((i) => predictProba(model, clean[i]));
    const testBlur = degraded.map((d) => idxTest.map((i) => predictProba(model, d[i])));
    const yy = [...testClean.map(() => 0), ...testBlur.flat().map(() => 1)];
    aucs.push(auc(yy, [...testClean, ...testBlur.flat()]));
    // one feature alone, for comparison (a higher log-detail means sharper, so it is flipped)
    aucDetail.push(auc(yy, [...idxTest.map((i) => -clean[i][0]), ...degraded.flatMap((d) => idxTest.map((i) => -d[i][0]))]));
    aucLoss.push(auc(yy, [...idxTest.map((i) => -clean[i][1]), ...degraded.flatMap((d) => idxTest.map((i) => -d[i][1]))]));
    fprs.push(testClean.filter((p) => p >= threshold).length / testClean.length);
    testBlur.forEach((p, k) => recalls[k].push(p.filter((v) => v >= threshold).length / p.length));
    borderRows.forEach((rows, k) => {
      const p = idxTest.map((i) => predictProba(model, rows[i]));
      borderRecalls[k].push(p.filter((v) => v >= threshold).length / p.length);
    });
  }

  // the model that ships: trained on everything, alarm level at 1% of the sharp pictures
  const XAll: number[][] = [];
  const yAll: number[] = [];
  samples.forEach((_, i) => {
    XAll.push(clean[i]);
    yAll.push(0);
    for (const d of degraded) (XAll.push(d[i]), yAll.push(1));
  });
  const finalModel = fitLogistic(XAll, yAll, BLUR_FEATURES);
  const cleanScores = clean.map((c) => predictProba(finalModel, c)).sort((a, b) => a - b);
  const threshold = cleanScores[Math.floor(cleanScores.length * 0.99)];
  fs.writeFileSync("lib/cv/models/image-quality.json", JSON.stringify({ model: finalModel, threshold, meta: { trainedAt: new Date().toISOString(), pictures: samples.length, teachers: teachers.length, holdoutAuc: mean(aucs) } }, null, 2) + "\n");

  // ---- duplicates: do the same picture, changed in ordinary ways, keep (nearly) the same hash?
  const VARIANTS: { name: string; apply: (g: Gray) => Promise<Gray> }[] = [
    { name: "تصغير إلى 60%", apply: async (g) => raw(await raw(g, (s) => s.resize({ width: Math.round(g.width * 0.6) })), (s) => s) },
    { name: "إعادة ضغط JPEG بجودة 35", apply: async (g) => toGray(await sharp(Buffer.from(g.data), { raw: { width: g.width, height: g.height, channels: 1 } }).jpeg({ quality: 35 }).toBuffer()) },
    { name: "زيادة السطوع 15%", apply: (g) => raw(g, (s) => s.modulate({ brightness: 1.15 })) },
    { name: "قص 4% من الأطراف", apply: (g) => raw(g, (s) => s.extract({ left: Math.round(g.width * 0.04), top: Math.round(g.height * 0.04), width: Math.round(g.width * 0.92), height: Math.round(g.height * 0.92) })) },
    { name: "تدوير درجتين", apply: (g) => raw(g, (s) => s.rotate(2, { background: "#ffffff" })) },
  ];
  const hashes = samples.map((s) => dHash(s.gray));
  const informative = samples.map((s) => isInformative(imageStats(s.gray)));
  const thresholds = [4, 6, 8, 10];
  const keep: Record<string, number[]> = {};
  for (const v of VARIANTS) {
    const dist: number[] = [];
    for (let i = 0; i < samples.length; i++) if (informative[i]) dist.push(hamming(hashes[i], dHash(await v.apply(samples[i].gray))));
    keep[v.name] = thresholds.map((t) => dist.filter((d) => d <= t).length / dist.length);
  }
  // pairs of DIFFERENT uploaded pictures that look alike (a high share would be false alarms; some are real repeats)
  const pairs: { a: number; b: number; d: number }[] = [];
  for (let i = 0; i < samples.length; i++) for (let j = i + 1; j < samples.length; j++) if (informative[i] && informative[j]) pairs.push({ a: i, b: j, d: hamming(hashes[i], hashes[j]) });
  const closePairs = (t: number) => pairs.filter((p) => p.d <= t);
  const sameTeacher = (t: number) => closePairs(t).filter((p) => samples[p.a].teacherId === samples[p.b].teacherId).length;
  const sameName = (t: number) => closePairs(t).filter((p) => samples[p.a].name === samples[p.b].name).length;

  const lines = [
    `# الرؤية الحاسوبية في «أثر»: وضوح الصور المرفوعة وكشف التكرار`,
    ``,
    `كل المعالجة تجري داخل النظام (لا تُرسل أي صورة لخدمة خارجية).`,
    ``,
    `## 1) هل الصورة غير واضحة؟`,
    `**الطريقة:** مقاييس تقليدية على الصورة الرمادية (تباين لابلاس، تدرّج سوبل، نسبة الحواف، والفرق بين تفاصيل الصورة بحجمها الكامل ونصف حجمها)، ثم انحدار لوجستي يجمعها. الصورة المموّهة تفقد التفاصيل الدقيقة وتحتفظ بالخشنة، فالفرق بينهما لا يعتمد على كثرة محتوى الصورة.`,
    ``,
    `**البيانات:** ${samples.length} صورة مرفوعة فعلًا من ${teachers.length} معلمًا (حتى ${PER_TEACHER} صور لكل معلم) تُعدّ «واضحة»، ونسخ منها مموّهة عمدًا بخمس طرق (تمويه غاوسي بأربع قوى، وتصغير ثم تكبير). لا توجد أمثلة موسومة يدويًا، لذلك الوسوم مصنوعة.`,
    ``,
    `**الاختبار:** 20 مرة يُقسَّم المعلمون عشوائيًا 70/30: يتدرب النموذج على صور 70% منهم ويُختبر على صور الـ30% الباقين الذين لم يرهم. حدّ الإنذار يُضبط ليُنذر على 1% فقط من الصور الواضحة في التدريب.`,
    ``,
    `| المقياس | القيمة (متوسط ± انحراف) |`,
    `|---|---|`,
    `| AUC للنموذج | **${f3(mean(aucs))} ± ${f3(sd(aucs))}** |`,
    `| AUC بخاصية واحدة: تفاصيل الصورة وحدها | ${f3(mean(aucDetail))} ± ${f3(sd(aucDetail))} |`,
    `| AUC بخاصية واحدة: فقدان التفاصيل وحده | ${f3(mean(aucLoss))} ± ${f3(sd(aucLoss))} |`,
    `| إنذار كاذب على صور واضحة جديدة | ${pct(mean(fprs))} ± ${pct(sd(fprs))} |`,
    ...DEGRADATIONS.map((d, k) => `| كشف: ${d.name} | ${pct(mean(recalls[k]))} ± ${pct(sd(recalls[k]))} |`),
    ...BORDERLINE.map((d, k) => `| (حدّي، لا يُعدّ غير واضح) ${d.name} | يُنذر في ${pct(mean(borderRecalls[k]))} ± ${pct(sd(borderRecalls[k]))} |`),
    ``,
    `**حدود:** (1) التمويه الاصطناعي ليس تمويه كاميرا حقيقيًا (اهتزاز اليد مثلًا)، فالأداء على الصور الحقيقية السيئة قد يختلف. (2) الصور «الواضحة» في العينة لم تُفحص يدويًا، وقد يكون بعضها غير واضح أصلًا، وهذا يرفع نسبة «الإنذار الكاذب» الظاهرة. (3) الإنذار لا يمنع الرفع: يسأل المعلم فقط.`,
    ``,
    `## 2) كشف تكرار الصورة (بصمة إدراكية dHash، 64 خانة)`,
    `**الطريقة:** تُصغَّر الصورة إلى 9×8 وتُقارن كل نقطة بجارتها، فتخرج بصمة من 64 خانة. الصورة نفسها بعد تغيير عادي تعطي بصمة قريبة (مسافة هامنغ صغيرة). الصور شبه الفارغة تُستثنى لأن بصماتها تتشابه جميعًا.`,
    ``,
    `نسبة الصور التي بقيت بصمتها ضمن المسافة المحددة بعد التغيير (${samples.filter((_, i) => informative[i]).length} صورة غنية بالتفاصيل):`,
    `| التغيير | ≤ ${thresholds[0]} | ≤ ${thresholds[1]} | ≤ ${thresholds[2]} | ≤ ${thresholds[3]} |`,
    `|---|---|---|---|---|`,
    ...VARIANTS.map((v) => `| ${v.name} | ${keep[v.name].map(pct).join(" | ")} |`),
    ``,
    `أزواج من صور **مختلفة** رُفعت فعلًا وتشبه بعضها (من ${pairs.length} زوجًا):`,
    `| المسافة | الأزواج المتشابهة | منها عند المعلم نفسه | منها باسم ملف مطابق |`,
    `|---|---|---|---|`,
    ...thresholds.map((t) => `| ≤ ${t} | ${closePairs(t).length} | ${sameTeacher(t)} | ${sameName(t)} |`),
    ``,
    `الأزواج المتشابهة عند معلم واحد أو باسم ملف واحد في الأغلب تكرار حقيقي، والباقي يحتاج مراجعة بشرية: النظام يعرضها كـ«تشابه محتمل» لا كاتهام.`,
    ``,
  ];
  fs.writeFileSync("docs/image-vision.md", lines.join("\n"));
  console.log(lines.join("\n"));
  process.exit(0);
}

main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});

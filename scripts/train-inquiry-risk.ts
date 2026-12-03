/**
 * Trains the "will this inquiry go unanswered for two school days?" model and judges it honestly.
 * Run:  npx tsx --conditions react-server --env-file=.env.local scripts/train-inquiry-risk.ts
 *
 * Writes lib/ml/models/inquiry-risk.json (weights only, no personal data) and docs/inquiry-risk-model.md.
 */
import fs from "fs";
import { buildInquiryExamples, INQUIRY_FEATURES } from "@/lib/ml/inquiry-features";
import { auc, crossValidate, fitLogistic, groupedCrossValidate, groupedPermutationPValue, predictProba } from "@/lib/ml/logistic";

const ALL = [...INQUIRY_FEATURES];
// the two "history" features (how many earlier inquiries, how many answered by then) were tried and left out: inquiries are sent
// in batches that share one send time, so "earlier" mostly means "earlier in the same batch", which says nothing about the teacher
const features = ALL.filter((f) => f !== "log_prior_inquiries" && f !== "prior_reply_rate");

async function main() {
  const all = await buildInquiryExamples();
  const known = all.filter((e) => e.label !== null);
  const groups = known.map((e) => e.teacherId);
  const y = known.map((e) => e.label as number);
  const columns = (names: string[]) => known.map((e) => names.map((n) => e.features[ALL.indexOf(n as (typeof ALL)[number])]));
  const X = columns(features);
  const positives = y.reduce((s, v) => s + v, 0);
  console.log(`examples: ${all.length} (known label: ${known.length}, late: ${positives}, on time: ${known.length - positives}, still open: ${all.length - known.length}), teachers: ${new Set(groups).size}`);
  if (known.length < 30 || positives < 8 || known.length - positives < 8) {
    console.log("too little data to train honestly; stopping");
    process.exit(1);
  }

  // every score is on teachers the model has never seen (all of a teacher's inquiries sit in one fold)
  const cvOf = (names: string[]) => groupedCrossValidate(columns(names), y, groups, names, { k: 5, repeats: 40, seed: 11 });
  const cv = cvOf(features);
  const variants = [
    { name: "كل الخصائص الثمان (مع تاريخ الردود)", cv: cvOf(ALL) },
    { name: "النوع ويوم الإرسال فقط", cv: cvOf(["kind_delay", "kind_absence", "sent_late_week"]) },
    { name: "نشاط المعلم في الرفع فقط", cv: cvOf(["log_files_before", "slots_share_before", "log_days_since_upload"]) },
    { name: "تاريخ ردوده السابقة فقط", cv: cvOf(["log_prior_inquiries", "prior_reply_rate"]) },
  ];
  const p = groupedPermutationPValue(X, y, groups, features, cv.meanAuc, { permutations: 300, seed: 5 });

  const model = fitLogistic(X, y, features);
  const trainAuc = auc(y, X.map((r) => predictProba(model, r)));
  const base = positives / known.length;

  // a model is kept only when it beats chance on teachers it has never seen, and not by luck
  const useful = cv.meanAuc >= 0.6 && p < 0.05;
  const meta = {
    trainedAt: new Date().toISOString(),
    examples: known.length,
    late: positives,
    baseRate: Math.round(base * 1000) / 1000,
    cvAuc: Math.round(cv.meanAuc * 1000) / 1000,
    cvAucSd: Math.round(cv.sdAuc * 1000) / 1000,
    permutationP: p,
  };
  if (useful) {
    fs.mkdirSync("lib/ml/models", { recursive: true });
    fs.writeFileSync("lib/ml/models/inquiry-risk.json", JSON.stringify({ model, meta }, null, 2) + "\n");
  }
  // the same data judged the ordinary way (rows of one teacher on both sides), to show how much that would flatter the model
  const ordinary = crossValidate(columns(["log_files_before", "slots_share_before", "log_days_since_upload"]), y, ["log_files_before", "slots_share_before", "log_days_since_upload"], { k: 5, repeats: 40, seed: 11 });

  const order = model.features.map((f, i) => ({ f, w: model.weights[i] })).sort((a, b) => Math.abs(b.w) - Math.abs(a.w));
  const fmt = (v: number) => v.toFixed(3);
  const lines = [
    `# نموذج مخاطر تأخر الرد على المسائلة (انحدار لوجستي)`,
    ``,
    `السؤال: عند إرسال مسائلة لمعلم، ما احتمال ألا يردّ خلال مهلة يومين دراسيين؟ الغاية ترتيب التذكيرات (من نذكّره أولًا)، وليس الحكم على أحد.`,
    ``,
    `## البيانات`,
    `- المسائلات الإلكترونية: ${all.length}، منها ${known.length} معروفة النتيجة (${positives} تأخر، ${known.length - positives} في الوقت) و${all.length - known.length} ما زالت ضمن مهلتها فاستُبعدت من التدريب.`,
    `- نسبة التأخر الأساسية: ${(base * 100).toFixed(1)}%.`,
    `- الخصائص المعتمدة (كلها معروفة لحظة الإرسال، فلا تسريب من الجواب إلى السؤال): ${features.join("، ")}.
- خاصيتان جُرّبتا وأُهملتا (عدد المسائلات السابقة ونسبة ما رُدّ عليه منها): المسائلات تُرسل دفعات بنفس وقت الإرسال، فـ«السابقة» تعني غالبًا «السابقة في الدفعة نفسها»، وهذا لا يصف المعلم.`,
    ``,
    `## التقييم (تحقق متقاطع 5 طيّات مكرر 40 مرة، وكل درجة على معلمين لم يرهم النموذج: مسائلات المعلم الواحد كلها في طيّة واحدة)`,
    `| النموذج | AUC |`,
    `|---|---|`,
    `| التخمين العشوائي / نسبة التأخر الثابتة | 0.500 |`,
    ...variants.map((v) => `| ${v.name} | ${fmt(v.cv.meanAuc)} ± ${fmt(v.cv.sdAuc)} |`),
    `| **النموذج المعتمد (${features.length} خصائص: النوع ويوم الإرسال ونشاط الرفع)** | **${fmt(cv.meanAuc)} ± ${fmt(cv.sdAuc)}** |`,
    ``,
    `- مقياس Brier للنموذج الكامل: ${fmt(cv.meanBrier)} مقابل ${fmt(cv.baselineBrier)} لمن يقول نسبة التأخر الأساسية دائمًا (الأقل أفضل).`,
    `- اختبار التبديل على مستوى المعلم (300 مرة تُبدَّل فيها أنماط إجابات المعلمين بين معلمين لهم العدد نفسه من المسائلات): قيمة p = ${p.toFixed(3)}. تعني: لو لم تكن في الخصائص أي إشارة لحصلنا على AUC بهذا المستوى أو أعلى في ${(p * 100).toFixed(1)}% من المحاولات.`,
    `- AUC على بيانات التدريب نفسها (للمقارنة فقط، متفائل): ${fmt(trainAuc)}.`,
    ``,
    `## الحكم`,
    useful
      ? `- النموذج يتجاوز الصدفة على معلمين لم يرهم (AUC ${fmt(cv.meanAuc)}، p = ${p.toFixed(3)})، فحُفظ في lib/ml/models/inquiry-risk.json.`
      : `- **لا إشارة تنبؤية موثوقة في هذه البيانات** (AUC ${fmt(cv.meanAuc)} ≈ الصدفة، p = ${p.toFixed(3)}). لذلك **لم يُحفظ نموذج ولم يُربط بالنظام**: عرض «احتمال تأخر» بلا أساس إحصائي يضلّل الإدارة ويظلم المعلمين.`,
    `- ملاحظة منهجية: بتحقق عادي (مسائلات المعلم الواحد على الجهتين) يعطي نشاط الرفع وحده AUC ${fmt(ordinary.meanAuc)}، لكنه تضخم لأن النموذج «يتعرّف» على المعلم؛ ولهذا اعتمدنا التحقق المجمّع بحسب المعلم.`,
    `- يُعاد التدريب بالأمر نفسه كلما زادت البيانات، ولا يُعتمد إلا إذا اجتاز الشرط (AUC ≥ 0.60 و p < 0.05).`,
    ``,
    `## الأوزان للاطلاع (على القيم المعيَّرة؛ الإشارة الموجبة تزيد احتمال التأخر)`,
    ...order.map((o) => `- ${o.f}: ${o.w >= 0 ? "+" : ""}${o.w.toFixed(3)}`),
    ``,
    `## حدود معروفة`,
    `- العينة صغيرة (${known.length} مسائلة)، والمسائلات الإلكترونية بدأت 15 نوفمبر 2026، فالنموذج يصف هذه الفترة القصيرة.`,
    `- لا تفسير سببي: العلاقة ارتباط، وقد تعكس ظروف الفترة (إجازات، اختبارات).`,
    `- يُستعمل لترتيب التذكيرات فقط، ولا يدخل في أي قرار على معلم.`,
    ``,
  ];
  fs.writeFileSync("docs/inquiry-risk-model.md", lines.join("\n"));
  console.log(lines.join("\n"));
  process.exit(0);
}

main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});

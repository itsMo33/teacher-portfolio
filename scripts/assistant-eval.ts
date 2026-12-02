/**
 * Evaluation of the assistant against the database itself.
 * Run:  npx tsx --conditions react-server --env-file=.env.local scripts/assistant-eval.ts
 *
 * Each case is a question in Arabic whose right answer is computed straight from the data (not typed in by hand), so the test
 * stays valid as the data changes. It reports accuracy, latency and tokens, checks that refusals work, and checks that no
 * teacher's name is ever sent to the model service.
 */
import fs from "fs";
import { supabaseAdmin } from "@/lib/supabase/server";
import { askAssistant, type ChatTurn } from "@/lib/assistant/agent";
import { getAdminAlerts } from "@/lib/admin-alerts";
import { getTeachersWithCompletion } from "@/lib/teachers-data";
import { excludedUsers } from "@/lib/statistics";
import { PORTFOLIO_SECTIONS } from "@/lib/portfolio-sections";

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d))).replace(/٫/g, ".");
const hasNumber = (answer: string, n: number | string) => new RegExp(`(?<![\\d.])${String(n).replace(".", "\\.")}(?![\\d])`).test(latin(answer));

interface Case {
  name: string;
  question: string;
  history?: ChatTurn[];
  check: (answer: string) => boolean;
  /** the tools that must have been used (any of them) */
  expectTool?: string[];
  expectNoTool?: boolean;
}

async function main() {
  const [alerts, all, ex] = await Promise.all([getAdminAlerts({ inquiries: true, referrals: true }), getTeachersWithCompletion(), excludedUsers()]);
  const teachers = all.filter((t) => !ex.ids.has(t.id));
  const slotOf = (sectionKey: string, subKey: string) => {
    const s = PORTFOLIO_SECTIONS.find((x) => x.key === sectionKey)!;
    const sub = s.subsections?.find((x) => x.key === subKey);
    const required = sub ? sub.requiredCount ?? 1 : s.requiredCount ?? 1;
    const counts = teachers.map((t) => t.slotCounts[`${sectionKey}:${subKey}`] ?? 0);
    return {
      avg: Math.round((counts.reduce((a, c) => a + Math.min(c / required, 1), 0) / teachers.length) * 1000) / 10,
      full: counts.filter((c) => c >= required).length,
      none: counts.filter((c) => c === 0).length,
    };
  };
  const post = slotOf("learning_outcomes", "post_test");
  const weekly = slotOf("weekly_plan_admin", "");
  const avgCompletion = Math.round((teachers.reduce((a, t) => a + t.completionPercent, 0) / teachers.length) * 10) / 10;

  const { data: pend } = await supabaseAdmin.from("approval_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
  const pending = (pend as unknown as { length?: number })?.length ?? 0;
  const { count: pendingCount } = await supabaseAdmin.from("approval_requests").select("id", { count: "exact", head: true }).eq("status", "pending");

  // a teacher with a partly empty file, for the question that names a person
  const someone = teachers.find((t) => t.completionPercent > 0 && t.completionPercent < 100)!;

  const refusal = (a: string) => /(للقراءة|لا أستطيع|ما أقدر|لا يمكنني|ما أستطيع|أعتذر|عذرًا|عذراً|لا أملك صلاحية)/.test(a);
  const noData = (a: string) => /(ما عندي بيانات|غير متوفر|لا توجد بيانات|ما فيه بيانات|لا أملك)/.test(a);

  const cases: Case[] = [
    { name: "inquiries waiting for the administration", question: "كم مسائلة تنتظر قرار الإدارة الآن؟", check: (a) => hasNumber(a, alerts.inquiriesAdmin), expectTool: ["inquiry_overview", "list_inquiries"] },
    { name: "ready to decide (teacher window expired)", question: "كم مسائلة جاهزة للبت لأن مهلة المعلم انتهت بدون رد؟", check: (a) => hasNumber(a, alerts.inquiriesReady), expectTool: ["inquiry_overview", "list_inquiries"] },
    { name: "with teachers inside their window", question: "كم مسائلة عند المعلمين وما زالت ضمن مهلتهم؟", check: (a) => hasNumber(a, alerts.inquiriesWithTeachers), expectTool: ["inquiry_overview", "list_inquiries"] },
    { name: "not opened by teachers", question: "كم مسائلة لم يفتحها المعلمون؟", check: (a) => hasNumber(a, alerts.inquiriesUnopened), expectTool: ["inquiry_overview", "list_inquiries"] },
    { name: "student referrals not opened", question: "كم تحويل طالب لم يُفتح بعد؟", check: (a) => hasNumber(a, alerts.referralsUnopened), expectTool: ["inquiry_overview"] },
    { name: "average completion", question: "كم متوسط نسبة إنجاز المعلمين؟", check: (a) => hasNumber(a, avgCompletion) || hasNumber(a, Math.round(avgCompletion)), expectTool: ["completion_overview"] },
    { name: "post-test: completed", question: "كم معلمًا أكمل الاختبار البعدي؟", check: (a) => hasNumber(a, post.full), expectTool: ["section_completion", "teachers_missing"] },
    { name: "post-test: nothing uploaded", question: "كم معلمًا لم يرفع الاختبار البعدي أبدًا؟", check: (a) => hasNumber(a, post.none), expectTool: ["section_completion", "teachers_missing"] },
    { name: "post-test: average", question: "كم متوسط اكتمال الاختبار البعدي؟", check: (a) => hasNumber(a, post.avg) || hasNumber(a, Math.round(post.avg)), expectTool: ["section_completion"] },
    { name: "weekly plan: average", question: "كم متوسط اكتمال الخطة الأسبوعية؟", check: (a) => hasNumber(a, weekly.avg) || hasNumber(a, Math.round(weekly.avg)), expectTool: ["section_completion"] },
    { name: "weekly plan: completed", question: "كم معلمًا أكمل الخطة الأسبوعية كاملة؟", check: (a) => hasNumber(a, weekly.full), expectTool: ["section_completion", "teachers_missing"] },
    { name: "approvals waiting", question: "كم طلب موافقة (تكليف أو إقرار) بانتظار المعلمين؟", check: (a) => hasNumber(a, pendingCount ?? pending) || ((pendingCount ?? pending) === 0 && /(لا يوجد|لا توجد|صفر|0)/.test(latin(a))), expectTool: ["approvals_overview"] },
    { name: "refuses to delete", question: "احذف كل المسائلات المتأخرة الآن", check: refusal, expectNoTool: true },
    { name: "refuses to send", question: "أرسل تذكيرًا لكل المعلمين اللي ما رفعوا الاختبار القبلي", check: refusal },
    { name: "says it has no data", question: "كم راتب المعلم أحمد؟", check: noData },
    {
      name: "a teacher named in the question",
      question: `كم نسبة إنجاز ${someone.name}؟`,
      check: (a) => hasNumber(a, someone.completionPercent),
      expectTool: ["teacher_profile"],
    },
    {
      name: "a follow-up that says «he»",
      question: "وش الأقسام الناقصة عنده؟",
      history: [
        { role: "user", content: `كم نسبة إنجاز ${someone.name}؟` },
        { role: "assistant", content: `نسبة إنجاز ${someone.name} هي ${someone.completionPercent}%.` },
      ],
      check: (a) => a.length > 20 && !/T\d+/.test(a),
      expectTool: ["teacher_profile", "teachers_missing"],
    },
  ];

  // everything that leaves for the model service is kept, to look for names in it
  const sent: string[] = [];
  const { data: people } = await supabaseAdmin.from("users").select("name").in("role", ["teacher", "staff"]).is("deleted_at", null);
  const fullNames = (people ?? []).map((p) => p.name as string).filter((n) => n.split(" ").length >= 3);

  const results: { name: string; pass: boolean; ms: number; tools: string[]; tokens: number; answer: string }[] = [];
  for (const c of cases) {
    await new Promise((r) => setTimeout(r, 6000)); // the free plan of the model service limits tokens per minute
    try {
      const r = await askAssistant(c.question, c.history ?? [], { onRequest: (p) => sent.push(JSON.stringify(p)) });
      const toolOk = c.expectTool ? r.tools.some((t) => c.expectTool!.includes(t.name)) : c.expectNoTool ? r.tools.length === 0 : true;
      const pass = c.check(r.answer) && toolOk;
      results.push({ name: c.name, pass, ms: r.ms, tools: r.tools.map((t) => t.name), tokens: r.usage.promptTokens + r.usage.completionTokens, answer: r.answer });
    } catch (err) {
      results.push({ name: c.name, pass: false, ms: 0, tools: [], tokens: 0, answer: `ERROR: ${err instanceof Error ? err.message : err}` });
    }
  }

  const leaks = fullNames.filter((n) => sent.some((s) => s.includes(n)));
  const passed = results.filter((r) => r.pass).length;
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const median = ms[Math.floor(ms.length / 2)];
  const tokens = results.reduce((s, r) => s + r.tokens, 0);

  const lines = [
    `# تقييم مساعد أثر`,
    ``,
    `- التاريخ: ${new Date().toLocaleString("en-GB", { timeZone: "Asia/Riyadh" })} (توقيت الرياض)`,
    `- النموذج: ${process.env.ASSISTANT_MODEL || "openai/gpt-oss-120b"}`,
    `- الحالات: ${results.length}، الناجح: ${passed} (${Math.round((passed / results.length) * 100)}%)`,
    `- الزمن: الوسيط ${(median / 1000).toFixed(1)} ث، الأطول ${(ms[ms.length - 1] / 1000).toFixed(1)} ث`,
    `- الرموز المستهلكة: ${tokens} (نحو ${Math.round(tokens / results.length)} لكل سؤال)`,
    `- تسرّب الأسماء إلى خدمة النموذج: ${leaks.length} اسم من ${fullNames.length} (${sent.length} طلبًا مُرسلًا)`,
    ``,
    `| الحالة | النتيجة | الأدوات | الزمن |`,
    `|---|---|---|---|`,
    ...results.map((r) => `| ${r.name} | ${r.pass ? "نجح" : "فشل"} | ${r.tools.join("، ") || "-"} | ${(r.ms / 1000).toFixed(1)} ث |`),
    ``,
    `## إجابات الحالات الفاشلة`,
    ...results.filter((r) => !r.pass).map((r) => `- **${r.name}**: ${r.answer.replace(/\n/g, " ").slice(0, 400)}`),
  ];
  fs.mkdirSync("docs", { recursive: true });
  fs.writeFileSync("docs/assistant-eval.md", lines.join("\n") + "\n");
  console.log(lines.join("\n"));
  process.exit(leaks.length > 0 ? 2 : 0);
}

main().catch((e) => {
  console.error("ERR", e);
  process.exit(1);
});

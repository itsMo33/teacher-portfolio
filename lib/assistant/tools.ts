import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { getAdminAlerts } from "@/lib/admin-alerts";
import { inquiryStage, type InquiryStage } from "@/lib/inquiry-clock";
import { getExemptDates } from "@/lib/inquiry-exempt";
import { getTeachersWithCompletion } from "@/lib/teachers-data";
import { excludedUsers } from "@/lib/statistics";
import { getRecentClassTimeFlags } from "@/lib/class-time-flags";
import { COMPLETION_EXCLUDED_KEYS, PORTFOLIO_SECTIONS } from "@/lib/portfolio-sections";
import { APPROVAL_LABEL } from "@/lib/approvals-shared";
import { INQUIRY_KIND_LABEL, type InquiryKind } from "@/lib/inquiry-logic";
import type { Pseudonymizer } from "@/lib/assistant/pseudonym";

/** The assistant's tools: every one only READS, takes small inputs, and answers with numbers and teachers' codes (never names,
 *  never free text such as a teacher's own words). */

export interface ToolDefinition {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

const EMPTY = { type: "object", properties: {}, additionalProperties: false };

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "inquiry_overview",
      description: "ملخص المسائلات الإلكترونية بحسب صاحب الدور: كم تنتظر قرار الإدارة، كم متأخرة عن القرار، كم جاهزة للبت (انتهت مهلة المعلم بلا رد)، كم عند المعلمين في مهلتهم، كم لم يفتحها المعلمون، وعدد المسائلات المحسومة والإجمالي، وتحويلات الطلاب غير المفتوحة.",
      parameters: EMPTY,
    },
  },
  {
    type: "function",
    function: {
      name: "list_inquiries",
      description: "قائمة المسائلات غير المحسومة مع المعلم (رمز) والنوع والمرحلة وتاريخ الإرسال. يمكن تصفيتها بالمرحلة أو النوع أو المعلم.",
      parameters: {
        type: "object",
        properties: {
          stage: { type: "string", enum: ["admin", "admin_late", "teacher_late", "teacher_unopened", "teacher_opened"], description: "admin: تنتظر قرار الإدارة، admin_late: متأخرة عن القرار، teacher_late: جاهزة للبت، teacher_unopened: عند المعلم ولم يفتحها، teacher_opened: عند المعلم وفتحها ولم يرد" },
          kind: { type: "string", enum: ["delay", "absence", "other"], description: "delay تأخير، absence غياب، other أخرى" },
          teacher: { type: "string", description: "رمز المعلم مثل T7" },
          limit: { type: "integer", minimum: 1, maximum: 30 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "section_completion",
      description: "نسبة اكتمال أقسام ملفات الإنجاز عند المعلمين: لكل قسم أو بند المتوسط وعدد من أكملوا ومن لم يرفعوا ومن رفعوا جزءًا. بدون مدخلات يعيد كل الأقسام؛ أو مرّر جزءًا من اسم القسم مثل «الاختبار البعدي».",
      parameters: { type: "object", properties: { section: { type: "string", description: "جزء من اسم القسم أو البند" } }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "teachers_missing",
      description: "المعلمون (برموزهم) الذين لم يكملوا بندًا معينًا، مع عدد ملفات كل منهم والمطلوب.",
      parameters: { type: "object", properties: { section: { type: "string", description: "جزء من اسم البند مثل «الخطة العلاجية»" }, only_none: { type: "boolean", description: "true: من لم يرفع شيئًا فقط" } }, required: ["section"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "teacher_profile",
      description: "ملف معلم واحد: نسبة إنجازه، الأقسام الناقصة، مسائلاته المفتوحة بحسب المرحلة، والطلبات بانتظار موافقته.",
      parameters: { type: "object", properties: { teacher: { type: "string", description: "رمز المعلم مثل T7" } }, required: ["teacher"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "completion_overview",
      description: "نظرة عامة على نسبة إنجاز المعلمين: عددهم، المتوسط، والتوزيع على الفئات (أقل من 25، 25 إلى 49، 50 إلى 74، 75 إلى 99، 100).",
      parameters: EMPTY,
    },
  },
  {
    type: "function",
    function: {
      name: "approvals_overview",
      description: "حالة تكليف الاختبارات وإقرار إنهاء المنهج: كم أُرسل، كم وافق، كم بانتظار الموافقة، ومن (برموزهم) لم يوافق بعد.",
      parameters: EMPTY,
    },
  },
  {
    type: "function",
    function: {
      name: "class_time_flags",
      description: "تأخر وغياب المعلمين عن الحصص (الالتزام بزمن الحصة) خلال آخر عدد من الأيام.",
      parameters: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 30, description: "عدد الأيام، الافتراضي 1 (اليوم)" } }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "review_backlog",
      description: "الملفات المرفوعة التي لم تُراجع بعد، والملفات التي أُعيدت للتعديل، موزعة على الأقسام.",
      parameters: EMPTY,
    },
  },
];

interface Slot {
  key: string;
  label: string;
  required: number;
  counted: boolean;
  optional: boolean;
}

function allSlots(): Slot[] {
  const slots: Slot[] = [];
  for (const s of PORTFOLIO_SECTIONS.filter((x) => !x.staffOnly && x.key !== "schedule")) {
    const counted = !COMPLETION_EXCLUDED_KEYS.includes(s.key);
    if (s.hasSubsections) {
      for (const sub of s.subsections!) {
        if (sub.approval) continue; // handled by approvals_overview
        slots.push({ key: `${s.key}:${sub.key}`, label: `${s.labelAr} > ${sub.labelAr}`, required: sub.requiredCount ?? 1, counted, optional: !!sub.optional });
      }
    } else if (s.key !== "accountability") {
      slots.push({ key: `${s.key}:`, label: s.labelAr, required: s.requiredCount ?? 1, counted, optional: false });
    }
  }
  return slots;
}

function matchSlots(query: string | undefined): Slot[] {
  const slots = allSlots();
  const q = (query ?? "").trim();
  if (!q) return slots;
  const found = slots.filter((s) => s.label.includes(q) || q.includes(s.label.split(" > ").pop()!));
  return found.length > 0 ? found : [];
}

const STAGES: InquiryStage[] = ["admin", "admin_late", "teacher_late", "teacher_unopened", "teacher_opened"];

interface OpenInquiry {
  teacherId: string;
  kind: InquiryKind;
  stage: InquiryStage;
  sentAt: string;
}

async function openInquiries(): Promise<OpenInquiry[]> {
  const { data } = await supabaseAdmin
    .from("inquiries")
    .select("teacher_id, kind, created_at, teacher_opened_at, justified_at, extracted_text, teacher:users!inquiries_teacher_id_fkey(name)")
    .is("decision", null);
  const rows = ((data ?? []) as unknown as { teacher_id: string; kind: InquiryKind; created_at: string; teacher_opened_at: string | null; justified_at: string | null; extracted_text: string | null; teacher: { name: string } | { name: string }[] | null }[]).filter(
    (r) => !String(r.extracted_text ?? "").startsWith("مسائلة مرفوعة كملف"),
  );
  const people = new Map<string, string>();
  for (const r of rows) people.set(r.teacher_id, (Array.isArray(r.teacher) ? r.teacher[0]?.name : r.teacher?.name) ?? "");
  const exempt = await getExemptDates([...people].map(([id, name]) => ({ id, name })));
  return rows.map((r) => ({
    teacherId: r.teacher_id,
    kind: r.kind,
    stage: inquiryStage({ createdAt: r.created_at, teacherOpenedAt: r.teacher_opened_at, justifiedAt: r.justified_at, decidedAt: null }, exempt.get(r.teacher_id) ?? []),
    sentAt: r.created_at,
  }));
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" });
}

type Args = Record<string, unknown>;

export async function runTool(name: string, args: Args, names: Pseudonymizer): Promise<unknown> {
  const code = (id: string) => names.codeOf(id) ?? "غير معروف";
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);

  switch (name) {
    case "inquiry_overview": {
      const [alerts, totals] = await Promise.all([
        getAdminAlerts({ inquiries: true, referrals: true }),
        supabaseAdmin.from("inquiries").select("decision, extracted_text"),
      ]);
      const real = (totals.data ?? []).filter((r) => !String(r.extracted_text ?? "").startsWith("مسائلة مرفوعة كملف"));
      return {
        waiting_for_admin_decision: alerts.inquiriesAdmin,
        of_which_late_for_decision: alerts.inquiriesAdminLate,
        ready_to_decide_teacher_window_expired_without_reply: alerts.inquiriesReady,
        with_teachers_inside_their_window: alerts.inquiriesWithTeachers,
        of_which_teacher_has_not_opened: alerts.inquiriesUnopened,
        student_referrals_not_opened: alerts.referralsUnopened,
        decided_total: real.filter((r) => r.decision).length,
        electronic_inquiries_total: real.length,
        note: "المهلة يومان دراسيان (الأحد إلى الخميس) لكل طرف",
      };
    }

    case "list_inquiries": {
      const stage = str(args.stage);
      const kind = str(args.kind);
      const teacherCode = str(args.teacher) ? names.resolve(str(args.teacher)!) : null;
      const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 30);
      let rows = await openInquiries();
      if (stage && STAGES.includes(stage as InquiryStage)) rows = rows.filter((r) => r.stage === stage);
      if (kind) rows = rows.filter((r) => r.kind === kind);
      if (teacherCode) rows = rows.filter((r) => names.codeOf(r.teacherId) === teacherCode);
      rows.sort((a, b) => a.sentAt.localeCompare(b.sentAt));
      return { total_matching: rows.length, shown: Math.min(rows.length, limit), items: rows.slice(0, limit).map((r) => ({ teacher: code(r.teacherId), kind: INQUIRY_KIND_LABEL[r.kind], stage: r.stage, sent_on: day(r.sentAt) })) };
    }

    case "section_completion": {
      const slots = matchSlots(str(args.section));
      if (slots.length === 0) return { error: "لا يوجد قسم بهذا الاسم", available: allSlots().map((s) => s.label) };
      const [all, ex] = await Promise.all([getTeachersWithCompletion(), excludedUsers()]);
      const teachers = all.filter((t) => !ex.ids.has(t.id));
      return {
        teachers_counted: teachers.length,
        sections: slots.map((s) => {
          const counts = teachers.map((t) => t.slotCounts[s.key] ?? 0);
          return {
            section: s.label,
            required_files: s.required,
            counted_in_completion_percent: s.counted && !s.optional,
            average_completion_percent: Math.round((counts.reduce((a, c) => a + Math.min(c / s.required, 1), 0) / teachers.length) * 1000) / 10,
            completed: counts.filter((c) => c >= s.required).length,
            partial: counts.filter((c) => c > 0 && c < s.required).length,
            nothing_uploaded: counts.filter((c) => c === 0).length,
          };
        }),
      };
    }

    case "teachers_missing": {
      const slots = matchSlots(str(args.section));
      if (slots.length !== 1) return slots.length === 0 ? { error: "لا يوجد بند بهذا الاسم", available: allSlots().map((s) => s.label) } : { error: "الاسم عام، حدّد بندًا واحدًا", candidates: slots.map((s) => s.label) };
      const slot = slots[0];
      const [all, ex] = await Promise.all([getTeachersWithCompletion(), excludedUsers()]);
      const teachers = all.filter((t) => !ex.ids.has(t.id));
      const onlyNone = args.only_none === true;
      const missing = teachers
        .map((t) => ({ id: t.id, files: t.slotCounts[slot.key] ?? 0 }))
        .filter((t) => (onlyNone ? t.files === 0 : t.files < slot.required));
      return { section: slot.label, required_files: slot.required, teachers_counted: teachers.length, count: missing.length, teachers: missing.map((m) => ({ teacher: code(m.id), files: m.files })) };
    }

    case "teacher_profile": {
      const teacherCode = names.resolve(str(args.teacher) ?? "");
      const id = teacherCode ? names.idOf(teacherCode) : null;
      if (!teacherCode || !id) return { error: "ما عرفت المعلم، استخدم رمزه مثل T7" };
      const all = await getTeachersWithCompletion();
      const t = all.find((x) => x.id === id);
      if (!t) return { error: "المعلم غير موجود في قائمة الإنجاز" };
      const missing = allSlots().filter((s) => s.counted && !s.optional && (t.slotCounts[s.key] ?? 0) < s.required).map((s) => `${s.label} (${t.slotCounts[s.key] ?? 0}/${s.required})`);
      const open = (await openInquiries()).filter((r) => r.teacherId === id);
      const byStage: Record<string, number> = {};
      for (const r of open) byStage[r.stage] = (byStage[r.stage] ?? 0) + 1;
      const { data: pending } = await supabaseAdmin.from("approval_requests").select("kind").eq("teacher_id", id).eq("status", "pending");
      return { teacher: teacherCode, completion_percent: t.completionPercent, total_files: t.totalFiles, missing_sections: missing, open_inquiries_by_stage: byStage, approvals_waiting_for_his_approval: (pending ?? []).map((p) => APPROVAL_LABEL[p.kind as keyof typeof APPROVAL_LABEL]) };
    }

    case "completion_overview": {
      const [all, ex] = await Promise.all([getTeachersWithCompletion(), excludedUsers()]);
      const t = all.filter((x) => !ex.ids.has(x.id));
      const buckets = { "<25": 0, "25-49": 0, "50-74": 0, "75-99": 0, "100": 0 };
      for (const x of t) {
        const p = x.completionPercent;
        buckets[p >= 100 ? "100" : p >= 75 ? "75-99" : p >= 50 ? "50-74" : p >= 25 ? "25-49" : "<25"]++;
      }
      return { teachers: t.length, average_completion_percent: Math.round((t.reduce((a, x) => a + x.completionPercent, 0) / t.length) * 10) / 10, distribution: buckets, uploaded_schedule: t.filter((x) => x.hasSchedule).length };
    }

    case "approvals_overview": {
      const { data, error } = await supabaseAdmin.from("approval_requests").select("kind, status, teacher_id");
      if (error) return { error: "لا توجد بيانات للموافقات" };
      const rows = data ?? [];
      const summary = (k: string) => ({ sent: rows.filter((r) => r.kind === k).length, approved: rows.filter((r) => r.kind === k && r.status === "approved").length, waiting: rows.filter((r) => r.kind === k && r.status === "pending").length });
      return {
        exam_assignment: summary("exam_assignment"),
        curriculum_acknowledgement: summary("curriculum_ack"),
        waiting_teachers: [...new Set(rows.filter((r) => r.status === "pending").map((r) => code(r.teacher_id as string)))],
      };
    }

    case "class_time_flags": {
      const days = Math.min(Math.max(Number(args.days) || 1, 1), 30);
      const flags = await getRecentClassTimeFlags(undefined, days);
      return { days, count: flags.length, items: flags.slice(0, 40).map((f) => ({ teacher: code(f.teacherId), date: f.date, period: f.period, status: f.status === "absent" ? "غياب" : "تأخر", minutes: f.minutes })) };
    }

    case "review_backlog": {
      const rows: { category: string; subcategory: string | null; review_status: string | null }[] = [];
      for (let from = 0; ; from += 1000) {
        const { data } = await supabaseAdmin.from("attachments").select("category, subcategory, review_status").is("deleted_at", null).order("id").range(from, from + 999);
        rows.push(...((data ?? []) as typeof rows));
        if ((data ?? []).length < 1000) break;
      }
      const labels = new Map(allSlots().map((s) => [s.key, s.label]));
      const agg = new Map<string, { not_reviewed: number; needs_revision: number }>();
      for (const r of rows) {
        const key = `${r.category}:${r.subcategory ?? ""}`;
        const label = labels.get(key);
        if (!label) continue;
        const e = agg.get(label) ?? { not_reviewed: 0, needs_revision: 0 };
        if (!r.review_status) e.not_reviewed++;
        if (r.review_status === "needs_revision") e.needs_revision++;
        agg.set(label, e);
      }
      const list = [...agg].map(([section, v]) => ({ section, ...v })).filter((x) => x.not_reviewed + x.needs_revision > 0).sort((a, b) => b.not_reviewed - a.not_reviewed);
      return { total_not_reviewed: list.reduce((s, x) => s + x.not_reviewed, 0), total_needs_revision: list.reduce((s, x) => s + x.needs_revision, 0), by_section: list };
    }

    default:
      return { error: "أداة غير معروفة" };
  }
}

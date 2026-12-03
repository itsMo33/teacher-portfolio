import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { schoolMsBetween, INQUIRY_WINDOW_MS } from "@/lib/inquiry-clock";
import { getExemptDates } from "@/lib/inquiry-exempt";

/** What the model knows about an inquiry at the moment it is SENT -- never anything that happens after, so there is no leak
 *  from the answer into the question. The label is "the teacher did not answer within the two school days". */
export const INQUIRY_FEATURES = [
  "kind_delay", // a delay inquiry
  "kind_absence", // an absence inquiry (the rest are "other")
  "sent_late_week", // sent on a Wednesday or Thursday
  "log_files_before", // log(1 + files the teacher had uploaded before)
  "slots_share_before", // how many different sections the teacher had filled, out of 20
  "log_days_since_upload", // log(1 + days since the last upload, at most 60)
  "log_prior_inquiries", // log(1 + inquiries sent to the teacher before)
  "prior_reply_rate", // share of the earlier inquiries answered by then, smoothed: (answered + 1) / (sent + 2)
] as const;

export interface InquiryExample {
  id: string;
  teacherId: string;
  kind: string;
  createdAt: string;
  features: number[];
  /** 1 = not answered in time, 0 = answered in time, null = still inside its window (not known yet). */
  label: 0 | 1 | null;
  answered: boolean;
  decided: boolean;
}

interface Row {
  id: string;
  teacher_id: string;
  kind: string;
  created_at: string;
  justified_at: string | null;
  decision: string | null;
  extracted_text: string | null;
}

function riyadhWeekday(ms: number): number {
  // Sunday = 0 ... Saturday = 6, in Riyadh time
  return new Date(ms + 3 * 60 * 60 * 1000).getUTCDay();
}

export async function buildInquiryExamples(now = Date.now()): Promise<InquiryExample[]> {
  const { data } = await supabaseAdmin.from("inquiries").select("id, teacher_id, kind, created_at, justified_at, decision, extracted_text").order("created_at");
  const rows = ((data ?? []) as Row[]).filter((r) => !String(r.extracted_text ?? "").startsWith("مسائلة مرفوعة كملف"));
  if (rows.length === 0) return [];

  const uploads: { teacher_id: string; category: string; subcategory: string | null; uploaded_at: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data: page } = await supabaseAdmin.from("attachments").select("teacher_id, category, subcategory, uploaded_at").is("deleted_at", null).order("id").range(from, from + 999);
    uploads.push(...((page ?? []) as typeof uploads));
    if (!page || page.length < 1000) break;
  }
  const byTeacher = new Map<string, { at: number; slot: string }[]>();
  for (const u of uploads) {
    const list = byTeacher.get(u.teacher_id) ?? [];
    list.push({ at: new Date(u.uploaded_at).getTime(), slot: `${u.category}:${u.subcategory ?? ""}` });
    byTeacher.set(u.teacher_id, list);
  }

  const ids = [...new Set(rows.map((r) => r.teacher_id))];
  const { data: users } = await supabaseAdmin.from("users").select("id, name").in("id", ids);
  const exempt = await getExemptDates((users ?? []).map((u) => ({ id: u.id as string, name: u.name as string })));

  const examples: InquiryExample[] = [];
  const inquiriesOf = new Map<string, Row[]>();
  for (const r of rows) inquiriesOf.set(r.teacher_id, [...(inquiriesOf.get(r.teacher_id) ?? []), r]);

  for (const r of rows) {
    const t = new Date(r.created_at).getTime();
    const mine = (byTeacher.get(r.teacher_id) ?? []).filter((u) => u.at < t);
    const lastUpload = mine.reduce((m, u) => Math.max(m, u.at), 0);
    const daysSince = lastUpload ? Math.min((t - lastUpload) / 86_400_000, 60) : 60;
    const earlier = (inquiriesOf.get(r.teacher_id) ?? []).filter((e) => new Date(e.created_at).getTime() < t);
    const answeredByThen = earlier.filter((e) => e.justified_at && new Date(e.justified_at).getTime() < t).length;
    const ex = exempt.get(r.teacher_id) ?? [];

    let label: 0 | 1 | null;
    if (r.justified_at) label = schoolMsBetween(t, new Date(r.justified_at).getTime(), ex) <= INQUIRY_WINDOW_MS ? 0 : 1;
    else label = schoolMsBetween(t, now, ex) >= INQUIRY_WINDOW_MS ? 1 : null;

    const weekday = riyadhWeekday(t);
    examples.push({
      id: r.id,
      teacherId: r.teacher_id,
      kind: r.kind,
      createdAt: r.created_at,
      features: [
        r.kind === "delay" ? 1 : 0,
        r.kind === "absence" ? 1 : 0,
        weekday === 3 || weekday === 4 ? 1 : 0,
        Math.log1p(mine.length),
        new Set(mine.map((u) => u.slot)).size / 20,
        Math.log1p(daysSince),
        Math.log1p(earlier.length),
        (answeredByThen + 1) / (earlier.length + 2),
      ],
      label,
      answered: !!r.justified_at,
      decided: !!r.decision,
    });
  }
  return examples;
}

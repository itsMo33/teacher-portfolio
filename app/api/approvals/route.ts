import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { supabaseAdmin } from "@/lib/supabase/server";
import { canReview } from "@/lib/weekly-review";
import { createApprovals } from "@/lib/approvals";
import { APPROVAL_KINDS, APPROVAL_LABEL, type ApprovalKind } from "@/lib/approvals-shared";
import { logActivity } from "@/lib/audit";

/** The administration sends a تكليف الاختبارات or an إقرار إنهاء المنهج to some teachers (or all of them). */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json();
  const kind = body.kind as ApprovalKind;
  if (!APPROVAL_KINDS.includes(kind)) return NextResponse.json({ error: "نوع غير صحيح" }, { status: 400 });
  const clean = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const title = clean(body.title, 200) ?? APPROVAL_LABEL[kind];
  const dueDate = typeof body.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? body.dueDate : null;

  const { data: teachers } = await supabaseAdmin.from("users").select("id").eq("role", "teacher").is("deleted_at", null);
  const valid = new Set((teachers ?? []).map((t) => t.id as string));
  const requested: string[] = body.all === true ? [...valid] : Array.isArray(body.teacherIds) ? body.teacherIds.filter((id: unknown): id is string => typeof id === "string" && valid.has(id)) : [];
  const teacherIds = [...new Set(requested)];
  if (teacherIds.length === 0) return NextResponse.json({ error: "اختر معلمًا واحدًا على الأقل" }, { status: 400 });

  const result = await createApprovals({ kind, teacherIds, title, subject: clean(body.subject, 200), details: clean(body.details, 2000), dueDate, createdBy: session.user.id });
  if (result.error) return NextResponse.json({ error: "شغّل أمر الـSQL الخاص بالموافقات في Supabase أولاً" }, { status: 500 });
  await logActivity({ actorId: session.user.id, actorName: session.user.name ?? "", action: "send_approval", details: `${APPROVAL_LABEL[kind]}: ${result.created} معلم` });
  return NextResponse.json({ created: result.created });
}

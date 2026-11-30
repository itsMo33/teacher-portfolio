import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { supabaseAdmin } from "@/lib/supabase/server";
import { canReview } from "@/lib/weekly-review";
import { createApprovals } from "@/lib/approvals";
import { APPROVAL_KINDS, APPROVAL_LABEL, type ApprovalKind } from "@/lib/approvals-shared";
import { logActivity } from "@/lib/audit";

/** The administration sends a تكليف الاختبارات or an إقرار إنهاء المنهج: one PDF per teacher (a file may be shared). */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await req.json();
  const kind = body.kind as ApprovalKind;
  if (!APPROVAL_KINDS.includes(kind)) return NextResponse.json({ error: "نوع غير صحيح" }, { status: 400 });
  const clean = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const title = clean(body.title, 200) ?? APPROVAL_LABEL[kind];

  const { data: teachers } = await supabaseAdmin.from("users").select("id").eq("role", "teacher").is("deleted_at", null);
  const valid = new Set((teachers ?? []).map((t) => t.id as string));
  const seen = new Set<string>();
  const items: { teacherId: string; filePath: string; fileName: string }[] = [];
  for (const i of Array.isArray(body.items) ? body.items : []) {
    if (typeof i?.teacherId !== "string" || !valid.has(i.teacherId) || seen.has(i.teacherId)) continue;
    if (typeof i.filePath !== "string" || !i.filePath.startsWith("approvals/uploads/") || i.filePath.includes("..")) continue;
    seen.add(i.teacherId);
    items.push({ teacherId: i.teacherId, filePath: i.filePath, fileName: clean(i.fileName, 200) ?? "الملف.pdf" });
  }
  if (items.length === 0) return NextResponse.json({ error: "اختر معلمًا وأرفق ملف PDF له" }, { status: 400 });

  const result = await createApprovals({ kind, title, details: clean(body.details, 2000), createdBy: session.user.id, items });
  if (result.error) return NextResponse.json({ error: "شغّل أمر الـSQL الخاص بملفات الموافقات في Supabase أولاً" }, { status: 500 });
  await logActivity({ actorId: session.user.id, actorName: session.user.name ?? "", action: "send_approval", details: `${APPROVAL_LABEL[kind]}: ${result.created} معلم` });
  return NextResponse.json({ created: result.created });
}

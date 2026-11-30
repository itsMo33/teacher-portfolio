import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { canReview } from "@/lib/weekly-review";
import { approveRequest, deleteRequest, getApproval } from "@/lib/approvals";
import { APPROVAL_LABEL } from "@/lib/approvals-shared";
import { logActivity } from "@/lib/audit";

/** The teacher approves the request and sends it back to the administration. */
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "teacher") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const result = await approveRequest(id, { id: session.user.id, name: session.user.name ?? "" });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
  const item = await getApproval(id);
  await logActivity({
    actorId: session.user.id,
    actorName: session.user.name ?? "",
    action: "approve_request",
    details: item ? APPROVAL_LABEL[item.kind] : undefined,
  });
  return NextResponse.json({ success: true });
}

/** The administration deletes a request, whether or not the teacher approved it. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const result = await deleteRequest(id);
  if (!result.deleted || !result.view) return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
  await logActivity({
    actorId: session.user.id,
    actorName: session.user.name ?? "",
    action: "delete_approval",
    targetTeacherId: result.view.teacherId,
    targetTeacherName: result.view.teacherName,
    details: `${APPROVAL_LABEL[result.view.kind]} (${result.view.status === "approved" ? "كان موافقًا عليه" : "بانتظار الموافقة"})`,
  });
  return NextResponse.json({ success: true });
}

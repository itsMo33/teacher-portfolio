import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { canReview } from "@/lib/weekly-review";
import { listApprovalFiles } from "@/lib/approvals";
import { buildApprovalsBundle } from "@/lib/approval-pdf";
import { APPROVAL_KINDS, type ApprovalKind } from "@/lib/approvals-shared";

export const maxDuration = 60;

const MAX_FORMS = 120;

/** Every request of a kind and status in one PDF (the PDFs one after the other, with the teachers' approvals), for printing together. */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const kindParam = req.nextUrl.searchParams.get("kind");
  const kind = APPROVAL_KINDS.includes(kindParam as ApprovalKind) ? (kindParam as ApprovalKind) : undefined;
  const status = req.nextUrl.searchParams.get("status") === "pending" ? "pending" : "approved";
  const entries = (await listApprovalFiles({ kind, status })).sort((a, b) => a.view.teacherName.localeCompare(b.view.teacherName, "ar")).slice(0, MAX_FORMS);
  const bytes = await buildApprovalsBundle(entries.map((e) => ({ item: e.view, filePath: e.filePath })));
  if (!bytes) return NextResponse.json({ error: "لا توجد ملفات للطباعة" }, { status: 404 });
  return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="approvals.pdf"', "Cache-Control": "private, no-store" } });
}

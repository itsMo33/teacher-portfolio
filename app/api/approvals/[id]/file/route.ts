import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { canReview } from "@/lib/weekly-review";
import { listApprovalFiles } from "@/lib/approvals";
import { buildApprovalPdf } from "@/lib/approval-pdf";

export const maxDuration = 60;

/** The request's PDF. Before the teacher approves it is the administration's file as it is; after, it carries a final page with
 *  his approval. Only the teacher it was sent to and the administration can open it. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const [entry] = await listApprovalFiles({ id });
  if (!entry) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const mine = entry.view.teacherId === session.user.id;
  if (!mine && !canReview(session.user)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const bytes = await buildApprovalPdf(entry.view, entry.filePath);
  if (!bytes) return NextResponse.json({ error: "لا يوجد ملف" }, { status: 404 });
  return new NextResponse(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="approval-${id.slice(0, 8)}.pdf"`, "Cache-Control": "private, no-store" },
  });
}

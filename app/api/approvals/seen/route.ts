import { NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { canReview } from "@/lib/weekly-review";
import { markApprovalsSeen } from "@/lib/approvals";

/** The administrator opened the approvals page: what was new for them is no longer new. */
export async function POST() {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  await markApprovalsSeen(session.user.id);
  return NextResponse.json({ success: true });
}

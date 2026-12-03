import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { supabaseAdmin } from "@/lib/supabase/server";
import { canReview } from "@/lib/weekly-review";
import { logActivity } from "@/lib/audit";

const DOCUMENT_TYPES = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/msword"];

/** The reviewer accepts, in one click, the PDF and Word files that still have no verdict (the kind that was accepted
 *  almost every time before). Pictures are never accepted this way, and a file that already has a verdict is left alone. */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { ids } = await req.json();
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || ids.some((i: unknown) => typeof i !== "string")) {
    return NextResponse.json({ error: "قائمة ملفات غير صحيحة" }, { status: 400 });
  }
  const { data, error } = await supabaseAdmin
    .from("attachments")
    .update({ review_status: "accepted", review_note: null, reviewed_at: new Date().toISOString() })
    .in("id", ids)
    .is("review_status", null)
    .is("deleted_at", null)
    .in("mime_type", DOCUMENT_TYPES)
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await logActivity({ actorId: session.user.id, actorName: session.user.name ?? "", action: "bulk_accept_files", details: `قبول ${data?.length ?? 0} ملف (PDF/Word) بضغطة واحدة` });
  return NextResponse.json({ accepted: data?.length ?? 0, skipped: ids.length - (data?.length ?? 0) });
}

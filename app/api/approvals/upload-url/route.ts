import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { auth } from "@/lib/auth/auth-options";
import { canReview } from "@/lib/weekly-review";
import { createUploadSignedUrl, PORTFOLIO_BUCKET } from "@/lib/supabase/storage";

const MAX_PDF_BYTES = 20 * 1024 * 1024;

/** A signed upload URL for one request PDF: it goes straight from the browser to storage. */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canReview(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { fileName, size } = await req.json();
  if (typeof fileName !== "string" || !fileName.toLowerCase().endsWith(".pdf")) return NextResponse.json({ error: "الملف لازم يكون PDF" }, { status: 400 });
  if (typeof size !== "number" || size > MAX_PDF_BYTES) return NextResponse.json({ error: "حجم الملف كبير (الحد 20MB)" }, { status: 400 });

  const path = `approvals/uploads/${randomUUID()}.pdf`;
  try {
    const { signedUrl } = await createUploadSignedUrl(PORTFOLIO_BUCKET, path);
    return NextResponse.json({ path, signedUrl });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to create upload URL" }, { status: 500 });
  }
}

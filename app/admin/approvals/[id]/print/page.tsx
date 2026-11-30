import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { canReview } from "@/lib/weekly-review";
import { getApproval } from "@/lib/approvals";
import { ApprovalDocument } from "@/components/approvals/ApprovalDocument";
import { PrintButton } from "@/components/admin/PrintButton";

export default async function AdminApprovalPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session || !canReview(session.user)) redirect("/admin");
  const item = await getApproval(id);
  if (!item) notFound();
  return (
    <div className="flex flex-col gap-4">
      <div className="no-print">
        <PrintButton />
      </div>
      <ApprovalDocument item={item} />
    </div>
  );
}

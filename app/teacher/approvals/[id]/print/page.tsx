import { notFound } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { getApproval } from "@/lib/approvals";
import { ApprovalDocument } from "@/components/approvals/ApprovalDocument";
import { PrintButton } from "@/components/admin/PrintButton";

/** The teacher prints his own approved form. */
export default async function TeacherApprovalPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const item = await getApproval(id);
  if (!item || item.teacherId !== session!.user.id || item.status !== "approved") notFound();
  return (
    <div className="flex flex-col gap-4">
      <div className="no-print">
        <PrintButton />
      </div>
      <ApprovalDocument item={item} />
    </div>
  );
}

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { canReview } from "@/lib/weekly-review";
import { listApprovals } from "@/lib/approvals";
import { APPROVAL_KINDS, type ApprovalKind } from "@/lib/approvals-shared";
import { ApprovalDocument } from "@/components/approvals/ApprovalDocument";
import { PrintButton } from "@/components/admin/PrintButton";

/** Every form of a kind and status, one per page. */
export default async function AdminApprovalsPrintAllPage({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string }> }) {
  const sp = await searchParams;
  const session = await auth();
  if (!session || !canReview(session.user)) redirect("/admin");
  const kind = APPROVAL_KINDS.includes(sp.kind as ApprovalKind) ? (sp.kind as ApprovalKind) : undefined;
  const status = sp.status === "pending" ? "pending" : "approved";
  const items = (await listApprovals({ kind, status })).sort((a, b) => a.teacherName.localeCompare(b.teacherName, "ar"));
  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex items-center gap-3">
        <PrintButton />
        <span className="text-sm text-slate-500">{items.length} نموذج</span>
      </div>
      {items.length === 0 && <p className="text-sm text-slate-400">لا توجد نماذج للطباعة.</p>}
      {items.map((item, index) => (
        <ApprovalDocument key={item.id} item={item} breakAfter={index < items.length - 1} />
      ))}
    </div>
  );
}

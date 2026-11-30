import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { supabaseAdmin } from "@/lib/supabase/server";
import { canReview } from "@/lib/weekly-review";
import { listApprovals } from "@/lib/approvals";
import { AdminApprovals } from "@/components/approvals/AdminApprovals";

export default async function AdminApprovalsPage() {
  const session = await auth();
  if (!session || !canReview(session.user)) redirect("/admin");

  const [{ data: teachers }, items] = await Promise.all([
    supabaseAdmin.from("users").select("id, name").eq("role", "teacher").is("deleted_at", null).order("name"),
    listApprovals(),
  ]);

  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">التكاليف والإقرارات</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">أرفق ملف PDF لكل معلم (تكليف الاختبارات أو إقرار إنهاء المنهج). يقرأ المعلم الملف ويوافق ويرسل، فيصل تنبيه للإدارة، ويمكن للطرفين الطباعة مع صفحة الموافقة.</p>
      </div>
      <AdminApprovals teachers={(teachers ?? []).map((t) => ({ id: t.id as string, name: t.name as string }))} items={items} />
    </div>
  );
}

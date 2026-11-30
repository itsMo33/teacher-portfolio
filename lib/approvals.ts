import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { sendPush } from "@/lib/push";
import { PORTFOLIO_BUCKET } from "@/lib/supabase/storage";
import { APPROVAL_LABEL, type ApprovalKind, type ApprovalView } from "@/lib/approvals-shared";

const SELECT = "id, kind, teacher_id, title, subject, details, due_date, created_at, status, approved_at, file_path, file_name, teacher:users!approval_requests_teacher_id_fkey(name)";

type Row = {
  id: string;
  kind: ApprovalKind;
  teacher_id: string;
  title: string;
  subject: string | null;
  details: string | null;
  due_date: string | null;
  created_at: string;
  status: "pending" | "approved";
  approved_at: string | null;
  file_path: string | null;
  file_name: string | null;
  teacher: { name: string } | { name: string }[] | null;
};

/** The page's own view, without the storage path. */
function toView(r: Row): ApprovalView {
  return {
    id: r.id,
    kind: r.kind,
    teacherId: r.teacher_id,
    teacherName: (Array.isArray(r.teacher) ? r.teacher[0]?.name : r.teacher?.name) ?? "",
    title: r.title,
    subject: r.subject,
    details: r.details,
    fileName: r.file_name,
    dueDate: r.due_date,
    createdAt: r.created_at,
    status: r.status,
    approvedAt: r.approved_at,
  };
}

/** Every request, or a teacher's own. A missing table (the SQL not run yet) reads as "none". */
export async function listApprovals(opts: { teacherId?: string; kind?: ApprovalKind; status?: "pending" | "approved"; id?: string } = {}): Promise<ApprovalView[]> {
  let q = supabaseAdmin.from("approval_requests").select(SELECT).order("created_at", { ascending: false });
  if (opts.teacherId) q = q.eq("teacher_id", opts.teacherId);
  if (opts.kind) q = q.eq("kind", opts.kind);
  if (opts.status) q = q.eq("status", opts.status);
  if (opts.id) q = q.eq("id", opts.id);
  const { data, error } = await q;
  if (error) return [];
  return ((data ?? []) as unknown as Row[]).map(toView);
}

export async function getApproval(id: string): Promise<ApprovalView | null> {
  return (await listApprovals({ id }))[0] ?? null;
}

/** A request with the place of its PDF in storage (for the server only). */
export async function listApprovalFiles(opts: { id?: string; kind?: ApprovalKind; status?: "pending" | "approved" }): Promise<{ view: ApprovalView; filePath: string | null }[]> {
  let q = supabaseAdmin.from("approval_requests").select(SELECT).order("created_at", { ascending: true });
  if (opts.id) q = q.eq("id", opts.id);
  if (opts.kind) q = q.eq("kind", opts.kind);
  if (opts.status) q = q.eq("status", opts.status);
  const { data, error } = await q;
  if (error) return [];
  return ((data ?? []) as unknown as Row[]).map((r) => ({ view: toView(r), filePath: r.file_path }));
}

/** What waits for a teacher's approval, by kind. */
export async function pendingByKind(teacherId: string): Promise<Record<ApprovalKind, number>> {
  const out: Record<ApprovalKind, number> = { exam_assignment: 0, curriculum_ack: 0 };
  const { data } = await supabaseAdmin.from("approval_requests").select("kind").eq("teacher_id", teacherId).eq("status", "pending");
  for (const r of data ?? []) out[r.kind as ApprovalKind]++;
  return out;
}

/** The accounts that handle approvals: the full administrators (رائد, the manager and the other agents without a scope). */
export async function getApprovalAdminIds(): Promise<string[]> {
  const { data } = await supabaseAdmin.from("users").select("id, restricted_category").in("role", ["agent", "manager"]).is("deleted_at", null);
  return (data ?? []).filter((u) => !u.restricted_category).map((u) => u.id as string);
}

export async function createApprovals(input: {
  kind: ApprovalKind;
  title: string;
  details: string | null;
  createdBy: string;
  /** One request per teacher, each with its own PDF (several teachers may share one file). */
  items: { teacherId: string; filePath: string; fileName: string }[];
}): Promise<{ created: number; error?: string }> {
  const rows = input.items.map((i) => ({
    kind: input.kind,
    teacher_id: i.teacherId,
    title: input.title,
    details: input.details,
    file_path: i.filePath,
    file_name: i.fileName,
    created_by: input.createdBy,
  }));
  const { error } = await supabaseAdmin.from("approval_requests").insert(rows);
  if (error) return { created: 0, error: error.message };
  // each teacher is told once, on every device
  await Promise.all(
    [...new Set(input.items.map((i) => i.teacherId))].map((id) =>
      sendPush([id], { title: APPROVAL_LABEL[input.kind], body: `وصلك ${APPROVAL_LABEL[input.kind]} بانتظار موافقتك.`, url: "/teacher/portfolio/tasks_assignments", tag: `approval-${input.kind}` }),
    ),
  );
  return { created: rows.length };
}

/** The teacher approves and sends it: it becomes "approved" and the administration is told. */
export async function approveRequest(id: string, teacher: { id: string; name: string }): Promise<{ ok: boolean; error?: string }> {
  const { data, error } = await supabaseAdmin
    .from("approval_requests")
    .update({ status: "approved", approved_at: new Date().toISOString(), seen_by: [] })
    .eq("id", id)
    .eq("teacher_id", teacher.id)
    .eq("status", "pending")
    .select("kind")
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "لا يوجد طلب بانتظار موافقتك بهذا الرقم" };
  const label = APPROVAL_LABEL[data.kind as ApprovalKind];
  await sendPush(await getApprovalAdminIds(), { title: `موافقة معلم: ${label}`, body: `${teacher.name} وافق وأرسل ${label}.`, url: "/admin/approvals", tag: "approval-approved" });
  return { ok: true };
}

/** The administration deletes a request in any state, even one the teacher already approved. Its PDF goes too, unless
 *  another request still uses the same file. */
export async function deleteRequest(id: string): Promise<{ deleted: boolean; view?: ApprovalView }> {
  const { data: row } = await supabaseAdmin.from("approval_requests").select(SELECT).eq("id", id).maybeSingle();
  if (!row) return { deleted: false };
  const { error } = await supabaseAdmin.from("approval_requests").delete().eq("id", id);
  if (error) return { deleted: false };
  const path = (row as unknown as Row).file_path;
  if (path) {
    const { count } = await supabaseAdmin.from("approval_requests").select("id", { count: "exact", head: true }).eq("file_path", path);
    if (!count) await supabaseAdmin.storage.from(PORTFOLIO_BUCKET).remove([path]).catch(() => {});
  }
  return { deleted: true, view: toView(row as unknown as Row) };
}

/** Approved requests this administrator has not opened yet (the number on the bell). */
export async function countNewApprovals(adminId: string): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from("approval_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "approved")
    .not("seen_by", "cs", `{${adminId}}`);
  return error ? 0 : count ?? 0;
}

/** Marks every approved request as seen by this administrator (each administrator is told separately). */
export async function markApprovalsSeen(adminId: string): Promise<void> {
  const { data } = await supabaseAdmin.from("approval_requests").select("id, seen_by").eq("status", "approved").not("seen_by", "cs", `{${adminId}}`);
  await Promise.all((data ?? []).map((r) => supabaseAdmin.from("approval_requests").update({ seen_by: [...((r.seen_by as string[]) ?? []), adminId] }).eq("id", r.id as string)));
}

/** What an approval request is, shared by the server and the pages (no database here). */
export type ApprovalKind = "exam_assignment" | "curriculum_ack";

export const APPROVAL_KINDS: ApprovalKind[] = ["exam_assignment", "curriculum_ack"];

export const APPROVAL_LABEL: Record<ApprovalKind, string> = {
  exam_assignment: "تكليف الاختبارات",
  curriculum_ack: "إقرار إنهاء المنهج",
};

/** The sentence on the approval page added after the administration's PDF. */
export const APPROVAL_STATEMENT: Record<ApprovalKind, string> = {
  exam_assignment: "أقرّ بأنني اطلعت على التكليف الموضّح في الملف المرفق، وأوافق عليه وأتعهد بتنفيذه في الموعد المحدد.",
  curriculum_ack: "أقرّ بأنني اطلعت على الإقرار الموضّح في الملف المرفق، وأوافق على ما ورد فيه وأتحمل المسؤولية النظامية عنه.",
};

export interface ApprovalView {
  id: string;
  kind: ApprovalKind;
  teacherId: string;
  teacherName: string;
  title: string;
  subject: string | null;
  details: string | null;
  /** The attached PDF's name (null for a request made before files were attached). */
  fileName: string | null;
  dueDate: string | null;
  createdAt: string;
  status: "pending" | "approved";
  approvedAt: string | null;
}

export function formatRiyadhDate(iso: string): string {
  return new Date(iso).toLocaleDateString("ar-SA", { timeZone: "Asia/Riyadh", calendar: "gregory", year: "numeric", month: "long", day: "numeric" });
}

export function formatRiyadhDateTime(iso: string): string {
  return new Date(iso).toLocaleString("ar-SA", { timeZone: "Asia/Riyadh", calendar: "gregory", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

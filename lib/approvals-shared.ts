/** What an approval request is, shared by the server and the pages (no database here). */
export type ApprovalKind = "exam_assignment" | "curriculum_ack";

export const APPROVAL_KINDS: ApprovalKind[] = ["exam_assignment", "curriculum_ack"];

export const APPROVAL_LABEL: Record<ApprovalKind, string> = {
  exam_assignment: "تكليف الاختبارات",
  curriculum_ack: "إقرار إنهاء المنهج",
};

/** The text the administration starts from (it can be changed before sending). */
export const APPROVAL_DEFAULT_DETAILS: Record<ApprovalKind, string> = {
  exam_assignment: "تم تكليفكم بوضع اختبارات المقرر الموضّح أدناه، وتسليمها للإدارة في الموعد المحدد.",
  curriculum_ack: "أقرّ بأنني أنهيت تدريس المنهج المقرر لمقرراتي للفصل الدراسي الحالي.",
};

/** The sentence under the form's approval box. */
export const APPROVAL_STATEMENT: Record<ApprovalKind, string> = {
  exam_assignment: "أقرّ بموافقتي على التكليف الموضّح أعلاه، وأتعهد بتنفيذه في الموعد المحدد.",
  curriculum_ack: "أقرّ بصحة ما ورد أعلاه، وأتحمل المسؤولية النظامية عنه.",
};

export interface ApprovalView {
  id: string;
  kind: ApprovalKind;
  teacherId: string;
  teacherName: string;
  title: string;
  subject: string | null;
  details: string | null;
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

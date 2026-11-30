"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { APPROVAL_LABEL, formatRiyadhDate, formatRiyadhDateTime, type ApprovalView } from "@/lib/approvals-shared";

/** The requests the administration sent to this teacher: approve and send, then print. */
export function TeacherApprovals({ items, readOnly }: { items: ApprovalView[]; readOnly: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function approve(item: ApprovalView) {
    if (!window.confirm(`تأكيد الموافقة وإرسال «${APPROVAL_LABEL[item.kind]}» للإدارة؟ لا يمكن التراجع بعد الإرسال.`)) return;
    setBusy(item.id);
    setError("");
    const res = await fetch(`/api/approvals/${item.id}`, { method: "POST" });
    setBusy(null);
    if (!res.ok) {
      setError((await res.json().catch(() => ({}))).error ?? "تعذّر الإرسال");
      return;
    }
    router.refresh();
  }

  if (items.length === 0) return <p className="text-sm text-slate-400">لا توجد طلبات من الإدارة حاليًا.</p>;

  return (
    <div className="flex flex-col gap-3">
      {error && <p className="text-sm text-red-600">{error}</p>}
      {items.map((item) => {
        const approved = item.status === "approved";
        return (
          <div key={item.id} className="surface flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-900 dark:text-slate-50">{item.title}</p>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${approved ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300" : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"}`}>
                {approved ? "تمت الموافقة والإرسال" : "بانتظار موافقتك"}
              </span>
            </div>
            {item.subject && <p className="text-sm text-slate-600 dark:text-slate-300">المادة / الصف: {item.subject}</p>}
            {item.dueDate && <p className="text-sm text-slate-600 dark:text-slate-300">موعد التسليم: {formatRiyadhDate(`${item.dueDate}T12:00:00+03:00`)}</p>}
            {item.details && <p className="whitespace-pre-line text-sm leading-6 text-slate-600 dark:text-slate-300">{item.details}</p>}
            <p className="text-xs text-slate-400">أُرسل بتاريخ {formatRiyadhDate(item.createdAt)}{approved && item.approvedAt ? ` · وافقت بتاريخ ${formatRiyadhDateTime(item.approvedAt)}` : ""}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {!approved && !readOnly && (
                <button type="button" disabled={busy === item.id} onClick={() => approve(item)} className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                  {busy === item.id ? "..." : "موافق وإرسال"}
                </button>
              )}
              {approved && (
                <Link href={`/teacher/approvals/${item.id}/print`} target="_blank" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  طباعة
                </Link>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

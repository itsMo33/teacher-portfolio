"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { APPROVAL_LABEL, formatRiyadhDate, formatRiyadhDateTime, type ApprovalView } from "@/lib/approvals-shared";

/** The PDF itself, shown in the page (fetched as a blob: the site's frame protection allows only that). */
function PdfViewer({ id, version }: { id: string; version: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    fetch(`/api/approvals/${id}/file`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("no file"))))
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, version]);

  if (failed) return <p className="text-sm text-red-600">تعذّر عرض الملف.</p>;
  if (!url) return <p className="text-sm text-slate-400">جارٍ تحميل الملف...</p>;
  return <iframe src={url} title="الملف" className="h-[70vh] w-full rounded-lg border border-slate-200 bg-white dark:border-slate-700" />;
}

/** The requests the administration sent to this teacher: read the PDF, approve and send, then print. */
export function TeacherApprovals({ items, readOnly }: { items: ApprovalView[]; readOnly: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [shown, setShown] = useState<Set<string>>(() => new Set(items.filter((i) => i.status === "pending").map((i) => i.id)));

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

  function toggle(id: string) {
    setShown((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (items.length === 0) return <p className="text-sm text-slate-400">لا توجد طلبات من الإدارة حاليًا.</p>;

  return (
    <div className="flex flex-col gap-3">
      {error && <p className="text-sm text-red-600">{error}</p>}
      {items.map((item) => {
        const approved = item.status === "approved";
        const open = shown.has(item.id);
        return (
          <div key={item.id} className="surface flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-slate-900 dark:text-slate-50">{item.title}</p>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${approved ? "bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300" : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"}`}>
                {approved ? "تمت الموافقة والإرسال" : "بانتظار موافقتك"}
              </span>
            </div>
            {item.details && <p className="whitespace-pre-line text-sm leading-6 text-slate-600 dark:text-slate-300">{item.details}</p>}
            <p className="text-xs text-slate-400">
              أُرسل بتاريخ {formatRiyadhDate(item.createdAt)}
              {approved && item.approvedAt ? ` · وافقت بتاريخ ${formatRiyadhDateTime(item.approvedAt)}` : ""}
            </p>
            {item.fileName && open && <PdfViewer id={item.id} version={item.status} />}
            <div className="flex flex-wrap gap-2 pt-1">
              {!approved && !readOnly && (
                <button type="button" disabled={busy === item.id || !item.fileName} onClick={() => approve(item)} className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                  {busy === item.id ? "..." : "موافق وإرسال"}
                </button>
              )}
              {item.fileName && (
                <button type="button" onClick={() => toggle(item.id)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  {open ? "إخفاء الملف" : "عرض الملف"}
                </button>
              )}
              {item.fileName && (
                <a href={`/api/approvals/${item.id}/file`} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  {approved ? "فتح للطباعة (مع موافقتي)" : "فتح في صفحة"}
                </a>
              )}
            </div>
            {!item.fileName && <p className="text-xs text-red-600">لا يوجد ملف مرفق بهذا الطلب. تواصل مع الإدارة.</p>}
          </div>
        );
      })}
    </div>
  );
}

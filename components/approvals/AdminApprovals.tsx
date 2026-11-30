"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { APPROVAL_DEFAULT_DETAILS, APPROVAL_KINDS, APPROVAL_LABEL, formatRiyadhDate, formatRiyadhDateTime, type ApprovalKind, type ApprovalView } from "@/lib/approvals-shared";

/** The administration's page: send a request to teachers, follow who approved, print. */
export function AdminApprovals({ teachers, items }: { teachers: { id: string; name: string }[]; items: ApprovalView[] }) {
  const router = useRouter();

  // tell the server these were opened (the bell stops counting them for this administrator)
  useEffect(() => {
    fetch("/api/approvals/seen", { method: "POST" }).then(() => router.refresh()).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [kind, setKind] = useState<ApprovalKind>("exam_assignment");
  const [title, setTitle] = useState(APPROVAL_LABEL.exam_assignment);
  const [subject, setSubject] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [details, setDetails] = useState(APPROVAL_DEFAULT_DETAILS.exam_assignment);
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [filterKind, setFilterKind] = useState<"all" | ApprovalKind>("all");
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "approved">("all");

  function chooseKind(next: ApprovalKind) {
    setKind(next);
    setTitle(APPROVAL_LABEL[next]);
    setDetails(APPROVAL_DEFAULT_DETAILS[next]);
  }

  const visible = useMemo(() => teachers.filter((t) => !query.trim() || t.name.includes(query.trim())), [teachers, query]);
  const shown = items.filter((i) => (filterKind === "all" || i.kind === filterKind) && (filterStatus === "all" || i.status === filterStatus));
  const printQuery = `${filterKind === "all" ? "" : `kind=${filterKind}&`}status=${filterStatus === "all" ? "approved" : filterStatus}`;

  async function send() {
    setBusy(true);
    setMessage(null);
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, title, subject, dueDate, details, all, teacherIds: [...picked] }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage({ ok: false, text: data.error ?? "تعذّر الإرسال" });
    setMessage({ ok: true, text: `أُرسل إلى ${data.created} معلم` });
    setPicked(new Set());
    setAll(false);
    router.refresh();
  }

  async function cancel(id: string) {
    if (!window.confirm("إلغاء هذا الطلب؟")) return;
    const res = await fetch(`/api/approvals/${id}`, { method: "DELETE" });
    if (!res.ok) return setMessage({ ok: false, text: (await res.json().catch(() => ({}))).error ?? "تعذّر الإلغاء" });
    router.refresh();
  }

  const select = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50";
  const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50";

  return (
    <div className="flex flex-col gap-6">
      <section className="surface flex flex-col gap-4 p-5">
        <h3 className="font-bold text-slate-900 dark:text-slate-50">إرسال طلب لمعلمين</h3>
        <div className="flex gap-2">
          {APPROVAL_KINDS.map((k) => (
            <button key={k} type="button" onClick={() => chooseKind(k)} className={`rounded-lg px-4 py-2 text-sm font-medium ${kind === k ? "bg-[var(--brand-primary)] text-white" : "border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200"}`}>
              {APPROVAL_LABEL[k]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            الموضوع
            <input className={field} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            المادة / الصف (اختياري)
            <input className={field} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            موعد التسليم (اختياري)
            <input type="date" className={field} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          التفاصيل
          <textarea className={`${field} min-h-24`} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} />
        </label>

        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
            كل المعلمين ({teachers.length})
          </label>
          {!all && (
            <>
              <input className={field} placeholder="ابحث عن معلم" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                {visible.map((t) => (
                  <label key={t.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                    <input
                      type="checkbox"
                      checked={picked.has(t.id)}
                      onChange={(e) => {
                        const next = new Set(picked);
                        if (e.target.checked) next.add(t.id);
                        else next.delete(t.id);
                        setPicked(next);
                      }}
                    />
                    {t.name}
                  </label>
                ))}
                {visible.length === 0 && <p className="p-2 text-sm text-slate-400">لا نتائج</p>}
              </div>
              <p className="text-xs text-slate-500">المحدد: {picked.size}</p>
            </>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button type="button" disabled={busy || (!all && picked.size === 0)} onClick={send} className="rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? "..." : "إرسال للمعلمين"}
          </button>
          {message && <p className={`text-sm ${message.ok ? "text-green-700 dark:text-green-300" : "text-red-600"}`}>{message.text}</p>}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 dark:text-slate-50">المرسل ({shown.length})</h3>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select className={select} value={filterKind} onChange={(e) => setFilterKind(e.target.value as typeof filterKind)}>
              <option value="all">كل الأنواع</option>
              {APPROVAL_KINDS.map((k) => (
                <option key={k} value={k}>
                  {APPROVAL_LABEL[k]}
                </option>
              ))}
            </select>
            <select className={select} value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)}>
              <option value="all">كل الحالات</option>
              <option value="pending">بانتظار الموافقة</option>
              <option value="approved">وافقوا</option>
            </select>
            <Link href={`/admin/approvals/print?${printQuery}`} target="_blank" className="rounded-lg border border-slate-300 px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              طباعة الكل ({printQuery.includes("status=pending") ? "بانتظار الموافقة" : "من وافقوا"})
            </Link>
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-slate-400">لا يوجد شيء بعد.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-right dark:bg-slate-900">
                <tr>
                  <th className="px-3 py-2 font-semibold">المعلم</th>
                  <th className="px-3 py-2 font-semibold">النوع</th>
                  <th className="px-3 py-2 font-semibold">أُرسل</th>
                  <th className="px-3 py-2 font-semibold">الحالة</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => (
                  <tr key={i.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-3 py-2">{i.teacherName}</td>
                    <td className="px-3 py-2">{APPROVAL_LABEL[i.kind]}</td>
                    <td className="px-3 py-2">{formatRiyadhDate(i.createdAt)}</td>
                    <td className="px-3 py-2">
                      {i.status === "approved" ? <span className="text-green-700 dark:text-green-300">وافق · {i.approvedAt ? formatRiyadhDateTime(i.approvedAt) : ""}</span> : <span className="text-amber-700 dark:text-amber-300">بانتظار الموافقة</span>}
                    </td>
                    <td className="space-x-3 px-3 py-2 text-left">
                      <Link href={`/admin/approvals/${i.id}/print`} target="_blank" className="text-[var(--brand-primary)] hover:underline">
                        طباعة
                      </Link>
                      {i.status === "pending" && (
                        <button type="button" onClick={() => cancel(i.id)} className="text-red-600 hover:underline">
                          إلغاء
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

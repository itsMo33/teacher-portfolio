"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { APPROVAL_KINDS, APPROVAL_LABEL, formatRiyadhDate, formatRiyadhDateTime, type ApprovalKind, type ApprovalView } from "@/lib/approvals-shared";

const MAX_BYTES = 20 * 1024 * 1024;

/** The administration's page: attach a PDF for each teacher, send, follow who approved, print. */
export function AdminApprovals({ teachers, items }: { teachers: { id: string; name: string }[]; items: ApprovalView[] }) {
  const router = useRouter();

  // tell the server these were opened (the bell stops counting them for this administrator)
  useEffect(() => {
    fetch("/api/approvals/seen", { method: "POST" })
      .then(() => router.refresh())
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [kind, setKind] = useState<ApprovalKind>("exam_assignment");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [sharedFile, setSharedFile] = useState<File | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ownFiles, setOwnFiles] = useState<Record<string, File | undefined>>({});
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [filterKind, setFilterKind] = useState<"all" | ApprovalKind>("all");
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "approved">("all");

  const visible = useMemo(() => teachers.filter((t) => !query.trim() || t.name.includes(query.trim())), [teachers, query]);
  const pickedTeachers = teachers.filter((t) => picked.has(t.id));
  const fileOf = (id: string) => ownFiles[id] ?? sharedFile ?? null;
  const missing = pickedTeachers.filter((t) => !fileOf(t.id));
  const shown = items.filter((i) => (filterKind === "all" || i.kind === filterKind) && (filterStatus === "all" || i.status === filterStatus));
  const printQuery = `${filterKind === "all" ? "" : `kind=${filterKind}&`}status=${filterStatus === "pending" ? "pending" : "approved"}`;

  function checkPdf(file: File | undefined | null): string | null {
    if (!file) return null;
    if (!file.name.toLowerCase().endsWith(".pdf")) return "الملف لازم يكون PDF";
    if (file.size > MAX_BYTES) return "حجم الملف كبير (الحد 20MB)";
    return null;
  }

  async function upload(file: File): Promise<string> {
    const urlRes = await fetch("/api/approvals/upload-url", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileName: file.name, size: file.size }) });
    if (!urlRes.ok) throw new Error((await urlRes.json().catch(() => ({}))).error ?? "تعذّر رفع الملف");
    const { path, signedUrl } = await urlRes.json();
    const put = await fetch(signedUrl, { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: file });
    if (!put.ok) throw new Error("تعذّر رفع الملف");
    return path as string;
  }

  async function send() {
    setMessage(null);
    for (const t of pickedTeachers) {
      const problem = checkPdf(fileOf(t.id));
      if (problem) return setMessage({ ok: false, text: `${t.name}: ${problem}` });
    }
    setBusy(true);
    try {
      // a file shared by several teachers is uploaded once
      const uploaded = new Map<File, string>();
      const requestItems: { teacherId: string; filePath: string; fileName: string }[] = [];
      for (const t of pickedTeachers) {
        const file = fileOf(t.id)!;
        if (!uploaded.has(file)) uploaded.set(file, await upload(file));
        requestItems.push({ teacherId: t.id, filePath: uploaded.get(file)!, fileName: file.name });
      }
      const res = await fetch("/api/approvals", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, title, details, items: requestItems }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "تعذّر الإرسال");
      setMessage({ ok: true, text: `أُرسل إلى ${data.created} معلم` });
      setPicked(new Set());
      setOwnFiles({});
      setSharedFile(null);
      setTitle("");
      setDetails("");
      router.refresh();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "تعذّر الإرسال" });
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: ApprovalView) {
    const text = item.status === "approved" ? `حذف «${APPROVAL_LABEL[item.kind]}» الخاص بـ ${item.teacherName}؟ المعلم وافق عليه، وسيُحذف نهائيًا مع ملفه وموافقته.` : `حذف «${APPROVAL_LABEL[item.kind]}» الخاص بـ ${item.teacherName}؟`;
    if (!window.confirm(text)) return;
    const res = await fetch(`/api/approvals/${item.id}`, { method: "DELETE" });
    if (!res.ok) return setMessage({ ok: false, text: (await res.json().catch(() => ({}))).error ?? "تعذّر الحذف" });
    router.refresh();
  }

  const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50";
  const select = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50";
  const fileBtn = "cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <div className="flex flex-col gap-6">
      <section className="surface flex flex-col gap-4 p-5">
        <h3 className="font-bold text-slate-900 dark:text-slate-50">إرسال طلب لمعلمين</h3>
        <div className="flex gap-2">
          {APPROVAL_KINDS.map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-lg px-4 py-2 text-sm font-medium ${kind === k ? "bg-[var(--brand-primary)] text-white" : "border border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200"}`}>
              {APPROVAL_LABEL[k]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            العنوان (اختياري)
            <input className={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={APPROVAL_LABEL[kind]} maxLength={200} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            ملاحظة للمعلم (اختياري)
            <input className={input} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} />
          </label>
        </div>

        <div className="flex flex-col gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-900">
          <p className="text-sm font-medium">ملف واحد لكل المحددين (اختياري)</p>
          <p className="text-xs text-slate-500">لو كل معلم له ملفه الخاص، اتركه فارغًا وأرفق لكل معلم ملفه في الأسفل.</p>
          <div className="flex items-center gap-2">
            <label className={fileBtn}>
              اختيار ملف PDF
              <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => setSharedFile(e.target.files?.[0] ?? null)} />
            </label>
            {sharedFile && <span className="text-xs text-slate-600 dark:text-slate-300">{sharedFile.name}</span>}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <input className={input} placeholder="ابحث عن معلم" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
            <label className="flex items-center gap-2 rounded px-2 py-1.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              <input
                type="checkbox"
                checked={visible.length > 0 && visible.every((t) => picked.has(t.id))}
                onChange={(e) => {
                  const next = new Set(picked);
                  for (const t of visible) {
                    if (e.target.checked) next.add(t.id);
                    else next.delete(t.id);
                  }
                  setPicked(next);
                }}
              />
              تحديد الكل ({visible.length})
            </label>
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
        </div>

        {pickedTeachers.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">ملف كل معلم ({pickedTeachers.length})</p>
            <div className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
              {pickedTeachers.map((t) => {
                const own = ownFiles[t.id];
                return (
                  <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-700">
                    <span className="font-medium">{t.name}</span>
                    <span className="flex items-center gap-2">
                      <span className={`text-xs ${fileOf(t.id) ? "text-slate-600 dark:text-slate-300" : "text-red-600"}`}>{own ? own.name : sharedFile ? `${sharedFile.name} (الملف المشترك)` : "لم يُرفق ملف"}</span>
                      <label className={fileBtn}>
                        {own ? "تغيير" : "ملف خاص"}
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            setOwnFiles((prev) => ({ ...prev, [t.id]: f }));
                          }}
                        />
                      </label>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          <button type="button" disabled={busy || pickedTeachers.length === 0 || missing.length > 0} onClick={send} className="rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? "جارٍ الرفع والإرسال..." : "إرسال للمعلمين"}
          </button>
          {missing.length > 0 && <p className="text-xs text-red-600">أرفق ملفًا لـ {missing.length} معلم</p>}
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
            <a href={`/api/approvals/print?${printQuery}`} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-300 px-3 py-2 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
              طباعة الكل ({filterStatus === "pending" ? "بانتظار الموافقة" : "من وافقوا"}) في ملف واحد
            </a>
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-slate-400">لا يوجد شيء بعد.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[680px] text-sm">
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
                      {i.fileName && (
                        <a href={`/api/approvals/${i.id}/file`} target="_blank" rel="noreferrer" className="text-[var(--brand-primary)] hover:underline">
                          {i.status === "approved" ? "عرض / طباعة مع الموافقة" : "عرض الملف"}
                        </a>
                      )}
                      <button type="button" onClick={() => remove(i)} className="text-red-600 hover:underline">
                        حذف
                      </button>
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

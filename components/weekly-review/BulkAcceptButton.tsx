"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** One click for the PDF and Word files that have no verdict yet. The reviewer is told what that means before it happens. */
export function BulkAcceptButton({ ids, sentBackShare }: { ids: string[]; sentBackShare: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  if (ids.length === 0) return null;

  async function run() {
    if (!window.confirm(`قبول ${ids.length} ملف (PDF وWord) بدون فتحها واحدًا واحدًا؟\n\nسابقًا أُعيد ${sentBackShare} من هذا النوع، فقد يكون بينها ملف يحتاج تعديلًا. تقدر تلغي قرار أي ملف بعدها.`)) return;
    setBusy(true);
    setMessage("");
    const res = await fetch("/api/weekly-review/bulk-accept", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage(data.error ?? "تعذّر القبول");
    setMessage(`قُبل ${data.accepted} ملف`);
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-900/20">
      <div className="min-w-0 flex-1 text-sm text-emerald-900 dark:text-emerald-100">
        <p className="font-semibold">{ids.length} ملف PDF أو Word بلا قرار</p>
        <p className="text-xs text-emerald-800 dark:text-emerald-200">هذا النوع كان يُقبل غالبًا. تقدر تقبلها دفعة واحدة وتتفرغ للصور والباقي.</p>
      </div>
      <button type="button" disabled={busy} onClick={run} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
        {busy ? "..." : `قبول الـ ${ids.length} دفعة واحدة`}
      </button>
      {message && <span className="text-xs text-emerald-800 dark:text-emerald-200">{message}</span>}
    </div>
  );
}

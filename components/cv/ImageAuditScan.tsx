"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Runs the picture audit batch after batch until every uploaded picture has been looked at. */
export function ImageAuditScan({ remaining, total }: { remaining: number; total: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(remaining);
  const [error, setError] = useState("");

  async function run() {
    setBusy(true);
    setError("");
    try {
      for (let guard = 0; guard < 60; guard++) {
        const res = await fetch("/api/image-audit/scan", { method: "POST" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "تعذّر الفحص");
        setLeft(data.remaining);
        if (data.remaining <= 0 || data.scanned === 0) break;
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر الفحص");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" disabled={busy || left <= 0} onClick={run} className="rounded-lg bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? `جارٍ الفحص... باقي ${left}` : left > 0 ? `فحص الصور (باقي ${left} من ${total})` : "كل الصور مفحوصة"}
      </button>
      {error && <span className="text-sm text-red-600">{error}</span>}
    </div>
  );
}

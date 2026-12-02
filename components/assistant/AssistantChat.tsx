"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

interface Message {
  role: "user" | "assistant";
  content: string;
  tools?: string[];
  ms?: number;
}

const SUGGESTIONS = [
  "كم مسائلة تنتظر قراري الآن؟",
  "من لم يفتح مسائلته من المعلمين؟",
  "كم متوسط اكتمال الاختبار البعدي، ومن لم يرفعه؟",
  "اعطني نظرة عامة على نسب إنجاز المعلمين",
  "هل في معلمين لم يوافقوا على تكليف الاختبارات؟",
  "وش تأخر المعلمين عن الحصص هالأسبوع؟",
  "أي الأقسام فيها ملفات أكثر لم تُراجع؟",
];

const TOOL_LABEL: Record<string, string> = {
  inquiry_overview: "ملخص المسائلات",
  list_inquiries: "قائمة المسائلات",
  section_completion: "اكتمال الأقسام",
  teachers_missing: "المعلمون الناقصون",
  teacher_profile: "ملف معلم",
  completion_overview: "نظرة عامة على الإنجاز",
  approvals_overview: "التكاليف والإقرارات",
  class_time_flags: "الالتزام بزمن الحصة",
  review_backlog: "الملفات غير المراجعة",
};

/** **bold** and `code` inside a line. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={i} className="rounded bg-slate-100 px-1 text-[0.9em] dark:bg-slate-800">{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function cells(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

/** A small Markdown reader: paragraphs, bullet and numbered lists, tables and bold. */
function renderMarkdown(text: string): ReactNode {
  const lines = text.split(/\r?\n/);
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trim().startsWith("|") && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) rows.push(cells(lines[i++]));
      out.push(
        <div key={out.length} className="my-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-right dark:bg-slate-800">
              <tr>{head.map((h, k) => <th key={k} className="px-3 py-1.5 font-semibold">{inline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, k) => (
                <tr key={k} className="border-t border-slate-100 dark:border-slate-800">{r.map((c, j) => <td key={j} className="px-3 py-1.5">{inline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
      const List = ordered ? "ol" : "ul";
      out.push(
        <List key={out.length} className={`my-1.5 flex flex-col gap-1 pr-5 ${ordered ? "list-decimal" : "list-disc"}`}>
          {items.map((it, k) => <li key={k}>{inline(it)}</li>)}
        </List>,
      );
      continue;
    }
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    out.push(
      heading ? (
        <p key={out.length} className="mt-2 font-bold">{inline(heading[1])}</p>
      ) : (
        <p key={out.length} className="my-1">{inline(line)}</p>
      ),
    );
    i++;
  }
  return <>{out}</>;
}

export function AssistantChat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  async function ask(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setError("");
    setInput("");
    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, { role: "user", content: question }]);
    setBusy(true);
    try {
      const res = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question, history }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "تعذّر الرد الآن");
      setMessages((prev) => [...prev, { role: "assistant", content: data.answer, tools: (data.tools ?? []).map((t: { name: string }) => t.name), ms: data.ms }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر الرد الآن");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="surface flex min-h-[55vh] flex-col gap-3 p-4">
        {messages.length === 0 && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">جرّب سؤالًا من هذي:</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}>
            <div className={`max-w-[92%] rounded-2xl px-4 py-2.5 text-sm leading-7 ${m.role === "user" ? "bg-[var(--brand-primary)] text-white" : "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"}`}>
              {m.role === "user" ? m.content : renderMarkdown(m.content)}
              {m.tools && m.tools.length > 0 && (
                <p className="mt-1.5 border-t border-slate-200 pt-1.5 text-[11px] text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  قرأ من: {[...new Set(m.tools)].map((t) => TOOL_LABEL[t] ?? t).join("، ")}
                  {m.ms ? ` · ${(m.ms / 1000).toFixed(1)} ث` : ""}
                </p>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-end">
            <div className="rounded-2xl bg-slate-100 px-4 py-2.5 text-sm text-slate-500 dark:bg-slate-800 dark:text-slate-400">يقرأ البيانات...</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="flex items-end gap-2"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(input);
            }
          }}
          rows={2}
          maxLength={600}
          placeholder="اكتب سؤالك هنا"
          className="min-h-12 flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50"
        />
        <button type="submit" disabled={busy || input.trim().length < 2} className="rounded-xl bg-[var(--brand-primary)] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
          إرسال
        </button>
        {messages.length > 0 && (
          <button type="button" onClick={() => setMessages([])} className="rounded-xl border border-slate-300 px-3 py-3 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
            مسح
          </button>
        )}
      </form>
      <p className="text-xs text-slate-400">المساعد قد يخطئ، فراجع الأرقام المهمة من صفحاتها. لا تُرسل له أسماء المعلمين إلى جهة خارجية: تُحوَّل إلى رموز قبل الإرسال.</p>
    </div>
  );
}

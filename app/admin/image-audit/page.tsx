import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PORTFOLIO_BUCKET, getSignedUrl } from "@/lib/supabase/storage";
import { canReview } from "@/lib/weekly-review";
import { getSection } from "@/lib/portfolio-sections";
import { loadAudit } from "@/lib/cv/audit-store";
import { hamming } from "@/lib/cv/image-features";
import { ImageAuditScan } from "@/components/cv/ImageAuditScan";
import quality from "@/lib/cv/models/image-quality.json";

// two pictures this close (out of 64 bits) are shown as a possible repeat
const DUPLICATE_DISTANCE = 6;

interface Meta {
  id: string;
  teacherId: string;
  teacher: string;
  section: string;
  fileName: string;
  filePath: string;
  uploadedAt: string;
}

function sectionLabel(category: string, sub: string | null): string {
  const s = getSection(category);
  const subLabel = s?.subsections?.find((x) => x.key === sub)?.labelAr;
  return `${s?.labelAr ?? category}${subLabel ? ` › ${subLabel}` : ""}`;
}

function Card({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="surface flex flex-col gap-1 p-4">
      <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">{value}</span>
      <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
    </div>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("ar-SA-u-ca-gregory", { timeZone: "Asia/Riyadh", year: "numeric", month: "short", day: "numeric" });

export default async function ImageAuditPage() {
  const session = await auth();
  if (!session || !canReview(session.user)) redirect("/admin");

  const audit = await loadAudit();
  const metas = new Map<string, Meta>();
  for (let from = 0; ; from += 1000) {
    const { data } = await supabaseAdmin
      .from("attachments")
      .select("id, teacher_id, category, subcategory, file_name, file_path, uploaded_at, teacher:users!attachments_teacher_id_fkey(name)")
      .is("deleted_at", null)
      .in("mime_type", ["image/jpeg", "image/png"])
      .order("id")
      .range(from, from + 999);
    type Row = { id: string; teacher_id: string; category: string; subcategory: string | null; file_name: string; file_path: string; uploaded_at: string; teacher: { name: string } | { name: string }[] | null };
    for (const r of (data ?? []) as unknown as Row[]) {
      metas.set(r.id, {
        id: r.id,
        teacherId: r.teacher_id,
        teacher: (Array.isArray(r.teacher) ? r.teacher[0]?.name : r.teacher?.name) ?? "",
        section: sectionLabel(r.category, r.subcategory),
        fileName: r.file_name,
        filePath: r.file_path,
        uploadedAt: r.uploaded_at,
      });
    }
    if ((data ?? []).length < 1000) break;
  }
  const total = metas.size;
  const audited = [...metas.keys()].filter((id) => audit.entries[id]);
  const failed = audit.failed.filter((id) => metas.has(id)).length;

  const blurry = audited.filter((id) => audit.entries[id].b >= quality.threshold).sort((a, b) => audit.entries[b].b - audit.entries[a].b);

  // groups of pictures whose hashes are close (the union of the close pairs)
  const informative = audited.filter((id) => audit.entries[id].inf === 1);
  const parent = new Map(informative.map((id) => [id, id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  for (let i = 0; i < informative.length; i++) {
    for (let j = i + 1; j < informative.length; j++) {
      if (hamming(audit.entries[informative[i]].hash, audit.entries[informative[j]].hash) <= DUPLICATE_DISTANCE) parent.set(find(informative[i]), find(informative[j]));
    }
  }
  const groupsMap = new Map<string, string[]>();
  for (const id of informative) groupsMap.set(find(id), [...(groupsMap.get(find(id)) ?? []), id]);
  const groups = [...groupsMap.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length).slice(0, 30);

  const shownIds = [...new Set([...blurry.slice(0, 40), ...groups.flat()])];
  const urls = new Map<string, string>();
  await Promise.all(
    shownIds.map(async (id) => {
      try {
        urls.set(id, await getSignedUrl(PORTFOLIO_BUCKET, metas.get(id)!.filePath, 3600));
      } catch {
        /* a missing file simply has no link */
      }
    }),
  );
  const link = (id: string) => {
    const m = metas.get(id)!;
    const href = urls.get(id);
    return href ? (
      <a href={href} target="_blank" rel="noreferrer" className="text-[var(--brand-primary)] hover:underline">
        {m.fileName}
      </a>
    ) : (
      m.fileName
    );
  };

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">فحص الصور المرفوعة</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">رؤية حاسوبية تجري داخل النظام: ترصد الصور غير الواضحة، والصور المتشابهة التي قد تكون مكررة. النتائج تنبيهات للمراجعة وليست حكمًا على أحد.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card label="صور مرفوعة" value={total} />
        <Card label="تم فحصها" value={audited.length} />
        <Card label="تبدو غير واضحة" value={blurry.length} />
        <Card label="مجموعات متشابهة" value={groups.length} />
      </div>

      <ImageAuditScan remaining={Math.max(total - audited.length - failed, 0)} total={total} />

      <section className="flex flex-col gap-3">
        <h3 className="font-bold text-slate-900 dark:text-slate-50">صور تبدو غير واضحة ({blurry.length})</h3>
        {blurry.length === 0 ? (
          <p className="text-sm text-slate-400">لا توجد حتى الآن{audited.length < total ? " (لم تُفحص كل الصور بعد)" : ""}.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-right dark:bg-slate-900">
                <tr>
                  <th className="px-3 py-2 font-semibold">الصورة</th>
                  <th className="px-3 py-2 font-semibold">المعلم</th>
                  <th className="px-3 py-2 font-semibold">القسم</th>
                  <th className="px-3 py-2 font-semibold">رُفعت</th>
                  <th className="px-3 py-2 font-semibold">احتمال عدم الوضوح</th>
                </tr>
              </thead>
              <tbody>
                {blurry.slice(0, 40).map((id) => {
                  const m = metas.get(id)!;
                  return (
                    <tr key={id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="px-3 py-2">{link(id)}</td>
                      <td className="px-3 py-2">{m.teacher}</td>
                      <td className="px-3 py-2">{m.section}</td>
                      <td className="px-3 py-2">{day(m.uploadedAt)}</td>
                      <td className="px-3 py-2 tabular-nums">{Math.round(audit.entries[id].b * 100)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-bold text-slate-900 dark:text-slate-50">صور متشابهة قد تكون مكررة ({groups.length})</h3>
        {groups.length === 0 ? (
          <p className="text-sm text-slate-400">لا توجد حتى الآن{audited.length < total ? " (لم تُفحص كل الصور بعد)" : ""}.</p>
        ) : (
          groups.map((g, k) => {
            const teachers = new Set(g.map((id) => metas.get(id)!.teacherId));
            return (
              <div key={k} className="surface flex flex-col gap-2 p-4">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {g.length} صور متشابهة · {teachers.size === 1 ? "عند المعلم نفسه" : `عند ${teachers.size} معلمين مختلفين`}
                </p>
                <ul className="flex flex-col gap-1 text-sm text-slate-600 dark:text-slate-300">
                  {g.map((id) => {
                    const m = metas.get(id)!;
                    return (
                      <li key={id}>
                        {link(id)} — {m.teacher} · {m.section} · {day(m.uploadedAt)}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}

import Link from "next/link";
import { COMPLETION_EXCLUDED_KEYS, PORTFOLIO_SECTIONS } from "@/lib/portfolio-sections";
import { TROPHY_BADGE } from "@/lib/motivational-messages";
import { IconChip } from "@/components/ui/Icons";

function NewBadge() {
  return (
    <span className="flex items-center gap-1 rounded-full bg-red-100 dark:bg-red-900/40 px-1.5 py-0.5 text-[10px] font-bold text-red-600 dark:text-red-300">
      <span className="animate-pulse-dot inline-block h-1.5 w-1.5 rounded-full bg-red-500" />
      جديد
    </span>
  );
}

export function ProgressGrid({
  slotCounts,
  linkPrefix,
  hasSchedule,
  unviewedSectionKeys,
  hasUnviewedSchedule,
  scheduleHref = "/teacher/schedule",
  scheduleUploadedLabel = "معروض",
  professionalLicenseExempt = false,
  pendingApprovals,
}: {
  /** Maps "category:subcategory" (subcategory empty string when the section has none) to file count. */
  slotCounts: Record<string, number>;
  linkPrefix: string;
  /** Whether the admin has uploaded a schedule for this teacher. */
  hasSchedule: boolean;
  /** Section keys with at least one file the viewer hasn't opened yet. */
  unviewedSectionKeys?: Set<string>;
  hasUnviewedSchedule?: boolean;
  /** Where the "الجدول المدرسي" card links to. Defaults to the teacher's own schedule page. */
  scheduleHref?: string;
  /** Badge text shown on the schedule card when a schedule exists. Defaults to the teacher-facing wording. */
  scheduleUploadedLabel?: string;
  /** When true, "الرخصة المهنية" shows as "معفى" instead of a file count -- the slotCounts value
   *  for it is a synthetic 1, not a real upload, so it must never be shown as if one exists. */
  professionalLicenseExempt?: boolean;
  /** Requests waiting for the teacher's approval, by kind (تكليف الاختبارات, إقرار إنهاء المنهج). */
  pendingApprovals?: Record<string, number>;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {PORTFOLIO_SECTIONS.filter((s) => !s.staffOnly).map((section, index) => {
        const isSchedule = section.key === "schedule";
        const total = isSchedule
          ? 0
          : section.hasSubsections
          ? section.subsections!.reduce((sum, sub) => sum + (slotCounts[`${section.key}:${sub.key}`] ?? 0), 0)
          : slotCounts[`${section.key}:`] ?? 0;
        const requiredCount = section.hasSubsections ? undefined : section.requiredCount ?? 1;
        const isDone = isSchedule ? hasSchedule : !COMPLETION_EXCLUDED_KEYS.includes(section.key) && total >= (requiredCount ?? 1);
        const isNew = isSchedule ? !!hasUnviewedSchedule : !!unviewedSectionKeys?.has(section.key);
        const sectionShowPercent = section.hasSubsections
          ? section.subsections!.some((s) => s.showPercent)
          : !!section.showPercent;
        const allSubsectionsDone = section.hasSubsections
          ? section.subsections!.every(
              (sub) => (slotCounts[`${section.key}:${sub.key}`] ?? 0) >= (sub.requiredCount ?? 1)
            )
          : false;
        const sectionPercent = isSchedule
          ? undefined
          : section.hasSubsections
          ? Math.round(
              (section.subsections!.reduce(
                (sum, sub) =>
                  sum + Math.min((slotCounts[`${section.key}:${sub.key}`] ?? 0) / (sub.requiredCount ?? 1), 1),
                0
              ) /
                section.subsections!.length) *
                100
            )
          : Math.round((Math.min(total / (requiredCount ?? 1), 1)) * 100);

        // the sections kept out of the completion never show a percentage or a trophy, only how many files there are
        const excluded = COMPLETION_EXCLUDED_KEYS.includes(section.key);
        let badgeText: string | null;
        if (excluded) {
          badgeText = total > 0 ? `${total} ملف` : null;
        } else if (isSchedule) {
          badgeText = hasSchedule ? scheduleUploadedLabel : "لم يُرفع";
        } else if (!sectionShowPercent) {
          badgeText = (section.hasSubsections ? allSubsectionsDone : isDone) ? TROPHY_BADGE : `${total} ملف`;
        } else if (requiredCount && requiredCount > 1) {
          badgeText = `${total}/${requiredCount} ملف (${sectionPercent}%)`;
        } else {
          badgeText = `${total} ملف (${sectionPercent}%)`;
        }

        return (
          <Link
            key={section.key}
            href={isSchedule ? scheduleHref : `${linkPrefix}/${section.key}`}
            style={{ borderInlineStartColor: section.accentColor, borderInlineStartWidth: 4, animationDelay: `${index * 40}ms` }}
            className="surface surface-link animate-fade-in-up group flex flex-col gap-2 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-3 font-semibold text-slate-900 dark:text-slate-50">
                <IconChip name={isSchedule ? "calendar" : "folder"} color={section.accentColor} />
                {section.labelAr}
                {isNew && <NewBadge />}
              </h3>
              {badgeText && (
                <span
                  className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap font-medium ${
                    isDone ? "" : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                  style={isDone ? { backgroundColor: `${section.accentColor}1a`, color: section.accentColor } : undefined}
                >
                  {badgeText}
                </span>
              )}
            </div>
            {!excluded && !isSchedule && sectionShowPercent && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${sectionPercent ?? 0}%`, backgroundColor: section.accentColor }} />
              </div>
            )}
            {section.note && <p className="text-xs text-amber-600 dark:text-amber-400">{section.note}</p>}
            {section.hasSubsections && (
              <ul className="text-xs text-slate-500 dark:text-slate-400 flex flex-col gap-0.5">
                {section.subsections!.map((sub) => {
                  const isExemptLicense =
                    professionalLicenseExempt && section.key === "achievement_file" && sub.key === "professional_license";
                  const subCount = slotCounts[`${section.key}:${sub.key}`] ?? 0;
                  const subRequired = sub.requiredCount ?? 1;
                  const subPercent = Math.round(Math.min(subCount / subRequired, 1) * 100);
                  const subDone = subCount >= subRequired;
                  const pendingCount = sub.approval ? pendingApprovals?.[sub.approval] ?? 0 : 0;
                  const subText = sub.approval
                    ? pendingCount > 0
                      ? `بانتظار موافقتك (${pendingCount})`
                      : subCount > 0
                        ? `${subCount} ملف`
                        : null
                    : COMPLETION_EXCLUDED_KEYS.includes(section.key)
                    ? subCount > 0
                      ? `${subCount} ملف`
                      : null
                    : isExemptLicense
                    ? "معفى"
                    : sub.showPercent
                    ? `${subCount}${subRequired > 1 ? `/${subRequired}` : ""} (${subPercent}%)`
                    : subDone
                    ? TROPHY_BADGE
                    : `${subCount} ملف`;
                  return (
                    <li key={sub.key} className="flex items-center justify-between gap-2">
                      <span>
                        {sub.labelAr}
                        {sub.note && <span className="text-amber-600 dark:text-amber-400"> ({sub.note})</span>}
                      </span>
                      {subText && (
                        <span className={`shrink-0 ${isExemptLicense ? "text-slate-400 dark:text-slate-500" : ""}`}>
                          {subText}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Link>
        );
      })}
    </div>
  );
}

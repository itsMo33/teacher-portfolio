import Link from "next/link";
import { IconChip } from "@/components/ui/Icons";
import { countNewApprovals } from "@/lib/approvals";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { supabaseAdmin } from "@/lib/supabase/server";
import { getSchoolManagementCategory, getSchoolFiles } from "@/lib/school-files";
import { FileUploadDropzone } from "@/components/portfolio/FileUploadDropzone";
import { SchoolFileList } from "@/components/admin/SchoolFileList";
import { DownloadAllFilesButton } from "@/components/admin/DownloadAllFilesButton";
import { canReview } from "@/lib/weekly-review";
import { INQUIRY_OFFICER_CATEGORY } from "@/lib/inquiries";
import { getAdminAlerts } from "@/lib/admin-alerts";
import { getReferralActor } from "@/lib/student-referrals";
import { getRecentClassTimeFlags } from "@/lib/class-time-flags";

interface DashboardCard {
  href: string;
  label: string;
  description: string;
  accentColor: string;
}

// Only the most-used tools live on the dashboard as cards -- everything else (including these
// five) stays reachable from the sidebar nav (see fullNavItems in app/admin/layout.tsx).
const CARD_ICONS: Record<string, string> = {
  "/admin/teachers": "users",
  "/admin/school-schedule": "calendar",
  "/admin/substitute-schedule": "swap",
  "/admin/statistics": "chart",
  "/admin/teacher-performance": "star",
  "/admin/inquiries": "file",
  "/admin/late-minutes": "clock",
  "/admin/weekly-review": "inbox",
};

const DASHBOARD_CARDS: DashboardCard[] = [
  { href: "/admin/teachers", label: "قائمة المعلمين", description: "استعراض جميع المعلمين ونسب إنجازهم", accentColor: "#2563eb" },
  { href: "/admin/school-schedule", label: "الجدول المدرسي للشعب", description: "جداول الشعب بالمادة والمعلم والغياب والانتظار", accentColor: "#2563eb" },
  { href: "/admin/substitute-schedule", label: "جدول الانتظار", description: "إسناد المعلمين المنتظرين لتغطية الحصص", accentColor: "#0d9488" },
  { href: "/admin/statistics", label: "الإحصائيات", description: "نسب رفع الملفات لكل قسم بين المعلمين", accentColor: "#d97706" },
  { href: "/admin/teacher-performance", label: "متابعة أداء المعلمين", description: "الطابور الصباحي، الإشراف، المناوبة، وغيرها", accentColor: "#9333ea" },
  { href: "/admin/inquiries", label: "المسائلات", description: "مسائلات التأخير والأخرى والملفات في مكان واحد", accentColor: "#dc2626" },
  { href: "/admin/late-minutes", label: "دقائق تأخر المعلمين", description: "مجموع دقائق تأخر كل معلم في فترة تختارها", accentColor: "#dc2626" },
  { href: "/admin/weekly-review", label: "متابعة ملفات المعلمين", description: "الملفات الجديدة من المعلمين ومن لم يرفع بعد", accentColor: "#059669" },
];

// Accounts that only handle student referrals -- their dashboard has no file-upload sections.
const REFERRALS_ONLY_NATIONAL_IDS = new Set(["1003956578"]); // أحمد الشمراني

async function RestrictedDashboard({
  categoryKey,
  userId,
  referralsOnly,
  canTrackClassTime,
}: {
  categoryKey: string;
  userId: string;
  referralsOnly: boolean;
  canTrackClassTime: boolean;
}) {
  // The account that sends out the مسائلات PDFs has just those two sections -- no file-upload sections.
  if (categoryKey === INQUIRY_OFFICER_CATEGORY) {
    return (
      <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2">
        {[
          { href: "/admin/inquiries?kind=delay", label: "مسائلات تأخير (حضوري)", description: "ارفع ملف PDF وأرسل كل معلم مسائلته", accentColor: "#dc2626" },
          { href: "/admin/inquiries?kind=absence", label: "مسائلات الغياب", description: "ارفع ملف PDF واختر المعلمين اللي ترسل لهم", accentColor: "#ea580c" },
          { href: "/admin/inquiries?kind=other", label: "المسائلات الأخرى", description: "ارفع ملف PDF وأرسله للمعلمين لتقييم رائد", accentColor: "#7c3aed" },
        ].map((card) => (
          <Link
            key={card.href}
            href={card.href}
            style={{ borderInlineStartColor: card.accentColor, borderInlineStartWidth: 4 }}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
          >
            <h3 className="font-semibold text-slate-900 dark:text-slate-50">{card.label}</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{card.description}</p>
          </Link>
        ))}
      </div>
    );
  }

  const category = await getSchoolManagementCategory(categoryKey);
  if (!category) {
    return <p className="text-sm text-red-600 dark:text-red-400">القسم المخصص لهذا الحساب غير موجود.</p>;
  }

  const subsections = category.subsections ?? [{ key: "", labelAr: "" }];

  // The وكيل شؤون الطلاب and الموجه الطلابي accounts also receive student referrals -- surface what's
  // waiting on them right at the top of their only dashboard.
  const waitingStatus =
    categoryKey === "student_affairs_agent" ? "with_agent" : categoryKey === "student_guidance" ? "with_counselor" : null;
  const waitingCount = waitingStatus
    ? ((
        await supabaseAdmin
          .from("student_referrals")
          .select("id", { count: "exact", head: true })
          .eq("status", waitingStatus)
          .eq(waitingStatus === "with_agent" ? "assigned_agent_id" : "assigned_counselor_id", userId)
      ).count ?? 0)
    : 0;

  return (
    <div className="max-w-2xl">
      {categoryKey === "teacher_affairs_agent" && (
        <div className="mb-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="mb-2 text-sm text-slate-600 dark:text-slate-300">
            تحميل كل ما رفعه المعلمون (الجدول المدرسي، ملف الإنجاز، وغيرها) في ملف واحد، مجلد لكل معلم.
          </p>
          <DownloadAllFilesButton />
        </div>
      )}
      {canTrackClassTime && (
        <Link
          href="/admin/school-schedule"
          style={{ borderInlineStartColor: "#2563eb", borderInlineStartWidth: 4 }}
          className="mb-6 flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-50">
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-blue-600" />
            الجدول المدرسي
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">جداول الشعب بالمادة والمعلم والغياب والانتظار</span>
        </Link>
      )}
      {canTrackClassTime && (
        <Link
          href="/admin/class-time"
          style={{ borderInlineStartColor: "#0d9488", borderInlineStartWidth: 4 }}
          className="mb-6 flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
        >
          <span className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-50">
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-teal-600" />
            الالتزام بزمن الحصة
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400">تسجيل تأخر المعلمين وغيابهم عن الحصص</span>
        </Link>
      )}
      {waitingStatus && (
        <Link
          href="/admin/student-referrals"
          style={{ borderInlineStartColor: "#b45309", borderInlineStartWidth: 4 }}
          className="mb-6 flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
        >
          <span className="font-semibold text-slate-900 dark:text-slate-50">تحويلات الطلاب</span>
          <span
            className={`rounded-full px-2 py-0.5 text-xs whitespace-nowrap font-medium ${
              waitingCount > 0
                ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {waitingCount > 0 ? `${waitingCount} بانتظارك` : "لا يوجد جديد"}
          </span>
        </Link>
      )}
      {!referralsOnly && (
        <>
      <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-slate-50 mb-4">
        <span className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: category.accentColor }} />
        {category.labelAr}
      </h2>
      <div className="flex flex-col gap-6">
        {await Promise.all(
          subsections.map(async (sub) => {
            const files = await getSchoolFiles(category.key, sub.key || null);
            return (
              <div key={sub.key} className="flex flex-col gap-2">
                {sub.labelAr && (
                  <h3 className="text-sm font-medium text-slate-600 dark:text-slate-300">{sub.labelAr}</h3>
                )}
                <FileUploadDropzone
                  uploadUrl="/api/school-files/upload"
                  extraFields={{ category: category.key, subcategory: sub.key }}
                />
                <SchoolFileList files={files} />
              </div>
            );
          })
        )}
        {category.subsections &&
          (await (async () => {
            // A general bucket for files that don't fit any one subsection above (subcategory
            // null) -- also where files uploaded before this category had subsections still live.
            const generalFiles = await getSchoolFiles(category.key, null);
            return (
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-medium text-slate-600 dark:text-slate-300">ملفات عامة</h3>
                <FileUploadDropzone
                  uploadUrl="/api/school-files/upload"
                  extraFields={{ category: category.key, subcategory: "" }}
                />
                <SchoolFileList files={generalFiles} />
              </div>
            );
          })())}
      </div>
        </>
      )}
    </div>
  );
}

export default async function AdminDashboard() {
  const session = await auth();
  const restrictedCategory = session?.user?.restrictedCategory;

  if (restrictedCategory) {
    return <RestrictedDashboard
        categoryKey={restrictedCategory}
        userId={session!.user.id}
        referralsOnly={REFERRALS_ONLY_NATIONAL_IDS.has(session!.user.nationalId)}
        canTrackClassTime={session!.user.canTrackClassTime}
      />;
  }

  // A teacher granted جدول مدرسي access (e.g. مؤيد) has no admin dashboard to show -- /admin is
  // only where the builder's "رجوع" and the header land, so send them to their own teacher
  // dashboard (which links into the builder). Sending them back to the builder instead made
  // "رجوع" a loop they couldn't leave.
  if (session?.user?.role === "teacher" && (session?.user?.canBuildSchedule || session?.user?.canTrackClassTime)) {
    redirect("/teacher");
  }

  const { count: teacherCount } = await supabaseAdmin
    .from("users")
    .select("id", { count: "exact", head: true })
    .eq("role", "teacher")
    .is("deleted_at", null);

  // رائد (and the manager) are told, for today, whenever someone records a teacher late or absent in a class period.
  const classTimeFlags = session && canReview(session.user) ? await getRecentClassTimeFlags(undefined, 1) : [];
  // What is waiting on the administration right now (the same counts the bell in the header shows).
  const reviewer = !!session && canReview(session.user);
  const alerts = await getAdminAlerts({ inquiries: reviewer, referrals: !!session && getReferralActor(session.user) === "viewer" });
  const newApprovals = reviewer && session ? await countNewApprovals(session.user.id) : 0;
  const attention = [
    { label: "تنتظر قرارك (ردّ عليها المعلم)", count: alerts.inquiriesAdmin, href: "/admin/inquiries?filter=admin", tone: "amber" },
    { label: "متأخرة عن القرار (تقصير إدارة)", count: alerts.inquiriesAdminLate, href: "/admin/inquiries?filter=admin_late", tone: "red" },
    { label: "جاهزة للبت -- انقضت مهلة المعلم بدون رد", count: alerts.inquiriesReady, href: "/admin/inquiries?filter=teacher_late", tone: "red" },
    { label: "عند المعلمين (في مهلتهم)", count: alerts.inquiriesWithTeachers, href: "/admin/inquiries?filter=with_teacher", tone: "blue" },
    { label: "موافقات معلمين جديدة", count: newApprovals, href: "/admin/approvals", tone: "amber" },
    { label: "تحويلات طلاب لم تُفتح", count: alerts.referralsUnopened, href: "/admin/student-referrals", tone: "blue" },
    { label: "تنبيهات زمن الحصة اليوم", count: classTimeFlags.length, href: "/admin/teacher-performance?category=class_time_commitment", tone: "red" },
  ].filter((a) => a.count > 0);

  return (
    <div>
      <h2 className="mb-5 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">لوحة تحكم الإدارة</h2>
      <section className="mb-6">
        <h3 className="mb-3 text-sm font-bold text-slate-500 dark:text-slate-400">يحتاج انتباهك الآن</h3>
        {attention.length === 0 ? (
          <p className="rounded-xl border border-green-300 dark:border-green-900 bg-green-50 dark:bg-green-900/20 p-4 text-sm font-medium text-green-800 dark:text-green-200">كل شي تمام -- ما فيه شي ينتظرك ✓</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {attention.map((a) => (
              <Link
                key={a.label}
                href={a.href}
                className="surface surface-link flex flex-col gap-1.5 p-4"
              >
                <span className={`text-3xl font-bold tabular-nums ${a.tone === "red" ? "text-red-600 dark:text-red-400" : a.tone === "amber" ? "text-amber-600 dark:text-amber-400" : "text-blue-600 dark:text-blue-400"}`}>{a.count}</span>
                <span className="flex items-start gap-1.5 text-xs font-medium leading-5 text-slate-600 dark:text-slate-300">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${a.tone === "red" ? "bg-red-500" : a.tone === "amber" ? "bg-amber-500" : "bg-blue-500"}`} />
                  {a.label}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
      {classTimeFlags.length > 0 && (
        <div className="mb-5 flex flex-col gap-2 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-900/20 p-4">
          <p className="font-semibold text-red-800 dark:text-red-200">
            تنبيهات الالتزام بزمن الحصة اليوم -- {classTimeFlags.length}
          </p>
          <ul className="flex max-h-72 flex-col gap-1.5 overflow-y-auto text-sm text-red-900 dark:text-red-100">
            {classTimeFlags.map((f) => (
              <li key={`${f.teacherId}-${f.date}-${f.period}`}>
                <strong>{f.teacherName}</strong> --{" "}
                {f.status === "absent" ? "لم يحضر" : `متأخر${f.minutes ? ` ${f.minutes} دقيقة` : ""}`} في الحصة {f.period} يوم{" "}
                {new Date(`${f.date}T00:00:00`).toLocaleDateString("ar-SA", { weekday: "long", day: "numeric", month: "long" })}
                {f.recordedByName ? ` -- رصده ${f.recordedByName}` : ""}
              </li>
            ))}
          </ul>
          <Link href="/admin/teacher-performance?category=class_time_commitment" className="text-xs text-red-700 dark:text-red-300 hover:underline">
            فتح الالتزام بزمن الحصة
          </Link>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {DASHBOARD_CARDS.filter((card) => {
          if (card.href === "/admin/weekly-review" || card.href === "/admin/late-minutes" || card.href === "/admin/inquiries") return !!session && canReview(session.user);
          return true;
        }).map((card, index) => (
          <Link
            key={card.href}
            href={card.href}
            style={{ borderInlineStartColor: card.accentColor, borderInlineStartWidth: 4, animationDelay: `${index * 40}ms` }}
            className="surface surface-link animate-fade-in-up group flex flex-col gap-2 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-3 font-semibold text-slate-900 dark:text-slate-50">
                <IconChip name={CARD_ICONS[card.href] ?? "folder"} color={card.accentColor} />
                {card.label}
              </h3>
              {card.href === "/admin/teachers" && (
                <span
                  className="text-xs px-2 py-0.5 rounded-full whitespace-nowrap font-medium"
                  style={{ backgroundColor: `${card.accentColor}1a`, color: card.accentColor }}
                >
                  {teacherCount ?? 0} معلم
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">{card.description}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}

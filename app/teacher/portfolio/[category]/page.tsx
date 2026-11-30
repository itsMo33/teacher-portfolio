import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { getSection } from "@/lib/portfolio-sections";
import { getSectionAttachments, getProfessionalLicenseExempt, getImpactMeasurements } from "@/lib/portfolio-data";
import { FileUploadDropzone } from "@/components/portfolio/FileUploadDropzone";
import { AttachmentList } from "@/components/portfolio/AttachmentList";
import { MarkViewedOnMount } from "@/components/portfolio/MarkViewedOnMount";
import { ImpactMeasurementSection } from "@/components/portfolio/ImpactMeasurementSection";
import { countInquiries, listInquiries, toTeacherView } from "@/lib/inquiries";
import { InquirySummary } from "@/components/inquiries/InquirySummary";
import { TeacherInquiries } from "@/components/inquiries/TeacherInquiries";
import { getExemptDates } from "@/lib/inquiry-exempt";
import { listApprovals } from "@/lib/approvals";
import { TeacherApprovals } from "@/components/approvals/TeacherApprovals";

export default async function TeacherPortfolioSectionPage({
  params,
}: {
  params: Promise<{ category: string }>;
}) {
  const { category } = await params;
  const section = getSection(category);
  if (!section) notFound();
  if (section.key === "schedule") redirect("/teacher/schedule");

  const session = await auth();
  if (section.staffOnly && session!.user.role !== "staff") notFound();
  const teacherId = session!.user.id;
  const readOnly = !!session!.user.demoViewOnly;

  // مسائلات: the inquiries sent to this teacher (a teacher sees a result only once رائد has decided it)
  const inquiries = section.key === "accountability" ? (await listInquiries({ teacherId })).map(toTeacherView) : [];

  const exemptDates = section.key === "accountability" ? (await getExemptDates([{ id: teacherId, name: session!.user.name ?? "" }])).get(teacherId) ?? [] : [];

  // the requests the administration sent (تكليف الاختبارات, إقرار إنهاء المنهج)
  const approvals = section.key === "tasks_assignments" ? await listApprovals({ teacherId }) : [];

  const subsections = section.hasSubsections ? section.subsections! : [{ key: "", labelAr: "" }];

  const professionalLicenseExempt = section.key === "achievement_file" ? await getProfessionalLicenseExempt(teacherId) : false;
  const impactMeasurements =
    section.key === "learning_outcomes" ? await getImpactMeasurements(teacherId) : [];

  const subsectionData = await Promise.all(
    subsections.map(async (sub) => ({
      sub,
      attachments: await getSectionAttachments(teacherId, section.key, sub.key || null),
    }))
  );

  // Read-receipt tracking applies to any section the admin/agent uploads on the
  // teacher's behalf, so they can see when the teacher has actually opened it.
  const unviewedIds = !section.teacherWritable
    ? subsectionData.flatMap((s) => s.attachments.filter((a) => !a.viewed_at).map((a) => a.id))
    : [];

  return (
    <div className="flex flex-col gap-8 max-w-2xl">
      {unviewedIds.length > 0 && <MarkViewedOnMount attachmentIds={unviewedIds} />}

      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-slate-50">
          <span
            className="inline-block h-3 w-3 shrink-0 rounded-full"
            style={{ backgroundColor: section.accentColor }}
          />
          {section.labelAr}
        </h2>
        {section.note && (
          <p className="text-sm text-amber-600 dark:text-amber-400 mt-1">{section.note}</p>
        )}
      </div>

      {section.key === "accountability" && (
        <div className="flex flex-col gap-3">
          <InquirySummary counts={countInquiries(inquiries)} />
          <TeacherInquiries inquiries={inquiries} exemptDates={exemptDates} />
        </div>
      )}

      {!section.teacherWritable && (
        <p className="text-sm text-slate-400">
          يُدار هذا القسم من قبل الإدارة، ويمكنك هنا الاطلاع على الملفات وتنزيلها فقط.
        </p>
      )}

      {subsectionData.map(({ sub, attachments }) => {
        const isExemptLicense = professionalLicenseExempt && sub.key === "professional_license";
        const isImpactMeasurement = sub.key === "impact_measurement";
        return (
          <div key={sub.key} className="flex flex-col gap-3">
            {sub.labelAr && (
              <div>
                <h3 className="font-semibold text-slate-700 dark:text-slate-200">{sub.labelAr}</h3>
                {sub.note && <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">{sub.note}</p>}
              </div>
            )}
            {isExemptLicense && (
              <p className="text-sm text-slate-500 dark:text-slate-400">معفى من هذا المتطلب</p>
            )}
            {sub.approval ? (
              <>
                <TeacherApprovals items={approvals.filter((a) => a.kind === sub.approval)} readOnly={readOnly} />
                {sub.approval === "curriculum_ack" && attachments.length > 0 && <AttachmentList attachments={attachments} canDelete={false} />}
              </>
            ) : isImpactMeasurement ? (
              <ImpactMeasurementSection entries={impactMeasurements} readOnly={readOnly} />
            ) : (
              <>
                {section.teacherWritable && !isExemptLicense && !readOnly && (
                  <FileUploadDropzone
                    uploadUrl="/api/portfolio/upload"
                    extraFields={{ category: section.key, subcategory: sub.key }}
                  />
                )}
                <AttachmentList attachments={attachments} canDelete={section.teacherWritable && !readOnly} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

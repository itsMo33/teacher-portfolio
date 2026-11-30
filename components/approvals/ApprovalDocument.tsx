import { SCHOOL_NAME } from "@/lib/school";
import { APPROVAL_LABEL, APPROVAL_STATEMENT, formatRiyadhDate, formatRiyadhDateTime, type ApprovalView } from "@/lib/approvals-shared";

/** One printable form: what was asked, the teacher's electronic approval and the signature lines. A form that is not
 *  approved yet says so and has no approval box. */
export function ApprovalDocument({ item, breakAfter = false }: { item: ApprovalView; breakAfter?: boolean }) {
  const approved = item.status === "approved" && item.approvedAt;
  return (
    <article className={`approval-doc mx-auto w-full max-w-[780px] rounded-lg border border-slate-300 bg-white p-8 text-slate-900 print:max-w-none print:rounded-none print:border-0 print:p-0 ${breakAfter ? "print:break-after-page" : ""}`}>
      <header className="mb-6 border-b-2 border-slate-800 pb-3 text-center">
        <p className="text-sm text-slate-600">المملكة العربية السعودية · وزارة التعليم</p>
        <h1 className="mt-1 text-xl font-bold">{SCHOOL_NAME}</h1>
        <h2 className="mt-3 text-lg font-bold">{APPROVAL_LABEL[item.kind]}</h2>
      </header>

      <table className="mb-5 w-full border-collapse text-sm">
        <tbody>
          <tr>
            <th className="w-36 border border-slate-400 bg-slate-100 px-3 py-2 text-right font-semibold">المعلم</th>
            <td className="border border-slate-400 px-3 py-2">{item.teacherName}</td>
          </tr>
          <tr>
            <th className="border border-slate-400 bg-slate-100 px-3 py-2 text-right font-semibold">الموضوع</th>
            <td className="border border-slate-400 px-3 py-2">{item.title}</td>
          </tr>
          {item.subject && (
            <tr>
              <th className="border border-slate-400 bg-slate-100 px-3 py-2 text-right font-semibold">المادة / الصف</th>
              <td className="border border-slate-400 px-3 py-2">{item.subject}</td>
            </tr>
          )}
          {item.dueDate && (
            <tr>
              <th className="border border-slate-400 bg-slate-100 px-3 py-2 text-right font-semibold">موعد التسليم</th>
              <td className="border border-slate-400 px-3 py-2">{formatRiyadhDate(`${item.dueDate}T12:00:00+03:00`)}</td>
            </tr>
          )}
          <tr>
            <th className="border border-slate-400 bg-slate-100 px-3 py-2 text-right font-semibold">تاريخ الإرسال</th>
            <td className="border border-slate-400 px-3 py-2">{formatRiyadhDate(item.createdAt)}</td>
          </tr>
        </tbody>
      </table>

      {item.details && (
        <section className="mb-6">
          <h3 className="mb-1 font-semibold">التفاصيل</h3>
          <p className="whitespace-pre-line rounded border border-slate-300 p-3 text-sm leading-7">{item.details}</p>
        </section>
      )}

      <section className="mb-8 rounded border-2 border-slate-700 p-4">
        <h3 className="mb-2 font-bold">موافقة المعلم</h3>
        <p className="text-sm leading-7">{APPROVAL_STATEMENT[item.kind]}</p>
        {approved ? (
          <p className="mt-3 text-sm font-semibold">
            ✓ وافق {item.teacherName} إلكترونيًا بتاريخ {formatRiyadhDateTime(item.approvedAt!)}
          </p>
        ) : (
          <p className="mt-3 text-sm font-semibold text-red-700">لم يوافق المعلم بعد</p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-8 pt-4 text-sm">
        <div>
          <p className="mb-8 font-semibold">توقيع المعلم</p>
          <div className="border-b border-slate-500" />
        </div>
        <div>
          <p className="mb-8 font-semibold">اعتماد مدير المدرسة</p>
          <div className="border-b border-slate-500" />
        </div>
      </div>
    </article>
  );
}

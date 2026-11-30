import "server-only";
import { PDFDocument, rgb } from "pdf-lib";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PORTFOLIO_BUCKET } from "@/lib/supabase/storage";
import { drawLine, wrap } from "@/lib/inquiry-form";
import { APPROVAL_LABEL, APPROVAL_STATEMENT, type ApprovalView } from "@/lib/approvals-shared";

const A4 = { width: 595.28, height: 841.89 };
const RIGHT = 540;
const LEFT = 55;

async function loadOriginal(path: string): Promise<PDFDocument | null> {
  const { data, error } = await supabaseAdmin.storage.from(PORTFOLIO_BUCKET).download(path);
  if (error || !data) return null;
  try {
    return await PDFDocument.load(new Uint8Array(await data.arrayBuffer()), { ignoreEncryption: true });
  } catch {
    return null;
  }
}

function riyadhDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")}`;
}

/** The administration's PDF, and -- once the teacher has approved -- one more page after it with his electronic approval,
 *  so the printed copy carries it. A request without a PDF has nothing to show. */
export async function buildApprovalPdf(item: ApprovalView, filePath: string | null): Promise<Uint8Array | null> {
  if (!filePath) return null;
  const doc = await loadOriginal(filePath);
  if (!doc) return null;

  if (item.status === "approved" && item.approvedAt) {
    const page = doc.addPage([A4.width, A4.height]);
    const frame = rgb(0.2, 0.2, 0.25);
    page.drawRectangle({ x: 40, y: A4.height - 470, width: A4.width - 80, height: 400, borderColor: frame, borderWidth: 1.2 });

    await drawLine(doc, page, "المملكة العربية السعودية · وزارة التعليم", { center: A4.width / 2, baseline: 100, size: 11 });
    await drawLine(doc, page, "ثانوية مكة المكرمة", { center: A4.width / 2, baseline: 128, size: 18 });
    await drawLine(doc, page, `موافقة المعلم على ${APPROVAL_LABEL[item.kind]}`, { center: A4.width / 2, baseline: 160, size: 15 });
    page.drawLine({ start: { x: LEFT, y: A4.height - 175 }, end: { x: A4.width - LEFT, y: A4.height - 175 }, thickness: 1, color: frame });

    let y = 215;
    await drawLine(doc, page, `المعلم: ${item.teacherName}`, { right: RIGHT, baseline: y, size: 13 });
    y += 28;
    await drawLine(doc, page, `الموضوع: ${item.title}`, { right: RIGHT, baseline: y, size: 13 });
    y += 28;
    if (item.fileName) {
      await drawLine(doc, page, `الملف: ${item.fileName}`, { right: RIGHT, baseline: y, size: 11 });
      y += 28;
    }
    y += 6;
    for (const line of wrap(APPROVAL_STATEMENT[item.kind], 12.5, RIGHT - LEFT)) {
      await drawLine(doc, page, line, { right: RIGHT, baseline: y, size: 12.5 });
      y += 24;
    }
    y += 10;
    await drawLine(doc, page, `✓ وافق ${item.teacherName} إلكترونيًا بتاريخ ${riyadhDateTime(item.approvedAt)} (توقيت الرياض)`, { right: RIGHT, baseline: y, size: 13 });

    // signature lines
    const sy = 395;
    await drawLine(doc, page, "توقيع المعلم", { right: RIGHT, baseline: sy, size: 12 });
    page.drawLine({ start: { x: 330, y: A4.height - sy - 34 }, end: { x: RIGHT, y: A4.height - sy - 34 }, thickness: 0.8, color: frame });
    await drawLine(doc, page, "اعتماد مدير المدرسة", { right: 290, baseline: sy, size: 12 });
    page.drawLine({ start: { x: LEFT, y: A4.height - sy - 34 }, end: { x: 290, y: A4.height - sy - 34 }, thickness: 0.8, color: frame });
  }
  return doc.save();
}

/** Several requests' PDFs (each with its approval page) in one file, one after the other, for printing together. */
export async function buildApprovalsBundle(entries: { item: ApprovalView; filePath: string | null }[]): Promise<Uint8Array | null> {
  const out = await PDFDocument.create();
  let added = 0;
  for (const { item, filePath } of entries) {
    const bytes = await buildApprovalPdf(item, filePath);
    if (!bytes) continue;
    const part = await PDFDocument.load(bytes);
    const pages = await out.copyPages(part, part.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    added++;
  }
  return added > 0 ? out.save() : null;
}

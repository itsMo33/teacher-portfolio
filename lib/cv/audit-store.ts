import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { PORTFOLIO_BUCKET } from "@/lib/supabase/storage";

/** What the picture audit found for each uploaded picture, kept as one small JSON file in storage (no new table needed). */
export interface AuditEntry {
  /** blur model's probability that the picture is out of focus (0 to 1) */
  b: number;
  /** mean brightness 0..255 */
  br: number;
  w: number;
  h: number;
  /** perceptual hash, 16 hex characters */
  hash: string;
  /** 1 when the picture has enough detail for its hash to be compared */
  inf: 0 | 1;
}

export interface AuditFile {
  updatedAt: string;
  entries: Record<string, AuditEntry>;
  /** pictures that could not be read, so they are not tried again */
  failed: string[];
}

const PATH = "ml/image-audit.json";

export async function loadAudit(): Promise<AuditFile> {
  const { data } = await supabaseAdmin.storage.from(PORTFOLIO_BUCKET).download(PATH);
  if (!data) return { updatedAt: "", entries: {}, failed: [] };
  try {
    return JSON.parse(await data.text()) as AuditFile;
  } catch {
    return { updatedAt: "", entries: {}, failed: [] };
  }
}

export async function saveAudit(file: AuditFile): Promise<void> {
  file.updatedAt = new Date().toISOString();
  await supabaseAdmin.storage.from(PORTFOLIO_BUCKET).upload(PATH, Buffer.from(JSON.stringify(file)), { contentType: "application/json", upsert: true });
}

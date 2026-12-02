import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth/auth-options";
import { canUseAssistant } from "@/lib/assistant/access";
import { askAssistant, type ChatTurn } from "@/lib/assistant/agent";
import { logActivity } from "@/lib/audit";

export const maxDuration = 60;

// best effort against a runaway loop or an open tab: this many questions per account in ten minutes
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 30;
const recent = new Map<string, number[]>();

/** The administration asks the assistant a question in Arabic; it reads the system through a few read-only tools. */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canUseAssistant(session.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const now = Date.now();
  const stamps = (recent.get(session.user.id) ?? []).filter((t) => now - t < WINDOW_MS);
  if (stamps.length >= MAX_PER_WINDOW) return NextResponse.json({ error: "أسئلة كثيرة بوقت قصير، انتظر دقائق وجرّب" }, { status: 429 });
  stamps.push(now);
  recent.set(session.user.id, stamps);

  const body = await req.json().catch(() => ({}));
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (question.length < 2) return NextResponse.json({ error: "اكتب سؤالك" }, { status: 400 });
  if (question.length > 600) return NextResponse.json({ error: "السؤال طويل (الحد 600 حرف)" }, { status: 400 });
  const history: ChatTurn[] = Array.isArray(body.history)
    ? body.history
        .filter((t: unknown): t is ChatTurn => !!t && typeof (t as ChatTurn).content === "string" && ((t as ChatTurn).role === "user" || (t as ChatTurn).role === "assistant"))
        .slice(-8)
    : [];

  try {
    const result = await askAssistant(question, history);
    await logActivity({ actorId: session.user.id, actorName: session.user.name ?? "", action: "assistant_query", details: `الأدوات: ${result.tools.map((t) => t.name).join("، ") || "بدون"}` });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "تعذّر الرد الآن" }, { status: 502 });
  }
}

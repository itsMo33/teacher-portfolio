import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/auth-options";
import { canUseAssistant } from "@/lib/assistant/access";
import { AssistantChat } from "@/components/assistant/AssistantChat";

export default async function AssistantPage() {
  const session = await auth();
  if (!canUseAssistant(session?.user)) redirect("/admin");
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">المساعد الذكي</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">اسأل عن المسائلات وملفات المعلمين والموافقات والالتزام بزمن الحصة بلغتك. يقرأ بيانات النظام فقط ولا ينفّذ أي تغيير.</p>
      </div>
      <AssistantChat />
    </div>
  );
}

/** Who may use the assistant for now: رائد's account only, until he has tried it and it is opened to the whole administration.
 *  To open it to another account, add its national id here (or empty the check in canUseAssistant). */
const ASSISTANT_NATIONAL_IDS = new Set<string>([
  "1007834334", // رائد عبدالعزيز الحمدان
]);

export function canUseAssistant(user: { nationalId?: string | null; role?: string; restrictedCategory?: string | null } | null | undefined): boolean {
  if (!user?.nationalId || !ASSISTANT_NATIONAL_IDS.has(user.nationalId)) return false;
  return (user.role === "agent" || user.role === "manager") && !user.restrictedCategory;
}

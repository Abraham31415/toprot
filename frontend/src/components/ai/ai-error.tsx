import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { USER_MESSAGES } from "@/lib/ai/types";
import { FREE_QUESTION_LOW, FREE_QUESTION_USED } from "@/lib/assistant/free-question";
import { parseConfirmCostCredits } from "@/lib/ai/cost-confirm";
import { AiCostConfirm } from "./ai-cost-confirm";

// One way to show an AI problem. When the fix is to buy credits or change plan, the message carries the link that does it. A large
// request's "about N credits, run it?" is shown as a Run / Cancel question instead (AiCostConfirm).

const BUY = new Set<string>([USER_MESSAGES.insufficient_credits]);
const PLANS = new Set<string>([USER_MESSAGES.plan_required, FREE_QUESTION_USED, FREE_QUESTION_LOW]);
const TEAM = new Set<string>([
  USER_MESSAGES.team_pool_exhausted, USER_MESSAGES.team_limit_reached, USER_MESSAGES.member_limit_reached, USER_MESSAGES.team_pool_disabled,
  USER_MESSAGES.team_plan_inactive, USER_MESSAGES.team_not_member,
]);

/** The link that fixes this message, if there is one. */
export function aiErrorAction(message: string): { href: string; label: string } | null {
  if (BUY.has(message)) return { href: "/billing#credits", label: "Buy credits" };
  if (PLANS.has(message)) return { href: "/pricing", label: "See plans" };
  if (TEAM.has(message)) return { href: "/billing", label: "Open Billing" };
  return null;
}

export function AiError({ message, className = "" }: { message: string | null | undefined; className?: string }) {
  if (!message) return null;
  // A large request is a question, not a problem: ask whether to spend the higher credit cost.
  const credits = parseConfirmCostCredits(message);
  if (credits !== null) return <AiCostConfirm credits={credits} className={className} />;
  const action = aiErrorAction(message);
  return (
    <div role="alert" className={`flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-sm text-red-800 ${className}`}>
      <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
      <p className="min-w-0">{message}{action && <> <Link href={action.href} className="font-medium underline">{action.label}</Link></>}</p>
    </div>
  );
}

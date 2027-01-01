import { getHeadroom } from "@/lib/ai/ledger";
import type { RpcClient } from "@/lib/ai/types";
import { QUESTION_CREDITS, type LiteratureState } from "./free-question";

const STATES: readonly unknown[] = ["plan", "free", "used", "none"] satisfies LiteratureState[];

/**
 * Whether this account may ask the literature, read with the service role. For a free question it also says how much may be held for it:
 * all the credits the account has, because the worst case of a question is more than a free account is given. If the database cannot say,
 * the state is "unknown" and the usual check (ai_reserve) decides.
 */
export async function literatureAccess(db: RpcClient, userId: string): Promise<{ state: LiteratureState; holdMicroUsd?: number }> {
  try {
    const { data, error } = await db.rpc("assistant_literature_access", { p_user: userId });
    if (error || !STATES.includes(data)) return { state: "unknown" };
    if (data !== "free") return { state: data as LiteratureState };
    const h = await getHeadroom(db, userId);
    if (!(h.availableMcr >= QUESTION_CREDITS.to * 1000)) return { state: "low" };
    return { state: "free", holdMicroUsd: Math.floor((h.availableMcr * h.creditValueMicroUsd) / 1000) };
  } catch {
    return { state: "unknown" };
  }
}

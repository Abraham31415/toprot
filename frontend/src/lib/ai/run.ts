import { dispatchPendingAlerts, type AlertSender } from "./alerts";
import { costMicroUsd } from "./cost";
import { COST_APPROVAL_COOKIE, confirmCostMessage, creditsFor, parseCostApproval } from "./cost-confirm";
import { monthlyBudgetExceeded } from "./monthly";
import * as ledger from "./ledger";
import { BudgetGuard } from "./limits";
import { routeCandidates } from "./route";
import {
  AiCallFailure,
  USER_MESSAGES,
  type AiErrorCode,
  type AiOutcome,
  type RpcClient,
  type UsageReport,
} from "./types";
import { detectInjectionAttempt } from "./untrusted";
import { noteLimitHit } from "@/lib/analytics/usage-count";

export interface CallContext {
  model: string;
  maxOutputTokens: number;
  signal: AbortSignal;
  guard: BudgetGuard;
}

export interface CallOutcome<T> {
  value: T;
  usage: UsageReport;
}

export interface RunOptions<T> {
  db: RpcClient;
  userId: string;
  feature: string;
  /** Client-generated unique id for this user action. Retrying with the same key never double-charges. */
  idempotencyKey: string;
  /** Total characters (system prompt + user content) that will be sent. Used to size the reservation. */
  inputChars: number;
  /** Raw user-supplied text, scanned for injection attempts. Logged only; never gates the request. */
  untrustedText?: string;
  timeoutMs?: number;
  /** The provider call. Must report real usage; throw AiCallFailure to describe failures. */
  call: (ctx: CallContext) => Promise<CallOutcome<T>>;
  alertSender?: AlertSender;
  /** Backoff for settling retries; tests set this to 0. */
  settleRetryDelayMs?: number;
  /**
   * Who pays. By default the requester's own credits. A team id charges that team's credit pool instead, but only if the person chose
   * it (see team_ai_user_funding); it never widens what the person may access. A project id is recorded for the audit trail and checked.
   */
  fundingTeamId?: string | null;
  studyId?: string | null;
  /**
   * The person agreed to a cost above the feature's per-operation ceiling, up to this many credits. Unset: the approval cookie that
   * the confirm prompt sets (cost-confirm.ts) is read instead. Without an agreement covering the worst case, such a request returns
   * confirm_cost and nothing is reserved or run.
   */
  confirmedMaxCredits?: number;
  /**
   * Hold at most this much (micro-USD) of the person's own credits, and stop the run when it has cost that. For a request whose worst case
   * is more than the account has, though its usual cost is not (the free question to the literature). Not used when a team pays.
   */
  maxHoldMicroUsd?: number;
}

const DEFAULT_TIMEOUT_MS = 90_000;

/** The credits the person agreed to in the confirm prompt, from this request's cookie. Null outside a request or when unset. */
async function cookieCostApproval(): Promise<number | null> {
  try {
    const { cookies } = await import("next/headers");
    return parseCostApproval((await cookies()).get(COST_APPROVAL_COOKIE)?.value);
  } catch {
    return null;
  }
}

function fail<T>(code: AiErrorCode, eventId?: string): AiOutcome<T> {
  return { ok: false, code, message: USER_MESSAGES[code], eventId };
}

function log(evt: string, data: Record<string, unknown>): void {
  console.error(JSON.stringify({ evt, ...data }));
}

async function withRetries<R>(fn: () => Promise<R>, attempts: number, delayMs: number): Promise<R> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < attempts - 1 && delayMs > 0) await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
    }
  }
  throw last;
}

/**
 * Runs one metered AI operation:
 *   1. load limits and prices from the database (fail closed if unavailable)
 *   2. reject oversize input, pick the preferred model that can take it, and ask first when it is above the per-operation ceiling
 *   3. atomically reserve credits (and platform budget) BEFORE calling the provider
 *   4. run the call under a hard timeout and cost guard
 *   5. settle against the provider's ACTUAL reported usage (retrying the settle if needed)
 * Credits are only ever changed by Postgres functions that this server calls with the
 * service role; nothing the client or the model says can alter a balance.
 */
export async function runAiOperation<T>(opts: RunOptions<T>): Promise<AiOutcome<T>> {
  const { db, userId, feature, idempotencyKey } = opts;
  const retryDelay = opts.settleRetryDelayMs ?? 250;

  if (!userId) return fail("unauthenticated");

  let config;
  try {
    config = await ledger.loadConfig(db, feature);
  } catch {
    config = null;
  }
  if (!config) return fail("unavailable");
  if (!config.feature.enabled) return fail("feature_disabled");
  if (!Number.isFinite(opts.inputChars) || opts.inputChars <= 0) return fail("invalid_request");
  if (opts.inputChars > config.feature.max_input_chars) return fail("input_too_large");

  // Funding: a team project's shared credits pay for requests on that project (see projectFundingTeam); everything else uses the
  // requester's own credits. Looked up once, in the database.
  const teamId = opts.fundingTeamId !== undefined ? opts.fundingTeamId : await ledger.projectFundingTeam(db, userId, opts.studyId);

  const candidates = routeCandidates(config, opts.inputChars);
  if (candidates.length === 0) return fail("op_cost_too_high");

  if (opts.untrustedText) {
    const hits = detectInjectionAttempt(opts.untrustedText);
    if (hits.length) log("ai_injection_suspected", { userId, feature, patterns: hits.length });
  }

  // The platform's monthly ceiling (see monthly.ts). Nothing has been reserved or charged at this point.
  if (await monthlyBudgetExceeded(db)) return fail("platform_monthly_budget_exceeded");

  // Reserve the preferred model only. There is no automatic downgrade: when the person's credits (or the team's) or the platform's
  // remaining budget cannot cover its worst case, the request is refused (insufficient_credits / platform_budget_exceeded) rather
  // than silently answered by a cheaper model. Routing, above, skips only models that cannot take the input size.
  const chosen = candidates[0];

  // Above the per-operation ceiling: stay on the preferred model, but only once the person has agreed to the higher credit cost.
  // Until then nothing is reserved or run, and they are shown the estimate (worst case, so the real charge is usually lower).
  if (chosen.overCap) {
    const credits = creditsFor(chosen.worstCaseMicroUsd, config.credit_value_micro_usd);
    const approved = opts.confirmedMaxCredits !== undefined ? opts.confirmedMaxCredits : await cookieCostApproval();
    if (approved === null || !Number.isFinite(approved) || approved < credits) {
      return { ok: false, code: "confirm_cost", message: confirmCostMessage(credits), confirmCredits: credits };
    }
    log("ai_over_cap_confirmed", { userId, feature, model: chosen.model.model_id, credits });
  }
  const hold = teamId || !(opts.maxHoldMicroUsd && opts.maxHoldMicroUsd > 0) ? chosen.worstCaseMicroUsd : Math.min(chosen.worstCaseMicroUsd, Math.floor(opts.maxHoldMicroUsd));
  let r: ledger.ReserveOk | ledger.ReserveFail;
  try {
    r = teamId
      ? await ledger.reserveTeam(db, { userId, teamId, studyId: opts.studyId, key: idempotencyKey, feature, model: chosen.model.model_id, reserveMicroUsd: chosen.worstCaseMicroUsd })
      : await ledger.reserve(db, {
          userId,
          key: idempotencyKey,
          feature,
          model: chosen.model.model_id,
          reserveMicroUsd: hold,
        });
  } catch (e) {
    log("ai_reserve_error", { userId, feature, err: String(e) });
    return fail("unavailable");
  }
  if (!r.ok) {
    if (r.code === "insufficient_credits") await noteLimitHit(r.code);
    return fail(r.code, r.eventId);
  }
  const reserved = r;

  const eventId = reserved.eventId;
  // The guard allows up to what is held: the worst case (the feature ceiling, or the higher cost the person confirmed) or the lower hold.
  const guard = new BudgetGuard(config.feature, chosen.model, hold);
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const settle = async <R,>(fn: () => Promise<R>, what: string): Promise<R | null> => {
    try {
      return await withRetries(fn, 3, retryDelay);
    } catch (e) {
      // The reservation lease will expire and free the held credits. Usage that could not be
      // recorded is logged so it can be reconciled by hand.
      log("ai_settle_failed", { what, eventId, userId, err: String(e) });
      return null;
    }
  };

  // A pool-funded request is settled against its team pool after the ledger entry is final, on every exit. If that fails the
  // reconciliation job settles it, so a pool hold can never be left open.
  const settlePool = async () => { if (teamId) await settle(() => ledger.settleTeam(db, eventId), "team_settle"); };
  const release = async (o: Parameters<typeof ledger.release>[2], what: string) => { await settle(() => ledger.release(db, eventId, o), what); await settlePool(); };
  const commit = async (usage: UsageReport, o: Parameters<typeof ledger.commit>[3], what: string) => {
    const c = await settle(() => ledger.commit(db, eventId, usage, o), what);
    await settlePool();
    return c;
  };

  let outcome: CallOutcome<T>;
  let timedOut = false;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        // Flag first: aborting makes the provider call reject too, and whichever rejection
        // wins the race must still be classified as a timeout.
        timedOut = true;
        reject(new AiCallFailure("timed out", "timeout"));
        controller.abort();
      }, timeoutMs);
    });
    outcome = await Promise.race([
      opts.call({ model: chosen.model.model_id, maxOutputTokens: config.feature.max_output_tokens, signal: controller.signal, guard }),
      timeout,
    ]);
  } catch (err) {
    if (timer) clearTimeout(timer);
    controller.abort();
    const kind = timedOut ? "timeout" : err instanceof AiCallFailure ? err.kind : "provider_error";
    const usage = err instanceof AiCallFailure ? err.usage : undefined;

    if (kind === "timeout") {
      // Outcome unknown: the user is not charged, but the platform may have been, so the
      // worst case counts against today's platform budget.
      await release({ errorCode: "timeout", platformExposureMicroUsd: chosen.worstCaseMicroUsd, usageKnown: false }, "release_timeout");
      return fail("timeout", eventId);
    }
    if (kind === "stream_interrupted") {
      // Charge only what is known (input tokens); the unknown output is platform exposure.
      const known = usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, toolUsage: {}, iterations: 1 };
      const exposure = Math.max(chosen.worstCaseMicroUsd - costMicroUsd(chosen.model, { ...known, output: 0 }), 0);
      await commit({ ...known, output: 0 }, { errorCode: "stream_interrupted", platformExposureMicroUsd: exposure, usageKnown: false }, "commit_interrupted");
      return fail("stream_interrupted", eventId);
    }
    if (kind === "refused" && usage) {
      // A refusal still used the provider: its real usage is recorded.
      await commit(usage, { errorCode: "refused" }, "commit_refused");
      return fail("refused", eventId);
    }
    if (kind === "invalid_output" && usage) {
      // The provider did the work and reported usage, so that real usage is recorded.
      await commit(usage, { errorCode: "invalid_output" }, "commit_invalid_output");
      return fail("invalid_output", eventId);
    }
    // Provider error before any generation: nothing used, nothing charged.
    await release({ errorCode: "provider_error" }, "release_provider_error");
    return fail("provider_error", eventId);
  }
  if (timer) clearTimeout(timer);

  // Success: charge actual usage. The reservation is only a hold; the charge is computed in
  // Postgres from these token counts and may be lower (refunded difference) or higher
  // (recorded as overrun) than the reservation.
  const committed = await commit(outcome.usage, {}, "commit");

  void dispatchPendingAlerts(db, opts.alertSender);

  return {
    ok: true,
    value: outcome.value,
    model: chosen.model.model_id,
    chargedCredits: committed ? committed.chargedMcr / 1000 : 0,
    eventId,
  };
}

import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchLifecycle, NOT_CONFIGURED } from "./dispatch";

/**
 * Sends whatever automatic email is due for this one person (a welcome after onboarding, a welcome to their paid plan) once the
 * response has gone out, so the page is never slowed down and a failure never breaks it. The daily job catches anything missed,
 * including when this is called outside a request (where after() is not available).
 */
export function sendDueEmailsSoon(userId: string): void {
  try {
    after(async () => {
      try {
        const r = await dispatchLifecycle(createAdminClient(), {}, { user: userId, limit: 1 });
        // Say so in the logs rather than skip quietly: without a sender no welcome or other automatic email can go.
        if (r.notConfigured) console.error(JSON.stringify({ evt: "lifecycle_not_configured", need: NOT_CONFIGURED }));
      } catch (e) {
        console.error(JSON.stringify({ evt: "lifecycle_kick_failed", err: e instanceof Error ? e.message.slice(0, 160) : "unknown" }));
      }
    });
  } catch {
    // Not inside a request: leave it to the daily job.
  }
}

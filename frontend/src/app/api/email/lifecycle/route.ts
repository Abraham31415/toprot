import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchLifecycle, NOT_CONFIGURED } from "@/lib/lifecycle/dispatch";

// Daily job (Vercel Cron, `Authorization: Bearer $CRON_SECRET`) that sends the automatic emails due today: welcomes, reminders,
// credit and plan notices, and invitations to subscribe. The database decides who gets which, and how many may go today.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  return want.length === got.length && timingSafeEqual(want, got);
}

export async function GET(req: Request) {
  if (!authorised(req)) return new NextResponse("unauthorized", { status: 401 });
  const db = createAdminClient();
  const run = await db.rpc("job_run_start", { p_job: "lifecycle_emails" });
  const runId = typeof run.data === "number" || typeof run.data === "string" ? run.data : null;
  try {
    const result = await dispatchLifecycle(db, {}, { limit: 100 });
    // Without a sender nothing can go: record the run as failed, so the console shows it, instead of a quiet success.
    const ok = !result.notConfigured;
    if (runId !== null) await db.rpc("job_run_finish", { p_id: runId, p_ok: ok, p_summary: result, p_error: ok ? null : NOT_CONFIGURED });
    if (!ok) console.error(JSON.stringify({ evt: "lifecycle_not_configured", need: NOT_CONFIGURED }));
    return NextResponse.json({ ok, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (runId !== null) await db.rpc("job_run_finish", { p_id: runId, p_ok: false, p_summary: {}, p_error: String(e).slice(0, 300) });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dispatchBroadcasts } from "@/lib/broadcast/dispatch";

// Daily job (Vercel Cron, `Authorization: Bearer $CRON_SECRET`) that sends the group email the daily quota held back. The database
// decides who is next and how many may go today.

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
  const run = await db.rpc("job_run_start", { p_job: "broadcast_dispatch" });
  const runId = typeof run.data === "number" || typeof run.data === "string" ? run.data : null;
  try {
    const result = await dispatchBroadcasts(db);
    if (runId !== null) await db.rpc("job_run_finish", { p_id: runId, p_ok: true, p_summary: result, p_error: null });
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (runId !== null) await db.rpc("job_run_finish", { p_id: runId, p_ok: false, p_summary: {}, p_error: String(e).slice(0, 300) });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

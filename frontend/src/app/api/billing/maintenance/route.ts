import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadFlwConfig } from "@/lib/billing/flutterwave";
import { verifyAndFulfil } from "@/lib/billing/fulfil";
import { resendSender } from "@/lib/ai/alerts";
import { loadDodoConfig } from "@/lib/billing/dodo";
import { activeProvider } from "@/lib/billing/provider";
import { syncDueTeamSeats } from "@/lib/billing/team-seats";
import { cleanupAbandonedUploads } from "@/lib/pdf/store";
import { purgeDueProjects } from "@/lib/collab/project-delete";

// Scheduled housekeeping (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`):
//   1. re-check payments still pending with Flutterwave, in case a webhook was missed
//   2. close checkouts that were never completed
//   3. expire purchased credits past their expiry date
//   4. bring the seat add-on on Teams subscriptions at Dodo in line with each team's seat count, where an earlier attempt failed
//   5. delete PDF uploads that never became library entries (a failed or abandoned upload), so they stop taking up storage
//   6. delete for good the projects whose 30 days in Trash are over, and finish any permanent delete that could not remove every file

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization") ?? "";
  if (!secret || secret.length < 16) return false;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got);
}

export async function GET(req: Request) {
  if (!authorised(req)) return new NextResponse("unauthorized", { status: 401 });
  const db = createAdminClient();
  const cfg = loadFlwConfig();
  const out = { rechecked: 0, fulfilled: 0, closed: 0, expiredLots: 0, eventsPruned: 0, newAlerts: 0, teamsLapsed: 0, teamSeatsSynced: 0, teamSeatsSyncFailed: 0, teamPoolSettled: 0, teamPoolDriftFixed: 0, pdfUploadsRemoved: 0, projectsPurged: 0, projectPurgesFailed: 0 };
  // Each run is recorded, so the admin console can show when the job last ran and whether it failed.
  const started = new Date().toISOString();
  const run = await db.rpc("job_run_start", { p_job: "billing_maintenance" });
  const runId = typeof run.data === "number" || typeof run.data === "string" ? run.data : null;
  try {
    if (cfg) {
      const { data } = await db.rpc("billing_pending_to_check", { p_older_than_minutes: 10, p_limit: 50 });
      for (const row of (data ?? []) as { tx_ref: string }[]) {
        out.rechecked++;
        try {
          const r = await verifyAndFulfil(db, cfg, { txRef: row.tx_ref });
          if (r.outcome === "fulfilled") out.fulfilled++;
        } catch { /* try again next run */ }
      }
    }
    const closed = await db.rpc("billing_close_stale_payments");
    out.closed = Number(closed.data ?? 0);
    const expired = await db.rpc("billing_sweep_expired_lots");
    out.expiredLots = Number(expired.data ?? 0);
    // Teams: mark lapsed subscriptions, settle any pool-funded AI request left open, and repair and report pool drift.
    const lapsed = await db.rpc("team_billing_sweep");
    out.teamsLapsed = Number(lapsed.data ?? 0);
    // Teams whose seat add-on on Dodo may still differ from their seat count (a sync that failed at the time): try again.
    const dodo = loadDodoConfig();
    if (dodo && activeProvider() === "dodo") {
      const seats = await syncDueTeamSeats(db, dodo);
      out.teamSeatsSynced = seats.synced;
      out.teamSeatsSyncFailed = seats.failed;
    }
    const recon = await db.rpc("team_ai_reconcile");
    out.teamPoolSettled = Number((recon.data as { settled?: number } | null)?.settled ?? 0);
    out.teamPoolDriftFixed = Number((recon.data as { drift_fixed?: number } | null)?.drift_fixed ?? 0);
    // Never throws: a file it cannot delete now is tried again on the next run.
    out.pdfUploadsRemoved = await cleanupAbandonedUploads(db, { olderThanMinutes: 60, limit: 1000 });
    // Never throws: a project it cannot purge now stays closed and is tried again on the next run.
    const purge = await purgeDueProjects(db, 20);
    out.projectsPurged = purge.purged;
    out.projectPurgesFailed = purge.failed;
    // Admin console housekeeping. These functions exist only once the admin migration is applied; until then they are skipped.
    const pruned = await db.rpc("analytics_prune", { p_days: 400 });
    out.eventsPruned = Number(pruned.data ?? 0);
    await db.rpc("collab_scan_alerts"); // email quota, undelivered invitations, past-due teams
    const scan = await db.rpc("admin_scan_alerts");
    out.newAlerts = Number((scan.data as { new_alerts?: number } | null)?.new_alerts ?? 0);
    if (out.newAlerts > 0 && process.env.AI_ADMIN_ALERT_EMAIL) {
      // Email only what needs attention now. Warnings stay on the console so routine events do not become noise.
      const { data: fresh } = await db.from("system_alerts").select("severity, message").eq("severity", "critical").is("acknowledged_at", null).gte("created_at", started);
      if (fresh && fresh.length) {
        const lines = fresh.map((f) => "- " + f.message).join(String.fromCharCode(10));
        const text = lines + String.fromCharCode(10, 10) + "Open the admin console, System Health, to review and acknowledge.";
        await resendSender(process.env.AI_ADMIN_ALERT_EMAIL, `ToProt: ${fresh.length} critical alert${fresh.length === 1 ? "" : "s"}`, text).catch(() => undefined);
      }
    }
    if (runId !== null) await db.rpc("job_run_finish", { p_id: runId, p_ok: true, p_summary: out });
    return NextResponse.json({ ok: true, ...out });
  } catch (e) {
    if (runId !== null) await db.rpc("job_run_finish", { p_id: runId, p_ok: false, p_summary: out, p_error: e instanceof Error ? e.name : "error" });
    throw e;
  }
}

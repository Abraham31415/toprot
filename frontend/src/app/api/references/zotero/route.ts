import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { pullZoteroConnection, type ZoteroConnection } from "@/lib/refs/zotero-pull";

// Daily pull for projects that turned on "Pull from Zotero every day" (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`).
// A connection is pulled only while the person who connected it can still edit the project.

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
  const run = await db.rpc("job_run_start", { p_job: "zotero_daily_pull" });
  const runId = typeof run.data === "number" || typeof run.data === "string" ? run.data : null;
  const summary = { pulled: 0, skipped: 0, failed: 0 };
  const started = Date.now();
  const { data } = await db.from("zotero_connections").select("study_id, connected_by, library_kind, library_id, collection_key, target_collection_id, api_key_sealed, auto_pull, last_version, last_synced_at")
    .eq("auto_pull", true).order("last_synced_at", { ascending: true, nullsFirst: true }).limit(40);
  for (const c of (data ?? []) as (ZoteroConnection & { connected_by: string | null })[]) {
    if (Date.now() - started > 50_000) break;
    const { data: role } = c.connected_by ? await db.rpc("study_role", { p_study: c.study_id, p_user: c.connected_by }) : { data: null };
    if (role !== "owner" && role !== "editor") { summary.skipped++; continue; }
    try { await pullZoteroConnection(db, c); summary.pulled++; } catch (e) {
      summary.failed++;
      await db.from("zotero_connections").update({ last_result: { error: e instanceof Error ? e.message.slice(0, 200) : "failed" } }).eq("study_id", c.study_id);
    }
  }
  if (runId !== null) await db.rpc("job_run_finish", { p_id: runId, p_ok: summary.failed === 0, p_summary: summary, p_error: null });
  return NextResponse.json({ ok: true, ...summary }, { headers: { "Cache-Control": "no-store" } });
}

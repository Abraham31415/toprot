import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readResendEvent, verifyResendWebhook } from "@/lib/outreach/webhook";

// Resend's webhook (email.delivered, email.bounced, email.complained). Only correctly signed, recent events are read. A permanent
// bounce or a spam complaint about an outreach email puts the address on the suppression list. Events about other email are
// acknowledged and ignored.

export const dynamic = "force-dynamic";
const MAX_BYTES = 256 * 1024;

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return new NextResponse("too large", { status: 413 });
  if (!verifyResendWebhook(raw, req.headers, process.env.RESEND_WEBHOOK_SECRET)) return new NextResponse("unauthorized", { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new NextResponse("bad request", { status: 400 }); }
  const ev = readResendEvent(body);
  if (!ev) return NextResponse.json({ ok: true, ignored: true });
  const { error } = await createAdminClient().rpc("outreach_provider_event", { p_provider_id: ev.emailId, p_type: ev.kind, p_permanent: ev.permanent });
  if (error) return new NextResponse("error", { status: 500 }); // Resend retries
  return NextResponse.json({ ok: true });
}

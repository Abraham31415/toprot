import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseInbound } from "@/lib/support/inbound";

// Receives a copy of each email sent to the support address from the Cloudflare Email Worker (workers/support-email). The Worker sends
// the raw message with `Authorization: Bearer $SUPPORT_INBOUND_SECRET`; anything without that exact secret is refused before the body
// is read. The Worker has already forwarded the message to the owner's mailbox, so a failure here never loses mail.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Larger messages are sent by the Worker as headers only, marked with X-Toprot-Truncated: 1. */
const MAX_INBOUND_BYTES = 4_000_000;

function authorised(req: Request, secret: string | undefined): boolean {
  if (!secret || secret.length < 32) return false;
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  return want.length === got.length && timingSafeEqual(want, got);
}

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!authorised(req, process.env.SUPPORT_INBOUND_SECRET)) return json({ ok: false, error: "unauthorized" }, 401);
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_INBOUND_BYTES) return json({ ok: false, error: "too_large" }, 413);
  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.byteLength === 0) return json({ ok: false, error: "empty" }, 400);
  if (raw.byteLength > MAX_INBOUND_BYTES) return json({ ok: false, error: "too_large" }, 413);

  let record;
  try {
    record = parseInbound(raw, {
      from: req.headers.get("x-toprot-envelope-from"), to: req.headers.get("x-toprot-envelope-to"), truncated: req.headers.get("x-toprot-truncated") === "1",
    });
  } catch {
    return json({ ok: false, error: "unparseable" }, 422);
  }
  if (!record.from_email.includes("@")) return json({ ok: false, error: "no_sender" }, 422);

  const { data, error } = await createAdminClient().rpc("support_ingest", { p_msg: record });
  if (error) {
    if (/inbound_rate_limited/.test(error.message)) return json({ ok: false, error: "rate_limited" }, 429);
    if (/invalid_sender/.test(error.message)) return json({ ok: false, error: "no_sender" }, 422);
    console.error(JSON.stringify({ evt: "support_ingest_failed", code: error.code, msg: String(error.message).slice(0, 160) }));
    return json({ ok: false, error: "store_failed" }, 500);
  }
  const r = data as { thread_id: string; duplicate: boolean } | null;
  return json({ ok: true, thread: r?.thread_id ?? null, duplicate: !!r?.duplicate });
}

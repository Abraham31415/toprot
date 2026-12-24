import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminTimeZone } from "@/lib/admin/range";
import { bearer, connectorActor, connectorSecret, secretMatches } from "./auth";
import { handleMcpBody, RPC } from "./protocol";
import { supabaseFileStore } from "@/lib/support/files";
import { SERVER_INFO, SUPPORT_TOOLS, type SupportCtx } from "./support-tools";

// The HTTP side of the admin inbox connector, shared by /api/mcp (secret in the Authorization header) and /api/mcp/<secret>
// (secret in the address, for Claude's custom connectors). See docs/ADMIN.md, "Admin inbox connector".

const MAX_BODY_BYTES = 256_000;
const headers = { "Cache-Control": "no-store" };

/** Wrong secret, connector switched off, or no such administrator: all look like a page that does not exist. */
const notFound = () => new NextResponse("Not found", { status: 404, headers });

function clientIp(req: Request): string | null {
  return (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null)?.slice(0, 50) ?? null;
}

export async function handleMcpPost(req: Request, givenSecret: string | null): Promise<Response> {
  if (!secretMatches(givenSecret, connectorSecret())) return notFound();
  const db = createAdminClient();
  const actor = await connectorActor(db);
  if (!actor) return notFound();

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: RPC.invalidRequest, message: "Request too large" } }, { status: 413, headers });
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: RPC.invalidRequest, message: "Request too large" } }, { status: 413, headers });
  let body: unknown;
  try { body = JSON.parse(raw); } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: RPC.parse, message: "Parse error" } }, { status: 400, headers });
  }

  const ip = clientIp(req);
  const ctx: SupportCtx = {
    rpc: async (fn, args) => {
      const { data, error } = await db.rpc(fn, { p_actor: actor.userId, ...args });
      if (error) throw new Error(error.message);
      return data;
    },
    ip: `mcp ${ip ?? "unknown"}`.slice(0, 64),
    tz: adminTimeZone(),
    files: supabaseFileStore(db),
  };
  const out = await handleMcpBody(body, SUPPORT_TOOLS, SERVER_INFO, ctx);
  if (out === null) return new NextResponse(null, { status: 202, headers });
  return NextResponse.json(out, { headers });
}

/** This server does not open server-sent event streams, and keeps no sessions to end. */
export function handleMcpOther(givenSecret: string | null): Response {
  if (!secretMatches(givenSecret, connectorSecret())) return notFound();
  return new NextResponse("Method not allowed", { status: 405, headers: { ...headers, Allow: "POST" } });
}

export { bearer };

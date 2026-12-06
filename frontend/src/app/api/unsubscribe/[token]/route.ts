import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// One-click unsubscribe (RFC 8058): mail apps POST "List-Unsubscribe=One-Click" here from the List-Unsubscribe header of a product
// news email. The token in the address is the person's own, from that email. A GET (someone opening the address) goes to the page,
// which asks before changing anything, because link scanners open addresses too.

export const dynamic = "force-dynamic";
const TOKEN = /^[0-9a-f]{64}$/;

export async function POST(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN.test(token)) return new NextResponse("not found", { status: 404 });
  const { data, error } = await createAdminClient().rpc("email_unsubscribe", { p_token: token });
  if (error) return new NextResponse("error", { status: 500 });
  if (!data) return new NextResponse("not found", { status: 404 });
  return new NextResponse("unsubscribed", { status: 200, headers: { "Cache-Control": "no-store" } });
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return NextResponse.redirect(new URL(`/unsubscribe/${TOKEN.test(token) ? token : "invalid"}`, req.url), 303);
}

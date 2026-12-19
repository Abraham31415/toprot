import { handleMcpOther, handleMcpPost } from "@/lib/mcp/http";

// Admin inbox connector with the secret in the address, because Claude's custom connectors cannot send a fixed header:
// https://www.toprot.org/api/mcp/<MCP_CONNECTOR_SECRET>. See docs/ADMIN.md, "Admin inbox connector".

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Ctx = { params: Promise<{ key: string }> };

export async function POST(req: Request, { params }: Ctx) { return handleMcpPost(req, (await params).key); }
export async function GET(_req: Request, { params }: Ctx) { return handleMcpOther((await params).key); }
export async function DELETE(_req: Request, { params }: Ctx) { return handleMcpOther((await params).key); }

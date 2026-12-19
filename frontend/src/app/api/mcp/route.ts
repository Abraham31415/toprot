import { bearer, handleMcpOther, handleMcpPost } from "@/lib/mcp/http";

// Admin inbox connector for MCP clients that can send `Authorization: Bearer <MCP_CONNECTOR_SECRET>`. Claude's custom connectors use
// /api/mcp/<secret> instead. See docs/ADMIN.md, "Admin inbox connector".

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const POST = (req: Request) => handleMcpPost(req, bearer(req));
export const GET = (req: Request) => handleMcpOther(bearer(req));
export const DELETE = (req: Request) => handleMcpOther(bearer(req));

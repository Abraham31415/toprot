// A small Model Context Protocol server over Streamable HTTP, without sessions or server-sent events.
//
// Each POST carries one JSON-RPC message (or, from older clients, a batch). Requests get a JSON answer in the same response;
// notifications and responses get 202 with no body. The server keeps no state between requests, so it runs as a plain route handler
// on Vercel. Only the parts of the protocol that a tools-only server needs are here: initialize, ping, tools/list and tools/call.

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export type JsonSchema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };

export type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export type Tool<Ctx> = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run: (args: Record<string, unknown>, ctx: Ctx) => Promise<ToolResult>;
};

export type ServerInfo = { name: string; title?: string; version: string; instructions?: string };

type JsonRpcId = string | number | null;
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

export const RPC = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603 } as const;

/** A tool's answer: a short text for the model, plus the same data as structured content. */
export function ok(data: Record<string, unknown>, text?: string): ToolResult {
  return { content: [{ type: "text", text: text ?? JSON.stringify(data, null, 2) }], structuredContent: data };
}

/** A tool that ran but could not do what was asked. The model sees the message and can correct itself. */
export function fail(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** An error a tool raises on purpose; its message is shown to the model. Any other error becomes a generic message. */
export class ToolError extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

async function handleOne<Ctx>(msg: unknown, tools: Tool<Ctx>[], info: ServerInfo, ctx: Ctx): Promise<JsonRpcResponse | null> {
  if (!isObject(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    // A response from the client (to a request we never send) or something malformed.
    if (isObject(msg) && msg.jsonrpc === "2.0" && "id" in msg && ("result" in msg || "error" in msg)) return null;
    return { jsonrpc: "2.0", id: null, error: { code: RPC.invalidRequest, message: "Invalid request" } };
  }
  const isNotification = !("id" in msg);
  const id = (isNotification ? null : msg.id) as JsonRpcId;
  if (!isNotification && !(typeof id === "string" || typeof id === "number")) {
    return { jsonrpc: "2.0", id: null, error: { code: RPC.invalidRequest, message: "Invalid request id" } };
  }
  if (isNotification) return null;
  const params = isObject(msg.params) ? msg.params : {};
  const answer = (result: unknown): JsonRpcResponse => ({ jsonrpc: "2.0", id, result });
  const error = (code: number, message: string): JsonRpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

  switch (msg.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(asked) ? asked : LATEST_PROTOCOL_VERSION;
      return answer({
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: info.name, ...(info.title ? { title: info.title } : {}), version: info.version },
        ...(info.instructions ? { instructions: info.instructions } : {}),
      });
    }
    case "ping":
      return answer({});
    case "tools/list":
      return answer({
        tools: tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, ...(t.annotations ? { annotations: t.annotations } : {}) })),
      });
    case "tools/call": {
      const tool = tools.find((t) => t.name === params.name);
      if (!tool) return error(RPC.invalidParams, `Unknown tool: ${String(params.name).slice(0, 80)}`);
      const args = isObject(params.arguments) ? params.arguments : {};
      try {
        return answer(await tool.run(args, ctx));
      } catch (e) {
        if (e instanceof ToolError) return answer(fail(e.message));
        console.error(JSON.stringify({ evt: "mcp_tool_failed", tool: tool.name, err: e instanceof Error ? e.name : "unknown" }));
        return answer(fail("Something went wrong on the server. Nothing was changed by this call unless it says otherwise."));
      }
    }
    default:
      return error(RPC.methodNotFound, `Method not found: ${msg.method.slice(0, 80)}`);
  }
}

/** Answers one POSTed body. Returns the JSON to send, or null for "202 Accepted, no body". */
export async function handleMcpBody<Ctx>(body: unknown, tools: Tool<Ctx>[], info: ServerInfo, ctx: Ctx): Promise<unknown | null> {
  if (Array.isArray(body)) {
    if (body.length === 0) return { jsonrpc: "2.0", id: null, error: { code: RPC.invalidRequest, message: "Empty batch" } };
    const out = (await Promise.all(body.slice(0, 20).map((m) => handleOne(m, tools, info, ctx)))).filter((r): r is JsonRpcResponse => r !== null);
    return out.length ? out : null;
  }
  return handleOne(body, tools, info, ctx);
}

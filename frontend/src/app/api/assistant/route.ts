import { NextResponse } from "next/server";
import { askAssistant, type AskInput } from "@/app/assistant/actions";
import { USER_MESSAGES } from "@/lib/ai/types";
import { encodeEvent, stepLabel, type StreamEvent } from "@/lib/assistant/progress";
import { isSameOrigin } from "@/lib/http/same-origin";

// The assistant, streamed: the same pipeline as the askAssistant server action (validation, access checks, metering, verification),
// with a line of progress for each step ("Reading the protocol...", "Searching your PDFs...") and the verified answer as the last line.
// Only fixed step labels are streamed; nothing the model writes reaches the page before it has been checked.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const refuse = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return refuse("Invalid request.", 403);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) return refuse("Invalid request.", 415);
  const input = (await req.json().catch(() => null)) as AskInput | null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return refuse("Invalid request.", 400);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (e: StreamEvent) => { if (open) { try { controller.enqueue(encoder.encode(encodeEvent(e))); } catch { open = false; } } };
      let last = "";
      try {
        const result = await askAssistant(input, (s) => { const label = stepLabel(s); if (label !== last) { last = label; send({ type: "step", label }); } });
        send({ type: "done", result });
      } catch {
        send({ type: "done", result: { error: USER_MESSAGES.internal } });
      }
      if (open) controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
}

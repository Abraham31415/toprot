import type { AskInput, AskResult } from "@/app/assistant/actions";
import type { ToolName } from "./tasks";

// Step progress for the assistant, streamed from the route handler (app/api/assistant/route.ts) to the page as one JSON object per
// line. Only fixed labels are sent while the assistant works; the answer itself arrives once, verified, in the last line.

export type ProgressStep =
  | { kind: "start" }
  | { kind: "thinking"; pass: number }
  | { kind: "tool"; name: string }
  | { kind: "checking" }
  | { kind: "saving" };
export type OnStep = (step: ProgressStep) => void;

export const TOOL_LABELS: Record<ToolName, string> = {
  get_protocol: "Reading the protocol...",
  list_references: "Reading your saved references...",
  get_reference: "Reading a reference...",
  search_pdfs: "Searching your PDFs...",
  list_pdfs: "Listing your PDFs...",
  get_manuscript: "Reading the manuscript...",
  search_literature: "Searching the literature databases...",
};

export function stepLabel(s: ProgressStep): string {
  switch (s.kind) {
    case "start": return "Checking your project...";
    case "thinking": return s.pass <= 1 ? "Thinking..." : "Thinking about what it read...";
    case "tool": return TOOL_LABELS[s.name as ToolName] ?? (s.name === "final_answer" ? "Writing the answer..." : "Reading your project...");
    case "checking": return "Checking the answer against the sources...";
    case "saving": return "Saving the conversation...";
  }
}

export type StreamEvent = { type: "step"; label: string } | { type: "done"; result: AskResult };

export const encodeEvent = (e: StreamEvent): string => `${JSON.stringify(e)}\n`;

/** Reads the stream line by line. A line may arrive split across chunks; anything that is not a known event is skipped. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const parse = (line: string): StreamEvent | null => {
    if (!line.trim()) return null;
    try {
      const e = JSON.parse(line) as StreamEvent;
      if (e && (e.type === "step" && typeof e.label === "string" || e.type === "done" && e.result && typeof e.result === "object")) return e;
    } catch { /* skip */ }
    return null;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const e = parse(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      if (e) yield e;
    }
  }
  const last = parse(buffer + decoder.decode());
  if (last) yield last;
}

const INTERRUPTED = "The connection to the assistant was interrupted. Check your conversations: if the answer was saved it is there; otherwise try again.";

/** Browser side: sends the request to the route handler and reports each step as it arrives. Resolves with the final result. */
export async function streamAsk(input: AskInput, onLabel: (label: string) => void, fetchImpl: typeof fetch = fetch): Promise<AskResult> {
  let res: Response;
  try {
    res = await fetchImpl("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  } catch {
    return { error: INTERRUPTED };
  }
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return { error: body?.error ?? "The assistant could not be reached. Try again." };
  }
  try {
    for await (const e of readEvents(res.body)) {
      if (e.type === "step") onLabel(e.label);
      else return e.result;
    }
  } catch { /* fall through */ }
  return { error: INTERRUPTED };
}

"use client";

import { useState } from "react";
import { approveAndResend, recentAiButton } from "./cost-approval";

// Shown instead of an error when a request is larger than usual: the preferred model stays, and the person decides whether the
// higher credit cost is worth it. Run resends the same request; Cancel leaves everything as it was. Nothing is charged until Run.

export function AiCostConfirm({ credits, className = "" }: { credits: number; className?: string }) {
  // The button that sent this request, captured when the question appears (a later press elsewhere must not be resent).
  const [button] = useState(() => recentAiButton());
  const [state, setState] = useState<"ask" | "press_again" | "closed">("ask");
  if (state === "closed") return null;
  // Keep any text selection in an editor (Rewrite works on the selected text).
  const keepSelection = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div role="group" aria-label="Large AI request" aria-live="polite" className={`rounded-md border border-cobalt/30 bg-soft/60 p-2.5 text-sm text-navy ${className}`}>
      {state === "ask" ? (
        <>
          <p>This is a large request: about {credits.toLocaleString("en-US")} credits. Run it?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onMouseDown={keepSelection} onClick={() => setState(approveAndResend(credits, button) ? "closed" : "press_again")}
              className="min-h-9 rounded-md bg-cobalt px-3 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark">Run</button>
            <button type="button" onMouseDown={keepSelection} onClick={() => setState("closed")}
              className="min-h-9 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-sm font-medium text-navy hover:bg-soft">Cancel</button>
          </div>
        </>
      ) : (
        <p>Agreed. Press the AI button again within a minute to run it.</p>
      )}
    </div>
  );
}

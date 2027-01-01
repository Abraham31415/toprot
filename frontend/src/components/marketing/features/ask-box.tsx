"use client";

import { ArrowRight } from "lucide-react";
import { useRef, useState } from "react";
import { PUBLIC_QUESTION_CHARS } from "@/lib/assistant/free-question";

// The question box at the top of the assistant's page. It is a plain form, so it works before the page's scripts have loaded: app/ask
// sends a signed-in person to the assistant with the question in its box, and anyone else to sign up first.

export function AskBox({ databases, examples, note }: { databases: string; examples: string[]; note: string }) {
  const [question, setQuestion] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  return (
    <div>
      <form action="/ask" method="get" className="rounded-[1.25rem] border border-line-strong bg-surface p-3 text-left shadow-raised transition focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15 sm:p-4">
        <label htmlFor="ask-question" className="sr-only">Your research question</label>
        <textarea
          ref={box} id="ask-question" name="q" rows={2} required minLength={3} maxLength={PUBLIC_QUESTION_CHARS} enterKeyHint="go" placeholder="Ask a research question"
          value={question} onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
          className="block w-full resize-none bg-transparent px-2 py-1.5 text-lg leading-snug text-ink outline-none placeholder:text-ink-muted sm:text-xl"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <p className="px-2 text-sm text-ink-muted">Searches {databases}</p>
          <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-5 text-[15px] font-medium text-white transition hover:bg-primary-hover max-sm:w-full">
            Search and answer<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
      <p className="mt-4 text-[15px] font-medium text-ink">{note}</p>
      <ul aria-label="Example questions" className="mt-4 flex flex-wrap justify-center gap-2.5">
        {examples.map((q) => (
          <li key={q} className="max-w-full">
            <button type="button" onClick={() => { setQuestion(q); box.current?.focus(); }} className="min-h-11 rounded-full border border-line bg-surface px-4 py-2 text-sm leading-snug text-ink-soft shadow-card transition hover:border-primary/40 hover:text-primary">{q}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

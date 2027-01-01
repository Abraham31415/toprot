"use client";

import { ArrowRight } from "lucide-react";
import { useRef, useState } from "react";

// The box to type in at the top of a feature page (box-top.tsx). It is a plain form, so it works before the page's scripts have loaded:
// `action` takes what was typed to the right screen for a signed-in person, and to sign-up first for anyone else (lib/auth/hand-off.ts).

export type PromptBoxProps = {
  action: string;
  /** The field's name in the address `action` receives. */
  name: string;
  label: string;
  placeholder: string;
  maxLength: number;
  /** One line inside the box, beside the button. */
  footer: string;
  button: string;
  /** One line under the box. */
  note: string;
  examplesLabel: string;
  /** Pressing one puts it in the box, to be changed or sent. */
  examples: string[];
};

export function PromptBox({ action, name, label, placeholder, maxLength, footer, button, note, examplesLabel, examples }: PromptBoxProps) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  return (
    <div>
      <form action={action} method="get" className="rounded-[1.25rem] border border-line-strong bg-surface p-3 text-left shadow-raised transition focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15 sm:p-4">
        <label htmlFor={`prompt-${name}`} className="sr-only">{label}</label>
        <textarea
          ref={box} id={`prompt-${name}`} name={name} rows={2} required minLength={3} maxLength={maxLength} enterKeyHint="go" placeholder={placeholder}
          value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
          className="block w-full resize-none bg-transparent px-2 py-1.5 text-lg leading-snug text-ink outline-none placeholder:text-ink-muted sm:text-xl"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <p className="px-2 text-sm text-ink-muted">{footer}</p>
          <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-primary px-5 text-[15px] font-medium text-white transition hover:bg-primary-hover max-sm:w-full">
            {button}<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
      <p className="mt-4 text-[15px] font-medium text-ink">{note}</p>
      <ul aria-label={examplesLabel} className="mt-4 flex flex-wrap justify-center gap-2.5">
        {examples.map((example) => (
          <li key={example} className="max-w-full">
            <button type="button" onClick={() => { setText(example); box.current?.focus(); }} className="min-h-11 rounded-full border border-line bg-surface px-4 py-2 text-sm leading-snug text-ink-soft shadow-card transition hover:border-primary/40 hover:text-primary">{example}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

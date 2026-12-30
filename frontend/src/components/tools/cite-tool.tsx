"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy } from "lucide-react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// The access date is today's date in the reader's browser. The page is generated at build time, so the server renders no date
// rather than a stale one; the date appears once the page is running.
const noSubscribe = () => () => {};
const todayKey = () => new Date().toDateString();
const noDateOnServer = () => null;

/** APA 7 and Vancouver references for a tool's page, so students and authors can cite the tool they used. */
export function citations(name: string, url: string, today: Date | null): { style: string; text: string }[] {
  const apaDate = today ? `${MONTHS_LONG[today.getMonth()]} ${today.getDate()}, ${today.getFullYear()}` : "[date]";
  const vanDate = today ? `${today.getFullYear()} ${MONTHS[today.getMonth()]} ${today.getDate()}` : "[date]";
  return [
    { style: "APA 7", text: `ToProt. (n.d.). ${name} [Web application]. Retrieved ${apaDate}, from ${url}` },
    { style: "Vancouver", text: `ToProt. ${name} [Internet]. [cited ${vanDate}]. Available from: ${url}` },
  ];
}

export function CiteTool({ name, url, noun = "calculator" }: { name: string; url: string; noun?: "calculator" | "builder" }) {
  const key = useSyncExternalStore(noSubscribe, todayKey, noDateOnServer);
  const [copied, setCopied] = useState<string | null>(null);
  const items = citations(name, url, key ? new Date(key) : null);
  const copy = async (style: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(style);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <section className="mt-12 print:hidden" aria-labelledby="cite-heading">
      <h2 id="cite-heading" className="text-lg font-semibold text-navy">{`Cite this ${noun}`}</h2>
      <p className="mt-1 max-w-2xl text-sm text-navy/75">{`If you used this ${noun} in a protocol, thesis or paper, you can cite it as follows.`}</p>
      <ul className="mt-3 grid grid-cols-1 gap-3">
        {items.map((c) => (
          <li key={c.style} className="flex items-start gap-3 rounded-lg border border-line bg-white p-3">
            <div className="min-w-0 flex-1">
              <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">{c.style}</span>
              <p className="mt-1 break-words text-sm text-navy/85">{c.text}</p>
            </div>
            <button
              type="button"
              onClick={() => copy(c.style, c.text)}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-navy/20 px-2.5 py-1.5 text-xs font-medium text-navy hover:border-cobalt"
              aria-label={`Copy the ${c.style} citation`}
            >
              {copied === c.style ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copied === c.style ? "Copied" : "Copy"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

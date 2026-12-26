"use client";

import { useState } from "react";
import { Copy, Download } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { prosperoText, type ProsperoAnswer } from "@/lib/review/prospero";

const btn = "inline-flex items-center gap-1 rounded border border-navy/25 px-2 py-1 text-xs text-navy hover:border-cobalt";

/** The review protocol's answers to the PROSPERO registration form, each ready to copy into the matching field. */
export function ProsperoAnswers({ answers, missing, title }: { answers: ProsperoAnswer[]; missing: string[]; title: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000); } catch { setCopied(null); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([prosperoText(answers)], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `${title.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "review"}_PROSPERO.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section className="mt-8" aria-labelledby="prospero-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="prospero-heading" className="text-base font-semibold text-navy">PROSPERO registration</h2>
        <Hint label="About these answers">
          Each answer comes from your protocol, under the PROSPERO field it fills. Copy them into the registration form at PROSPERO one by one; the form may word some fields differently. Edit the protocol to change an answer.
        </Hint>
        {answers.length > 0 && <button type="button" className={`${btn} ml-auto`} onClick={download}><Download className="h-3.5 w-3.5" aria-hidden="true" /> All as text</button>}
      </div>
      {answers.length === 0 ? (
        <p className="mt-1 text-sm text-navy/65">Fill in the review question, sources and methods in your protocol and the answers appear here.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {answers.map((a) => (
            <li key={a.field} className="rounded-lg border border-line bg-white p-3">
              <div className="flex items-start gap-2">
                <p className="min-w-0 flex-1 text-sm font-medium text-navy">{a.field}<span className="block text-xs font-normal text-navy/55">From: {a.from}</span></p>
                <button type="button" className={btn} aria-label={`Copy ${a.field}`} onClick={() => void copy(a.field, a.value)}>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" /> {copied === a.field ? "Copied" : "Copy"}
                </button>
              </div>
              <p className="mt-1.5 whitespace-pre-line text-sm text-navy/85">{a.value}</p>
            </li>
          ))}
        </ul>
      )}
      {missing.length > 0 && <p className="mt-2 text-xs text-navy/60">PROSPERO also asks for: {missing.join("; ")}.</p>}
    </section>
  );
}

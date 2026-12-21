"use client";

import { useState } from "react";
import { Hint } from "@/components/ds";
import type { Proposal } from "@/lib/refs/identifiers";
import { addIdentifiers, findMissingIdentifiers } from "./actions";

const btn = "inline-flex items-center gap-1.5 rounded-lg border border-navy/20 bg-white px-3 py-1.5 text-sm text-navy hover:border-cobalt disabled:opacity-50";

/** Proposes missing DOIs and PubMed IDs and saves only the ones ticked (plan PR 33). */
export function IdentifierPanel({ studyId, readOnly, onClose, onSaved }: { studyId: string; readOnly: boolean; onClose: () => void; onSaved: (text: string) => void }) {
  const [state, setState] = useState<"idle" | "looking" | "saving">("idle");
  const [found, setFound] = useState<{ proposals: Proposal[]; checked: number; remaining: number } | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  async function look() {
    setState("looking"); setError(null);
    const r = await findMissingIdentifiers(studyId);
    setState("idle");
    if (r.error) { setError(r.error); return; }
    const proposals = r.proposals ?? [];
    setFound({ proposals, checked: r.checked ?? 0, remaining: r.remaining ?? 0 });
    setTicked(new Set(proposals.map((p) => p.refId)));
  }
  async function save() {
    if (!found) return;
    setState("saving"); setError(null);
    const r = await addIdentifiers(studyId, found.proposals.filter((p) => ticked.has(p.refId)));
    setState("idle");
    if (r.error) { setError(r.error); return; }
    onSaved(`Added identifiers to ${r.saved} reference${r.saved === 1 ? "" : "s"}.${r.skipped ? ` ${r.skipped} skipped because they already had one or another reference uses it.` : ""}`);
  }

  return (
    <section aria-label="Find missing DOIs and PubMed IDs" className="rounded-xl border border-navy/15 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Missing DOIs and PubMed IDs</h3>
        <button type="button" onClick={onClose} className="text-xs text-navy/60 underline">Close</button>
      </div>
      <Hint className="mt-1">References with a DOI get their PubMed ID from the same record, and the other way round. References with neither are matched in Crossref by title, year and first author. Nothing changes until you tick and add, and only empty fields are filled.</Hint>
      {!found && <button type="button" className={`${btn} mt-2`} disabled={state === "looking"} onClick={look}>{state === "looking" ? "Looking up..." : "Look them up"}</button>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {found && (
        <div className="mt-2 space-y-2">
          <p className="text-sm text-navy/70">{found.proposals.length ? `${found.proposals.length} of ${found.checked} checked can be completed.` : `None of the ${found.checked} checked could be matched with confidence.`}{found.remaining ? ` ${found.remaining} more to check: add these, then look again.` : ""}</p>
          {found.proposals.length > 0 && (
            <ul className="max-h-80 divide-y divide-navy/10 overflow-y-auto rounded-lg border border-navy/10">
              {found.proposals.map((p) => (
                <li key={p.refId} className="p-2 text-sm">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={ticked.has(p.refId)} disabled={readOnly} onChange={(e) => setTicked((s) => { const n = new Set(s); if (e.target.checked) n.add(p.refId); else n.delete(p.refId); return n; })} />
                    <span className="min-w-0">
                      <span className="block font-medium text-navy">{p.title}</span>
                      <span className="block break-all text-xs text-navy/70">{p.doi && <>DOI {p.doi}</>}{p.doi && p.pmid && " · "}{p.pmid && <>PMID {p.pmid}</>}</span>
                      <span className="block text-xs text-navy/55">{p.basis === "identifier" ? "From the same record" : "Matched by title, year and first author: check it"}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {!readOnly && found.proposals.length > 0 && <button type="button" className={btn} disabled={state === "saving" || !ticked.size} onClick={save}>{state === "saving" ? "Adding..." : `Add ${ticked.size} ticked`}</button>}
          {readOnly && <p className="text-xs text-navy/60">Adding identifiers needs editor access to this project.</p>}
        </div>
      )}
    </section>
  );
}

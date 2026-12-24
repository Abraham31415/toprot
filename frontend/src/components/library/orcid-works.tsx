"use client";

import { useState, useTransition } from "react";
import { Hint } from "@/components/ds";
import { addOrcidWorksToProject, loadOrcidWorks } from "@/lib/orcid/works-actions";
import { savePdfFromDoi } from "@/app/library/actions";
import type { PublicWork } from "@/lib/orcid/public";

const field = "w-full rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const btn = "shrink-0 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-sm text-navy disabled:opacity-50";

/**
 * "Import my publications": lists the researcher's public works from ORCID, then adds the ticked ones to a project's references
 * (fetched again from Crossref, OpenAlex or PubMed) or saves their free PDFs to the library.
 */
export function OrcidWorks({ linkedOrcid, studies }: { linkedOrcid: string | null; studies: { id: string; title: string }[] }) {
  const [typed, setTyped] = useState("");
  const [works, setWorks] = useState<PublicWork[] | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [study, setStudy] = useState(studies[0]?.id ?? "");
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const usable = (w: PublicWork) => !!(w.doi || w.pmid);
  const load = () => start(async () => {
    setNote(null);
    const r = await loadOrcidWorks(linkedOrcid ? undefined : typed);
    if (!r.works) { setNote({ kind: "error", text: r.error ?? "ORCID could not be read." }); return; }
    setWorks(r.works);
    setTicked(new Set(r.works.filter(usable).map((w) => w.putCode)));
    if (!r.works.length) setNote({ kind: "error", text: "This ORCID record lists no public works." });
  });
  const chosen = (works ?? []).filter((w) => ticked.has(w.putCode));
  const toProject = () => start(async () => {
    setNote(null);
    const r = await addOrcidWorksToProject(study, chosen.map((w) => ({ doi: w.doi, pmid: w.pmid })));
    if (r.error && !r.saved) { setNote({ kind: "error", text: r.error }); return; }
    const parts = [`${r.saved ?? 0} added to the project's references`];
    if (r.skipped) parts.push(`${r.skipped} already there`);
    if (r.failed) parts.push(`${r.failed} could not be found in Crossref, OpenAlex or PubMed`);
    setNote({ kind: r.error ? "error" : "ok", text: `${parts.join(", ")}.${r.error ? ` ${r.error}` : ""}` });
  });
  const pdfs = () => start(async () => {
    setNote(null);
    const list = chosen.filter((w) => w.doi);
    let saved = 0, none = 0, other = 0;
    for (let i = 0; i < list.length; i++) {
      setProgress(`Looking for free PDFs: ${i + 1} of ${list.length}`);
      const r = await savePdfFromDoi(list[i].doi!);
      if (r.ok) saved++;
      else if (/No free copy|web page, not a PDF/.test(r.error)) none++;
      else if (r.duplicateOf) other++;
      else { other++; if (/limit|full|plan/i.test(r.error)) { setNote({ kind: "error", text: r.error }); break; } }
    }
    setProgress(null);
    setNote((n) => n ?? { kind: "ok", text: `${saved} PDF${saved === 1 ? "" : "s"} saved to your library. ${none ? `${none} had no free PDF. ` : ""}${other ? `${other} were already here or could not be saved.` : ""}`.trim() });
  });

  return (
    <details className="group rounded-md border border-line bg-white p-3">
      <summary className="cursor-pointer list-none text-sm font-semibold text-navy [&::-webkit-details-marker]:hidden">Import my publications from ORCID</summary>
      <div className="mt-3 flex flex-col gap-3">
        {!works && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            {linkedOrcid ? <p className="break-all text-sm text-navy/70">Your linked iD: {linkedOrcid}</p> : (
              <div className="min-w-0 flex-1">
                <label htmlFor="orcid-works-id" className="block text-xs text-navy/70">Your ORCID iD</label>
                <input id="orcid-works-id" className={field} autoComplete="off" autoCapitalize="none" placeholder="0000-0000-0000-0000" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </div>
            )}
            <button type="button" className={btn} disabled={pending || (!linkedOrcid && !typed.trim())} onClick={load}>{pending ? "Reading ORCID..." : "Show my works"}</button>
          </div>
        )}
        <Hint><p>ToProt reads the works you made public on orcid.org. Works with a DOI or PubMed ID can be added to a project&apos;s references, fetched again from Crossref, OpenAlex or PubMed so the details are complete. Free PDFs are found through Unpaywall. Nothing is written to your ORCID record.</p></Hint>
        {works && works.length > 0 && (
          <>
            <div className="flex items-center justify-between gap-2 text-xs text-navy/70">
              <span>{chosen.length} of {works.length} ticked</span>
              <span className="flex gap-3">
                <button type="button" className="underline" onClick={() => setTicked(new Set(works.filter(usable).map((w) => w.putCode)))}>Tick all</button>
                <button type="button" className="underline" onClick={() => setTicked(new Set())}>Clear</button>
              </span>
            </div>
            <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-md border border-line">
              {works.map((w) => (
                <li key={w.putCode} className="px-3 py-2">
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" className="mt-1" disabled={!usable(w)} checked={ticked.has(w.putCode)}
                      onChange={(e) => setTicked((t) => { const n = new Set(t); if (e.target.checked) n.add(w.putCode); else n.delete(w.putCode); return n; })} />
                    <span className="min-w-0">
                      <span className="block break-words font-medium text-navy">{w.title}</span>
                      <span className="block break-all text-xs text-navy/60">{[w.journal, w.year, w.doi ? `doi:${w.doi}` : w.pmid ? `PMID ${w.pmid}` : "No DOI or PubMed ID, add it by hand"].filter(Boolean).join(" · ")}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              {studies.length > 0 && (
                <div className="min-w-0 flex-1">
                  <label htmlFor="orcid-works-study" className="block text-xs text-navy/70">Project</label>
                  <select id="orcid-works-study" className={field} value={study} onChange={(e) => setStudy(e.target.value)}>
                    {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                  </select>
                </div>
              )}
              {studies.length > 0 && <button type="button" className={btn} disabled={pending || !chosen.length || !study} onClick={toProject}>Add to references</button>}
              <button type="button" className={btn} disabled={pending || !chosen.some((w) => w.doi)} onClick={pdfs}>Save free PDFs</button>
            </div>
          </>
        )}
        {progress && <p role="status" className="text-sm text-navy/70">{progress}</p>}
        {note && <p role={note.kind === "error" ? "alert" : "status"} className={`text-sm ${note.kind === "error" ? "text-danger-ink" : "text-navy/70"}`}>{note.text}</p>}
      </div>
    </details>
  );
}

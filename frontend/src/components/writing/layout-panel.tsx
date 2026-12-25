"use client";

import { useState, useTransition } from "react";
import { Hint } from "@/components/ds";
import { DEFAULT_LAYOUT, FONTS, MAX_CO_AUTHORS, cleanLayout, type CoAuthor, type Layout, type TitlePage } from "@/lib/writing/layout";
import { normalizeOrcid } from "@/lib/orcid/orcid";
import { lookupOrcidPerson } from "@/lib/orcid/lookup";
import type { PublicPerson } from "@/lib/orcid/public";

const field = "w-full rounded-md border border-navy/25 bg-white px-2 py-1 text-sm text-navy focus:border-cobalt focus:outline-none";
const KEY = (id: string) => `toprot:layout:${id}`;

/** The layout last used for this manuscript in this browser. Falls back to the default if storage is unavailable. */
export function loadLayout(manuscriptId: string): Layout {
  try { const raw = typeof window !== "undefined" ? window.localStorage.getItem(KEY(manuscriptId)) : null; return raw ? cleanLayout(JSON.parse(raw)) : DEFAULT_LAYOUT; }
  catch { return DEFAULT_LAYOUT; }
}
export function saveLayout(manuscriptId: string, l: Layout) {
  try { window.localStorage.setItem(KEY(manuscriptId), JSON.stringify(l)); } catch { /* storage unavailable: the setting lasts for this visit */ }
}

/** Font, spacing, margins, title page and table of contents for the Word and PDF exports. Remembered in this browser. */
export function LayoutPanel({ manuscriptId, layout, setLayout, onClose, myOrcid = null }: { manuscriptId: string; layout: Layout; setLayout: (l: Layout) => void; onClose: () => void; myOrcid?: string | null }) {
  const set = (patch: Partial<Layout>) => { const next = { ...layout, ...patch }; setLayout(next); saveLayout(manuscriptId, next); };
  const tp = layout.titlePage;
  const setTp = (patch: Partial<TitlePage>) => set({ titlePage: { ...(tp ?? {}), ...patch } });
  return (
    <section aria-label="Page layout for export" className="mt-3 rounded-md border border-line bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-navy">Page layout for Word and PDF</h2>
        <button type="button" onClick={onClose} className="text-xs text-navy/60 underline">Close</button>
      </div>
      <p className="mt-0.5 text-xs text-navy/60">Check your university&apos;s or journal&apos;s formatting rules. These settings are remembered in this browser.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <div><label htmlFor="ly-font" className="block text-xs text-navy/70">Font</label><select id="ly-font" className={field} value={layout.font} onChange={(e) => set({ font: e.target.value as Layout["font"] })}>{FONTS.map((f) => <option key={f}>{f}</option>)}</select></div>
        <div><label htmlFor="ly-size" className="block text-xs text-navy/70">Size</label><select id="ly-size" className={field} value={layout.size} onChange={(e) => set({ size: Number(e.target.value) as Layout["size"] })}><option value={11}>11 pt</option><option value={12}>12 pt</option></select></div>
        <div><label htmlFor="ly-spacing" className="block text-xs text-navy/70">Line spacing</label><select id="ly-spacing" className={field} value={layout.lineSpacing} onChange={(e) => set({ lineSpacing: Number(e.target.value) as Layout["lineSpacing"] })}><option value={1}>Single</option><option value={1.5}>1.5 lines</option><option value={2}>Double</option></select></div>
        <div><label htmlFor="ly-margins" className="block text-xs text-navy/70">Margins</label><select id="ly-margins" className={field} value={layout.margins} onChange={(e) => set({ margins: e.target.value as Layout["margins"] })}><option value="default">Standard (2.5 cm top and bottom, 2.2 cm sides)</option><option value="normal">2.54 cm all round</option><option value="binding">3.81 cm left for binding, 2.54 cm elsewhere</option></select></div>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-navy">
        <label className="flex items-center gap-2"><input type="checkbox" checked={layout.justify} onChange={(e) => set({ justify: e.target.checked })} /> Justify paragraphs</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={layout.toc} onChange={(e) => set({ toc: e.target.checked })} /> Table of contents (Word only; Word asks to update it when the file opens)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!layout.lot} onChange={(e) => set({ lot: e.target.checked })} /> List of tables (Word only)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!layout.lof} onChange={(e) => set({ lof: e.target.checked })} /> List of figures (Word only)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!tp} onChange={(e) => set({ titlePage: e.target.checked ? (tp ?? {}) : null })} /> Title page</label>
      </div>
      {tp && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="ly-author" className="block text-xs text-navy/70">Your name</label><input id="ly-author" className={field} maxLength={200} value={tp.author ?? ""} onChange={(e) => setTp({ author: e.target.value })} /></div>
          <div><label htmlFor="ly-reg" className="block text-xs text-navy/70">Registration number</label><input id="ly-reg" className={field} maxLength={80} placeholder="For a student's thesis or proposal" value={tp.registration ?? ""} onChange={(e) => setTp({ registration: e.target.value })} /></div>
          <div><label htmlFor="ly-aff" className="block text-xs text-navy/70">Your affiliation</label><input id="ly-aff" className={field} maxLength={300} placeholder="Department, institution" value={tp.affiliation ?? ""} onChange={(e) => setTp({ affiliation: e.target.value })} /></div>
          <div className="sm:col-span-2">
            <OrcidField id="ly-orcid" label="Your ORCID iD" value={tp.orcid} suggested={myOrcid}
              onChange={(orcid) => setTp({ orcid })}
              onFill={(p) => setTp({ orcid: p.orcid, ...(p.name ? { author: p.name } : {}), ...(p.affiliation ? { affiliation: p.affiliation } : {}) })} />
          </div>
          <CoAuthors list={tp.coAuthors ?? []} onChange={(coAuthors) => setTp({ coAuthors })} />
          <div><label htmlFor="ly-date" className="block text-xs text-navy/70">Date</label><input id="ly-date" className={field} maxLength={60} placeholder="e.g. December 2026" value={tp.date ?? ""} onChange={(e) => setTp({ date: e.target.value })} /></div>
          <div className="sm:col-span-2"><label htmlFor="ly-statement" className="block text-xs text-navy/70">Submission statement</label><textarea id="ly-statement" rows={2} className={field} maxLength={500} placeholder="As your university words it, e.g. A dissertation submitted in partial fulfilment of the requirements for the award of ..." value={tp.statement ?? ""} onChange={(e) => setTp({ statement: e.target.value })} /></div>
          <div><label htmlFor="ly-sup" className="block text-xs text-navy/70">Supervisors (one line each)</label><textarea id="ly-sup" rows={3} className={field} maxLength={800} value={tp.supervisors ?? ""} onChange={(e) => setTp({ supervisors: e.target.value })} /></div>
          <div><label htmlFor="ly-inst" className="block text-xs text-navy/70">Institution (one line each)</label><textarea id="ly-inst" rows={3} className={field} maxLength={600} value={tp.institution ?? ""} onChange={(e) => setTp({ institution: e.target.value })} /></div>
        </div>
      )}
      <button type="button" onClick={() => set(DEFAULT_LAYOUT)} className="mt-3 text-xs text-navy/60 underline">Reset to the standard layout</button>
    </section>
  );
}

/** An ORCID iD box with "Fill from ORCID": copies the public name and current employer from orcid.org, to edit afterwards. */
function OrcidField({ id, label, value, suggested = null, onChange, onFill }: {
  id: string; label: string; value?: string; suggested?: string | null; onChange: (orcid: string | undefined) => void; onFill: (p: PublicPerson) => void;
}) {
  const [text, setText] = useState(value ?? "");
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fill = (raw: string) => start(async () => {
    setNote(null);
    const r = await lookupOrcidPerson(raw);
    if (!r.person) { setNote(r.error ?? "ORCID could not be read."); return; }
    setText(r.person.orcid);
    onFill(r.person);
    if (!r.person.name && !r.person.affiliation) setNote("This ORCID record shows no public name or employer, so only the iD was added.");
  });
  return (
    <div>
      <label htmlFor={id} className="block text-xs text-navy/70">{label}</label>
      <div className="flex gap-2">
        <input id={id} className={field} inputMode="text" autoComplete="off" placeholder="0000-0000-0000-0000" value={text}
          onChange={(e) => { setText(e.target.value); onChange(normalizeOrcid(e.target.value) ?? undefined); }} />
        <button type="button" disabled={pending || !normalizeOrcid(text)} onClick={() => fill(text)} className="shrink-0 rounded-md border border-navy/25 px-2 text-xs text-navy disabled:opacity-50">{pending ? "Reading..." : "Fill from ORCID"}</button>
      </div>
      {suggested && !text && <button type="button" onClick={() => { setText(suggested); fill(suggested); }} className="mt-1 text-xs text-cobalt underline">Use my linked iD</button>}
      {text && !normalizeOrcid(text) && <p className="mt-1 text-xs text-danger-ink">Not a valid ORCID iD yet.</p>}
      {note && <p role="status" className="mt-1 text-xs text-navy/70">{note}</p>}
    </div>
  );
}

/** Other authors for the title page. Adding by ORCID iD fills each name and affiliation from orcid.org, which avoids mix-ups. */
function CoAuthors({ list, onChange }: { list: CoAuthor[]; onChange: (l: CoAuthor[]) => void }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (i: number, patch: Partial<CoAuthor>) => onChange(list.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const move = (i: number, d: -1 | 1) => { const l = [...list]; [l[i], l[i + d]] = [l[i + d], l[i]]; onChange(l); };
  const full = list.length >= MAX_CO_AUTHORS;
  const add = () => start(async () => {
    setNote(null);
    const orcid = normalizeOrcid(text);
    if (!orcid) { setNote("That is not a valid ORCID iD."); return; }
    if (list.some((a) => a.orcid === orcid)) { setNote("That person is already listed."); return; }
    const r = await lookupOrcidPerson(orcid);
    if (!r.person) { setNote(r.error ?? "ORCID could not be read."); return; }
    onChange([...list, { name: r.person.name ?? "", orcid, ...(r.person.affiliation ? { affiliation: r.person.affiliation } : {}) }]);
    setText("");
    if (!r.person.name) setNote("This ORCID record shows no public name. Type it in.");
  });
  return (
    <div className="sm:col-span-2">
      <div className="flex items-center gap-2"><p className="text-xs text-navy/70">Co-authors</p><Hint compact label="About co-authors"><p>Add each co-author by ORCID iD and ToProt fills their name and current employer from their public ORCID record. Edit anything after. They are listed under your name, in this order, with their iD.</p></Hint></div>
      {list.length > 0 && (
        <ol className="mt-1 flex flex-col gap-2">
          {list.map((a, i) => (
            <li key={`${a.orcid ?? "typed"}-${i}`} className="rounded-md border border-line p-2">
              <div className="grid gap-2 sm:grid-cols-2">
                <input aria-label={`Co-author ${i + 1} name`} className={field} maxLength={200} placeholder="Name" value={a.name} onChange={(e) => set(i, { name: e.target.value })} />
                <input aria-label={`Co-author ${i + 1} affiliation`} className={field} maxLength={300} placeholder="Affiliation" value={a.affiliation ?? ""} onChange={(e) => set(i, { affiliation: e.target.value || undefined })} />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-navy/60">
                <span className="break-all">{a.orcid ? `ORCID iD ${a.orcid}` : "No ORCID iD"}</span>
                {i > 0 && <button type="button" onClick={() => move(i, -1)} className="underline">Move up</button>}
                {i < list.length - 1 && <button type="button" onClick={() => move(i, 1)} className="underline">Move down</button>}
                <button type="button" onClick={() => onChange(list.filter((_, j) => j !== i))} className="underline">Remove</button>
              </div>
            </li>
          ))}
        </ol>
      )}
      {!full && (
        <div className="mt-2 flex gap-2">
          <input aria-label="Co-author ORCID iD" className={field} autoComplete="off" placeholder="Co-author's ORCID iD" value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          <button type="button" disabled={pending || !text.trim()} onClick={add} className="shrink-0 rounded-md border border-navy/25 px-2 text-xs text-navy disabled:opacity-50">{pending ? "Reading..." : "Add"}</button>
        </div>
      )}
      {!full && <button type="button" onClick={() => onChange([...list, { name: "" }])} className="mt-1 text-xs text-navy/60 underline">Add one without an iD</button>}
      {note && <p role="status" className="mt-1 text-xs text-navy/70">{note}</p>}
    </div>
  );
}

"use client";

import { DEFAULT_LAYOUT, FONTS, cleanLayout, type Layout, type TitlePage } from "@/lib/writing/layout";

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
        <label className="flex items-center gap-2"><input type="checkbox" checked={!!tp} onChange={(e) => set({ titlePage: e.target.checked ? (tp ?? {}) : null })} /> Title page</label>
      </div>
      {tp && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><label htmlFor="ly-author" className="block text-xs text-navy/70">Your name</label><input id="ly-author" className={field} maxLength={200} value={tp.author ?? ""} onChange={(e) => setTp({ author: e.target.value })} /></div>
          {myOrcid && <label className="flex items-center gap-2 text-sm text-navy sm:col-span-2"><input type="checkbox" checked={tp.orcid === myOrcid} onChange={(e) => setTp({ orcid: e.target.checked ? myOrcid : undefined })} /> Show my ORCID iD under my name</label>}
          <div><label htmlFor="ly-date" className="block text-xs text-navy/70">Date</label><input id="ly-date" className={field} maxLength={60} placeholder="e.g. December 2026" value={tp.date ?? ""} onChange={(e) => setTp({ date: e.target.value })} /></div>
          <div className="sm:col-span-2"><label htmlFor="ly-statement" className="block text-xs text-navy/70">Submission statement</label><textarea id="ly-statement" rows={2} className={field} maxLength={500} placeholder="As your university words it, e.g. A dissertation submitted in partial fulfilment of the requirements for the award of ..." value={tp.statement ?? ""} onChange={(e) => setTp({ statement: e.target.value })} /></div>
          <div><label htmlFor="ly-sup" className="block text-xs text-navy/70">Supervisors</label><input id="ly-sup" className={field} maxLength={500} value={tp.supervisors ?? ""} onChange={(e) => setTp({ supervisors: e.target.value })} /></div>
          <div><label htmlFor="ly-inst" className="block text-xs text-navy/70">Institution</label><input id="ly-inst" className={field} maxLength={300} value={tp.institution ?? ""} onChange={(e) => setTp({ institution: e.target.value })} /></div>
        </div>
      )}
      <button type="button" onClick={() => set(DEFAULT_LAYOUT)} className="mt-3 text-xs text-navy/60 underline">Reset to the standard layout</button>
    </section>
  );
}

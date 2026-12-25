"use client";

import { useEffect, useState } from "react";
import { CustomJournalSchema, splitList, type CustomJournal } from "@/lib/writing/custom-journal";
import { Hint } from "@/components/ds/hint";

// The details of a journal that is not in ToProt's list, typed in from its instructions for authors. Choosing the journal from the
// official citation style list fills its name and citation style. Every limit is optional: an empty box means "not set".

const field = "mt-0.5 w-full min-w-0 rounded-md border border-navy/25 bg-white px-2 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const label = "block text-[11px] font-medium text-navy";

type Hit = { id: string; title: string };

const toNum = (s: string): number | null => { const t = s.trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? Math.round(n) : NaN; };
const show = (n: number | null) => (n === null ? "" : String(n));

export function CustomJournalForm({ initial, articleLabel, busy, onSave, onCancel }: {
  initial: CustomJournal;
  /** The manuscript's article type, in words ("a case report"), so the limits typed in are the ones for that type. */
  articleLabel: string;
  busy: boolean;
  onSave: (c: CustomJournal) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [styleId, setStyleId] = useState<string | null>(initial.styleId);
  const [styleTitle, setStyleTitle] = useState<string | null>(initial.styleId ? initial.name : null);
  const [url, setUrl] = useState(initial.url ?? "");
  const [nums, setNums] = useState({
    abstractWords: show(initial.abstractWords), words: show(initial.words), references: show(initial.references), displays: show(initial.displays),
    keywordsMin: show(initial.keywordsMin), keywordsMax: show(initial.keywordsMax), titleChars: show(initial.titleChars),
  });
  const [headings, setHeadings] = useState(initial.abstractHeadings.join(", "));
  const [sections, setSections] = useState(initial.sections.join("\n"));
  const [hits, setHits] = useState<Hit[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Suggest journals from the official style list while the name is typed, unless a style has been picked for this name.
  const q = name.trim();
  const searching = q.length >= 3 && styleTitle !== name;
  useEffect(() => {
    if (!searching) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/csl/styles?q=${encodeURIComponent(q)}`, { signal: ctl.signal }).then((r) => r.json()).then((d) => setHits((d.styles ?? []).slice(0, 6))).catch(() => {});
    }, 250);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, searching]);
  const shownHits = searching ? hits : [];

  const save = () => {
    const n = Object.fromEntries(Object.entries(nums).map(([k, v]) => [k, toNum(v)])) as Record<keyof typeof nums, number | null>;
    if (Object.values(n).some((v) => Number.isNaN(v))) { setError("Use whole numbers in the limit boxes, or leave a box empty."); return; }
    const r = CustomJournalSchema.safeParse({
      name: name.trim(), styleId: styleTitle === name ? styleId : null, url: url.trim() || null,
      abstractHeadings: splitList(headings, "comma"), sections: splitList(sections, "line"), ...n,
    });
    if (!r.success) { setError(r.error.issues[0]?.message ?? "Check the details."); return; }
    setError(null);
    onSave(r.data);
  };

  const num = (key: keyof typeof nums, text: string, id: string) => (
    <div>
      <label htmlFor={id} className={label}>{text}</label>
      <input id={id} inputMode="numeric" value={nums[key]} onChange={(e) => setNums((s) => ({ ...s, [key]: e.target.value }))} className={field} />
    </div>
  );

  return (
    <div className="mt-2 space-y-2 rounded-md border border-line p-2.5">
      <Hint label="How to fill this in">
        Open the journal&apos;s instructions for authors and copy the limits they give for {articleLabel}. Leave a box empty when the instructions
        don&apos;t set that limit. Pick the journal from the suggestions to use its citation style.
      </Hint>
      <div className="relative">
        <label htmlFor="cj-name" className={label}>Journal</label>
        <input id="cj-name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className={field} autoComplete="off" />
        {shownHits.length > 0 && (
          <ul className="mt-1 max-h-48 overflow-y-auto rounded-md border border-line bg-white text-xs">
            {shownHits.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => { setName(h.title); setStyleId(h.id); setStyleTitle(h.title); setHits([]); }}
                  className="w-full px-2 py-1.5 text-left text-navy hover:bg-cobalt/10">{h.title}</button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-0.5 text-[11px] text-navy/55">{styleTitle === name && styleId ? "Its citation style will be used." : "Not from the style list: the citation style stays as it is."}</p>
      </div>
      <div>
        <label htmlFor="cj-url" className={label}>Instructions for authors (link, optional)</label>
        <input id="cj-url" value={url} maxLength={500} placeholder="https://" onChange={(e) => setUrl(e.target.value)} className={field} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {num("titleChars", "Title (characters)", "cj-title")}
        {num("abstractWords", "Abstract (words)", "cj-abs")}
        {num("words", "Main text (words)", "cj-words")}
        {num("references", "References", "cj-refs")}
        {num("displays", "Tables and figures", "cj-displays")}
        <div className="grid grid-cols-2 gap-1">
          {num("keywordsMin", "Keywords, fewest", "cj-kwmin")}
          {num("keywordsMax", "most", "cj-kwmax")}
        </div>
      </div>
      <div>
        <label htmlFor="cj-headings" className={label}>Abstract headings, separated by commas (optional)</label>
        <input id="cj-headings" value={headings} placeholder="Background, Methods, Results, Conclusions" onChange={(e) => setHeadings(e.target.value)} className={field} />
      </div>
      <div>
        <label htmlFor="cj-sections" className={label}>Other sections the journal asks for, one per line (optional)</label>
        <textarea id="cj-sections" value={sections} rows={3} placeholder={"Data availability statement\nKey messages"} onChange={(e) => setSections(e.target.value)} className={field} />
      </div>
      {error && <p role="alert" className="rounded bg-red-50 px-2 py-1.5 text-xs text-red-800">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy} className="rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60">{busy ? "Saving..." : "Save journal"}</button>
        {onCancel && <button type="button" onClick={onCancel} disabled={busy} className="rounded-md border border-navy/25 px-3 py-1.5 text-xs text-navy">Cancel</button>}
      </div>
    </div>
  );
}

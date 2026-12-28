"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Download, Plus, Trash2 } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { toCsv } from "@/lib/builders/instruments";
import { addTemplate, expandFields, extractionCsvRows, FIELD_TYPES, filledCount, keyFor, TEMPLATES, type ExtractionField, type ExtractionValues, type FieldType, type ReviewOutcome } from "@/lib/review/extraction";
import { agreedStart, differences } from "@/lib/review/agree";
import type { IncludedStudy } from "@/lib/review/included";
import { extractionToDataset, saveExtraction, saveExtractionForm, setDualExtraction, setExtractionChecked } from "./actions";
import { MeanSdHelper } from "./mean-sd-helper";
import { proposeExtraction, type ExtractionFillResponse } from "./ai-actions";
import { AiButton, AiError, AiLabel } from "@/components/ai";

export type StudyRecord = IncludedStudy & {
  /** The agreed record, which analyses use. */
  values: ExtractionValues; saved: boolean; extractedBy: string | null; checkedBy: string | null;
  /** With two extractors: the signed-in person's own copy, and the others' (values hidden until the person has saved their own). */
  own?: ExtractionValues | null; others?: { reviewerId: string; values: ExtractionValues | null }[];
};

const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 bg-white px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";
const primary = "rounded-md bg-cobalt px-4 py-1.5 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50";
const field = "w-full rounded-md border border-navy/25 bg-white px-2.5 py-1.5 text-sm text-navy focus:border-cobalt focus:outline-none";
const fileSafe = (t: string) => t.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").slice(0, 60) || "review";

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ExtractionWorkspace({ studyId, studyTitle, canWrite, userId, initialFields, initialOutcomes = [], records: initialRecords, names, datasetId: initialDataset, dual: initialDual = false, perReviewer = false }: {
  studyId: string; studyTitle: string; canWrite: boolean; userId: string; initialFields: ExtractionField[]; initialOutcomes?: ReviewOutcome[]; records: StudyRecord[];
  names: Record<string, string>; datasetId: string | null; dual?: boolean; perReviewer?: boolean;
}) {
  const [savedFields, setSavedFields] = useState(initialFields);
  const [outcomes, setOutcomes] = useState(initialOutcomes);
  const [dual, setDual] = useState(initialDual);
  const [records, setRecords] = useState(initialRecords);
  const [tab, setTab] = useState<"form" | "studies">(initialFields.length ? "studies" : "form");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [datasetId, setDatasetId] = useState(initialDataset);
  const [pending, start] = useTransition();
  const extracted = records.filter((r) => r.saved).length;

  const exportCsv = () => {
    const { header, rows } = extractionCsvRows(savedFields, records.filter((r) => r.saved).map((r) => ({ label: r.label, year: r.year, values: r.values })), outcomes);
    download(`${fileSafe(studyTitle)}_extraction.csv`, new Blob([toCsv(header, rows)], { type: "text/csv;charset=utf-8" }));
  };
  const send = () => start(async () => {
    const r = await extractionToDataset(studyId);
    if (!r.ok) { setMessage({ ok: false, text: r.error }); return; }
    setDatasetId(r.datasetId);
    setMessage({ ok: true, text: `Sent ${r.rows} stud${r.rows === 1 ? "y" : "ies"} to Data Studio as a new version of the dataset "Review extraction".` });
  });
  const toggleDual = (on: boolean) => start(async () => {
    setDual(on);
    const r = await setDualExtraction(studyId, on);
    if (!r.ok) { setDual(!on); setMessage({ ok: false, text: r.error }); }
  });

  return (
    <div className="mt-6">
      <div role="tablist" aria-label="Extraction steps" className="flex flex-wrap gap-2">
        {([["form", `1. Form (${savedFields.length} field${savedFields.length === 1 ? "" : "s"})`], ["studies", `2. Included studies (${extracted} of ${records.length})`]] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-md border px-4 py-2 text-sm font-medium ${tab === k ? "border-cobalt bg-cobalt text-white" : "border-navy/25 bg-white text-navy hover:border-cobalt"}`}>{l}</button>
        ))}
      </div>
      {message && <p role={message.ok ? "status" : "alert"} className={`mt-3 rounded-md px-3 py-2 text-sm ${message.ok ? "bg-soft text-navy" : "border border-red-200 bg-red-50 text-red-800"}`}>
        {message.text}{message.ok && datasetId && <> <Link href={`/studies/${studyId}/data/${datasetId}`} className="font-medium text-cobalt underline">Open in Data Studio</Link></>}
      </p>}
      {!canWrite && <p className="mt-3 text-sm text-navy/60">You can read this extraction. Only the project owner and editors can change it.</p>}

      {tab === "form"
        ? <FormBuilder studyId={studyId} canWrite={canWrite} saved={savedFields} savedOutcomes={outcomes} perReviewer={perReviewer}
            onSaved={(f, o) => { setSavedFields(f); setOutcomes(o); setMessage({ ok: true, text: "Form saved." }); }} onError={(t) => setMessage({ ok: false, text: t })} />
        : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className={btn} disabled={!extracted || !savedFields.length} onClick={exportCsv}><Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV</button>
              {canWrite && <button type="button" className={btn} disabled={pending || !extracted || !savedFields.length} onClick={send}>{pending ? "Sending..." : "Send to Data Studio"}</button>}
              {datasetId && <Link href={`/studies/${studyId}/data/${datasetId}`} className="text-xs font-medium text-cobalt underline">Open the dataset</Link>}
              {perReviewer && (
                <label className="inline-flex items-center gap-2 text-sm text-navy">
                  <input type="checkbox" checked={dual} disabled={!canWrite || pending} onChange={(e) => toggleDual(e.target.checked)} />
                  Two people extract each study
                </label>
              )}
              <Hint label="Using the data for a meta-analysis" compact>
                <p>Send to Data Studio makes a dataset with one row per included study (per study and outcome when the form lists outcomes), or a new version of it each time. Then choose Meta-analysis there; with several outcomes, analyse one outcome at a time.</p>
                <p>With the two-group templates the columns are already named e1, n1, e2, n2 (counts) or m1, sd1, n1, m2, sd2, n2 (means). With the effect template, yi and se_yi are worked out from each estimate and its 95% CI: choose effect estimates with standard errors, and tick log scale for ratios. With the prevalence template, choose cases out of a total.</p>
              </Hint>
            </div>
            {dual && <Hint label="How two extractors work" className="mt-2">
              <p>Each person saves their own extraction. You see the other&apos;s values only after saving yours, so the two stay independent.</p>
              <p>Once two people have extracted a study, Agreed data shows every value where they differ. Pick the right one, check the paper where needed, and save. Only the agreed data go to Data Studio. The same applies on the Risk of bias page.</p>
            </Hint>}
            <Studies studyId={studyId} canWrite={canWrite} userId={userId} fields={expandFields(savedFields, outcomes)} records={records} setRecords={setRecords} names={names} dual={dual}
              onError={(t) => setMessage({ ok: false, text: t })} onGoToForm={() => setTab("form")} />
          </>
        )}
    </div>
  );
}

// ---- Form builder ----

function FormBuilder({ studyId, canWrite, saved, savedOutcomes, perReviewer, onSaved, onError }: {
  studyId: string; canWrite: boolean; saved: ExtractionField[]; savedOutcomes: ReviewOutcome[]; perReviewer: boolean;
  onSaved: (f: ExtractionField[], o: ReviewOutcome[]) => void; onError: (t: string) => void;
}) {
  const [fields, setFields] = useState(saved);
  const [outcomes, setOutcomes] = useState(savedOutcomes);
  const [template, setTemplate] = useState(TEMPLATES[0].id);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(fields) !== JSON.stringify(saved) || JSON.stringify(outcomes) !== JSON.stringify(savedOutcomes);
  const set = (i: number, patch: Partial<ExtractionField>) => setFields((fs) => fs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) => setFields((fs) => { const n = [...fs]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n; });
  const add = () => setFields((fs) => [...fs, { key: keyFor(`Field ${fs.length + 1}`, fs.map((x) => x.key)), label: `Field ${fs.length + 1}`, type: "text" }]);
  const save = () => start(async () => { const r = await saveExtractionForm(studyId, fields, outcomes); if (r.ok) { setFields(r.fields); setOutcomes(r.outcomes); onSaved(r.fields, r.outcomes); } else onError(r.error); });

  return (
    <section className="mt-4">
      {canWrite && (
        <div className="flex flex-wrap items-end gap-2 rounded-md border border-line bg-white p-3">
          <div className="min-w-0 flex-1 sm:flex-none"><label htmlFor="ex-template" className="block text-xs text-navy/70">Template</label>
            <select id="ex-template" className={field} value={template} onChange={(e) => setTemplate(e.target.value)}>
              {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select></div>
          <button type="button" className={btn} onClick={() => setFields((fs) => addTemplate(fs, template).fields)}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add its fields</button>
          <button type="button" className={btn} onClick={add}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a field</button>
          <Hint label="About templates" className="w-full">
            {TEMPLATES.map((t) => <p key={t.id}><span className="font-medium">{t.name}:</span> {t.use}</p>)}
            <p>Fields already on the form are not added twice. Change or remove any field after adding it.</p>
          </Hint>
        </div>
      )}
      {perReviewer && (
        <div className="mt-3 rounded-md border border-line bg-white p-3">
          <p className="text-sm font-medium text-navy">Outcomes</p>
          <Hint label="Several outcomes per study" className="mt-1">List each outcome (with its time point) you extract results for. Fields ticked &quot;Once per outcome&quot; are then filled for each outcome, so a study can give results for several. With no outcomes listed, every field is filled once per study.</Hint>
          <ul className="mt-2 space-y-1.5">
            {outcomes.map((o, i) => (
              <li key={o.id || i} className="flex items-center gap-2">
                <label htmlFor={`oc-${i}`} className="sr-only">Outcome {i + 1}</label>
                <input id={`oc-${i}`} className={field} maxLength={120} disabled={!canWrite} value={o.name} onChange={(e) => setOutcomes((os) => os.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                {canWrite && <button type="button" className={btn} aria-label={`Remove outcome ${o.name || i + 1}`} onClick={() => setOutcomes((os) => os.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>}
              </li>
            ))}
          </ul>
          {canWrite && <button type="button" className={`${btn} mt-2`} onClick={() => setOutcomes((os) => [...os, { id: "", name: "" }])}><Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add an outcome</button>}
        </div>
      )}
      {fields.length === 0 ? (
        <p className="mt-4 rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">No fields yet. Add a template, or add your own fields.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {fields.map((x, i) => (
            <li key={`${i}-${x.key}`} className="rounded-md border border-line bg-white p-3">
              <fieldset disabled={!canWrite} className="grid gap-2 sm:grid-cols-[1fr_10rem_10rem]">
                <div><label htmlFor={`f-label-${i}`} className="block text-xs text-navy/70">Field</label>
                  <input id={`f-label-${i}`} className={field} maxLength={200} value={x.label} onChange={(e) => set(i, { label: e.target.value })} /></div>
                <div><label htmlFor={`f-type-${i}`} className="block text-xs text-navy/70">Type</label>
                  <select id={`f-type-${i}`} className={field} value={x.type} onChange={(e) => set(i, { type: e.target.value as FieldType, ...(e.target.value === "choice" && !x.options ? { options: [] } : {}) })}>
                    {FIELD_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select></div>
                <div><label htmlFor={`f-key-${i}`} className="block text-xs text-navy/70">Column name</label>
                  <input id={`f-key-${i}`} className={`${field} font-mono`} maxLength={64} value={x.key} onChange={(e) => set(i, { key: e.target.value })} /></div>
                {x.type === "choice" && (
                  <div className="sm:col-span-3"><label htmlFor={`f-opt-${i}`} className="block text-xs text-navy/70">Choices, one per line</label>
                    <textarea id={`f-opt-${i}`} rows={3} className={field} value={(x.options ?? []).join("\n")} onChange={(e) => set(i, { options: e.target.value.split("\n") })} /></div>
                )}
                <div className="sm:col-span-2"><label htmlFor={`f-help-${i}`} className="block text-xs text-navy/70">Guidance for extractors (optional)</label>
                  <input id={`f-help-${i}`} className={field} maxLength={300} value={x.help ?? ""} onChange={(e) => set(i, { help: e.target.value })} /></div>
                <div><label htmlFor={`f-group-${i}`} className="block text-xs text-navy/70">Heading (optional)</label>
                  <input id={`f-group-${i}`} className={field} maxLength={80} value={x.group ?? ""} onChange={(e) => set(i, { group: e.target.value })} /></div>
                {perReviewer && <label className="flex items-center gap-1.5 text-xs text-navy/75 sm:col-span-3">
                  <input type="checkbox" checked={!!x.perOutcome} onChange={(e) => set(i, { perOutcome: e.target.checked || undefined })} /> Once per outcome (a result)
                </label>}
              </fieldset>
              {canWrite && (
                <div className="mt-2 flex gap-1">
                  <button type="button" className={btn} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${x.label} up`}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  <button type="button" className={btn} disabled={i === fields.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${x.label} down`}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  <button type="button" className={btn} onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))} aria-label={`Remove ${x.label}`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {canWrite && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className={primary} disabled={pending || !dirty} onClick={save}>{pending ? "Saving..." : "Save form"}</button>
          {dirty && <span className="text-xs text-amber-800">Unsaved changes</span>}
          <Hint label="Changing a form after extraction">Data already extracted stay with their column name. Removing a field hides its data; adding it back with the same column name shows them again.</Hint>
        </div>
      )}
    </section>
  );
}

// ---- Studies ----

type Filter = "all" | "todo" | "unchecked" | "checked";

function Studies({ studyId, canWrite, userId, fields, records, setRecords, names, onError, onGoToForm, dual = false }: {
  studyId: string; canWrite: boolean; userId: string; fields: ExtractionField[]; records: StudyRecord[]; setRecords: (f: (r: StudyRecord[]) => StudyRecord[]) => void;
  names: Record<string, string>; onError: (t: string) => void; onGoToForm: () => void; dual?: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [openState, setOpenState] = useState<{ id: string; mode: "own" | "agreed" } | null>(null);
  const open = openState?.id ?? null;
  const toggle = (id: string, mode: "own" | "agreed") => setOpenState(openState?.id === id && openState.mode === mode ? null : { id, mode });
  // Kept here, per study, so a fill still reading (or its suggestions) is not lost when another study is opened.
  const [fills, setFills] = useState<Record<string, ExtractionFill>>({});
  const shown = useMemo(() => records.filter((r) => filter === "all" || (filter === "todo" ? !r.saved : filter === "unchecked" ? r.saved && !r.checkedBy : !!r.checkedBy)), [records, filter]);
  const who = (id: string | null) => (id === userId ? "you" : id ? names[id] ?? "another reviewer" : "");

  if (!records.length) return <p className="mt-4 rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">No studies are included at full text yet. Include them on the Screening tab, then extract their data here.</p>;
  if (!fields.length) return <p className="mt-4 rounded-md border border-dashed border-navy/25 bg-white p-6 text-center text-sm text-navy/60">Set up the extraction form first. <button type="button" className="font-medium text-cobalt underline" onClick={onGoToForm}>Go to the form</button></p>;

  return (
    <section className="mt-3">
      <div><label htmlFor="ex-filter" className="block text-xs text-navy/70">Show</label>
        <select id="ex-filter" className={`${field} sm:w-64`} value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">All included studies</option><option value="todo">Not extracted yet</option><option value="unchecked">Extracted, not checked</option><option value="checked">Checked</option>
        </select></div>
      <ul className="mt-3 space-y-3">
        {shown.map((r) => (
          <li key={r.id} className="rounded-md border border-line bg-white p-3">
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-navy">{r.label}</p>
                <p className="text-xs text-navy/70">{r.link ? <a href={r.link} target="_blank" rel="noopener noreferrer" className="hover:text-cobalt">{r.title}</a> : r.title}</p>
                {r.reports.length > 0 && <p className="text-xs text-navy/60">Also reported in {r.reports.map((x) => x.label).join("; ")}</p>}
                <p className="mt-1 text-xs text-navy/60">
                  {dual && <>{r.own ? "You have extracted it. " : "Not extracted by you yet. "}{(r.others ?? []).length ? `Also extracted by ${(r.others ?? []).map((o) => who(o.reviewerId)).join(" and ")}. ` : ""}{r.own && (r.others ?? []).some((o) => o.values) ? `${differences(fields, [{ reviewerId: userId, values: r.own }, ...(r.others ?? []).filter((o) => o.values).map((o) => ({ reviewerId: o.reviewerId, values: o.values! }))]).length} difference(s). ` : ""}</>}
                  {r.saved ? `${dual ? "Agreed data: " : ""}${filledCount(fields, r.values)} of ${fields.length} fields. ${dual ? "Saved" : "Extracted"} by ${who(r.extractedBy)}.` : dual ? "No agreed data yet." : "Not extracted yet."}
                  {!dual && (r.checkedBy ? ` Checked by ${who(r.checkedBy)}.` : r.saved ? " Not checked yet." : "")}
                </p>
              </div>
              {dual ? (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={btn} aria-expanded={openState?.id === r.id && openState.mode === "own"} onClick={() => toggle(r.id, "own")}>{openState?.id === r.id && openState.mode === "own" ? "Close" : canWrite ? (r.own ? "Your extraction" : "Extract") : "View"}</button>
                  <button type="button" className={btn} disabled={!r.saved && !(r.own && (r.others ?? []).some((o) => o.values))} aria-expanded={openState?.id === r.id && openState.mode === "agreed"} onClick={() => toggle(r.id, "agreed")}>{openState?.id === r.id && openState.mode === "agreed" ? "Close" : "Agreed data"}</button>
                </div>
              ) : (
                <button type="button" className={btn} aria-expanded={open === r.id} onClick={() => toggle(r.id, "agreed")}>{open === r.id ? "Close" : canWrite ? (r.saved ? "Edit" : "Extract") : "View"}</button>
              )}
            </div>
            {open === r.id && <RecordForm key={openState!.mode} mode={dual ? openState!.mode : "agreed"} dual={dual} names={names} studyId={studyId} canWrite={canWrite} userId={userId} fields={fields} record={r} onError={onError}
              fill={fills[r.id] ?? null} setFill={(f) => setFills((m) => { const n = { ...m }; if (f) n[r.id] = f; else delete n[r.id]; return n; })}
              onSaved={(next) => setRecords((all) => all.map((x) => (x.id === r.id ? { ...x, ...next } : x)))} />}
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="mt-3 text-sm text-navy/60">Nothing here. Choose another filter.</p>}
    </section>
  );
}

type ExtractionFill = { busy: boolean; response?: ExtractionFillResponse };

function RecordForm({ studyId, canWrite, userId, fields, record, fill, setFill, onSaved, onError, mode = "agreed", dual = false, names = {} }: {
  studyId: string; canWrite: boolean; userId: string; fields: ExtractionField[]; record: StudyRecord;
  fill: ExtractionFill | null; setFill: (f: ExtractionFill | null) => void;
  onSaved: (r: Partial<StudyRecord>) => void; onError: (t: string) => void; mode?: "own" | "agreed"; dual?: boolean; names?: Record<string, string>;
}) {
  // The copies to compare, for the agreed data: the person's own and the others' they may now see.
  const copies = useMemo(() => [
    ...(record.own ? [{ reviewerId: userId, values: record.own }] : []),
    ...(record.others ?? []).filter((o) => o.values).map((o) => ({ reviewerId: o.reviewerId, values: o.values! })),
  ], [record, userId]);
  const diffs = useMemo(() => (dual && mode === "agreed" ? differences(fields, copies) : []), [dual, mode, fields, copies]);
  const [values, setValues] = useState<Record<string, string>>(() => {
    const src = mode === "own" ? record.own ?? {} : record.values;
    if (mode === "agreed" && dual && !record.saved) return agreedStart(fields, copies);
    return Object.fromEntries(fields.map((f) => [f.key, src[f.key] === undefined || src[f.key] === null ? "" : String(src[f.key])]));
  });
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const fromPdf = async () => {
    setFill({ busy: true });
    setFill({ busy: false, response: await proposeExtraction(studyId, record.id, crypto.randomUUID()) });
  };
  const accept = (key: string, v: string | number) => setValues((x) => ({ ...x, [key]: String(v) }));
  const groups = useMemo(() => {
    const out: { group: string; fields: ExtractionField[] }[] = [];
    for (const f of fields) { const g = f.group ?? ""; const last = out[out.length - 1]; if (last && last.group === g) last.fields.push(f); else out.push({ group: g, fields: [f] }); }
    return out;
  }, [fields]);
  const save = () => start(async () => {
    const r = await saveExtraction(studyId, record.id, values, mode);
    if (!r.ok) { onError(r.error); return; }
    if (mode === "own") onSaved({ own: r.record.values });
    else onSaved({ values: r.record.values, saved: true, extractedBy: r.record.extractedBy, checkedBy: r.record.checkedBy });
    setNote(mode === "own" && dual ? "Saved. Reload the page to compare with the other extraction." : "Saved.");
  });
  const check = (on: boolean) => start(async () => {
    const r = await setExtractionChecked(studyId, record.id, on);
    if (!r.ok) { onError(r.error); return; }
    onSaved({ checkedBy: r.checkedBy });
    setNote(on ? "Marked as checked." : "Check taken off.");
  });

  return (
    <form className="mt-3 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {canWrite && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <AiButton label="Fill from the PDF" busyLabel="Reading" busy={!!fill?.busy} onClick={() => void fromPdf()} />
          <Hint label="How filling works">Reads the PDF linked to this study in the Library. Each value comes with the words it was taken from, checked word for word in the PDF; numbers must appear in those words. Nothing is saved until you accept values and press Save.</Hint>
        </div>
      )}
      {fill?.response && <FillPanel response={fill.response} current={values} onAccept={accept} onClose={() => setFill(null)} />}
      {dual && mode === "agreed" && (
        diffs.length === 0
          ? <p className="mb-3 rounded-md bg-soft p-2 text-xs text-navy">{copies.length >= 2 ? "The extractions agree on every field." : "The other extraction is not visible yet."}</p>
          : <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm">
              <p className="text-xs font-medium text-amber-900">{diffs.length} field{diffs.length === 1 ? "" : "s"} differ. Pick the right value, checking the paper where needed.</p>
              <ul className="mt-1.5 space-y-1.5">
                {diffs.map((d) => (
                  <li key={d.key} className="text-xs text-navy">
                    <span className="font-medium">{d.group ? `${d.group}: ` : ""}{d.label}</span>
                    <span className="ml-1 inline-flex flex-wrap gap-1">{d.values.map((v) => (
                      <button key={v.reviewerId} type="button" disabled={!canWrite} onClick={() => accept(d.key, v.value)}
                        className={`rounded border px-1.5 py-0.5 ${values[d.key] === v.value ? "border-teal bg-teal text-white" : "border-navy/25 bg-white hover:border-cobalt"}`}>
                        {v.reviewerId === userId ? "You" : names[v.reviewerId] ?? "Another reviewer"}: {v.value || "blank"}
                      </button>
                    ))}</span>
                  </li>
                ))}
              </ul>
            </div>
      )}
      {canWrite && <MeanSdHelper id={`msd-${record.id}-${mode}`} fields={fields} onUse={(k, v) => accept(k, v)} />}
      <fieldset disabled={!canWrite || pending} className="space-y-3">
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.group && <p className="mb-1 text-xs font-medium uppercase tracking-wide text-navy/55">{g.group}</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {g.fields.map((f) => {
                const id = `v-${record.id}-${f.key}`;
                const common = { id, className: field, value: values[f.key] ?? "", "aria-describedby": f.help ? `${id}-help` : undefined };
                const onChange = (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f.key]: e.target.value }));
                return (
                  <div key={f.key} className={f.type === "long_text" ? "sm:col-span-2" : undefined}>
                    <label htmlFor={id} className="block text-xs text-navy/70">{f.label}</label>
                    {f.type === "long_text" ? <textarea {...common} rows={3} maxLength={4000} onChange={onChange} />
                      : f.type === "choice" ? <select {...common} onChange={onChange}><option value="">Not reported</option>{(f.options ?? []).map((o) => <option key={o} value={o}>{o}</option>)}</select>
                      : f.type === "yes_no" ? <select {...common} onChange={onChange}><option value="">Not reported</option><option value="yes">Yes</option><option value="no">No</option></select>
                      : <input {...common} inputMode={f.type === "number" ? "decimal" : f.type === "integer" ? "numeric" : undefined} maxLength={500} onChange={onChange} />}
                    {f.help && <p id={`${id}-help`} className="mt-0.5 text-xs text-navy/55">{f.help}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </fieldset>
      {canWrite && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="submit" className={primary} disabled={pending}>{pending ? "Saving..." : "Save"}</button>
          {mode === "agreed" && !dual && record.saved && (record.checkedBy
            ? <button type="button" className={btn} disabled={pending} onClick={() => check(false)}>Take the check off</button>
            : record.extractedBy !== userId && <button type="button" className={btn} disabled={pending} onClick={() => check(true)}>Mark as checked</button>)}
          <span role="status" className="text-xs text-navy/65">{note}</span>
          {!dual && <Hint label="Checking">A second person compares the saved data with the paper and marks them as checked. Changing the data afterwards takes the check off.</Hint>}
        </div>
      )}
    </form>
  );
}

/** The AI's proposed values, each with the words it came from, to accept one by one or all at once. */
function FillPanel({ response, current, onAccept, onClose }: { response: ExtractionFillResponse; current: Record<string, string>; onAccept: (key: string, v: string | number) => void; onClose: () => void }) {
  if (!response.ok) return <div className="mb-3 flex items-start gap-2"><AiError message={response.error} className="min-w-0 flex-1" /><button type="button" className={btn} onClick={onClose}>Close</button></div>;
  const { proposals, dropped, pdfTitle, credits, skippedFields } = response.result;
  const fresh = proposals.filter((p) => current[p.field] !== String(p.value));
  return (
    <div className="mb-3 rounded-md border border-dashed border-cobalt/40 bg-soft/30 p-3 text-sm">
      <AiLabel className="mb-1.5" note="Suggested by AI from this PDF. Each value comes with the words it was taken from, found in the PDF, but check it before you use it." />
      <p className="text-xs text-navy/65">From {pdfTitle}. {proposals.length ? `${proposals.length} value${proposals.length === 1 ? "" : "s"} found.` : "No value could be found and checked in the PDF."}{dropped ? ` ${dropped} left out because their words were not found in the PDF or did not fit the field.` : ""}{skippedFields ? ` The last ${skippedFields} fields of the form were not read; fill them yourself.` : ""}</p>
      {proposals.length > 0 && (
        <ul className="mt-2 space-y-2">
          {proposals.map((p) => (
            <li key={p.field} className="rounded-md bg-white p-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-navy">{p.label}:</span> <span className="text-navy">{String(p.value)}</span>
                {current[p.field] === String(p.value)
                  ? <span className="ml-auto text-xs text-teal">In the form</span>
                  : <button type="button" className={`${btn} ml-auto`} onClick={() => onAccept(p.field, p.value)}>Use</button>}
              </div>
              <blockquote className="mt-1 border-l-2 border-line pl-2 text-xs text-navy/70">&ldquo;{p.quote}&rdquo; (page {p.page})</blockquote>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {fresh.length > 1 && <button type="button" className={btn} onClick={() => fresh.forEach((p) => onAccept(p.field, p.value))}>Use all {fresh.length}</button>}
        <button type="button" className={btn} onClick={onClose}>Close</button>
        <span className="text-xs text-navy/55">{credits > 0 ? `${credits.toLocaleString("en-GB", { maximumFractionDigits: 2 })} AI credits used.` : ""}</span>
      </div>
    </div>
  );
}

"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Download, Plus, Trash2 } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import { toCsv } from "@/lib/builders/instruments";
import { addTemplate, extractionCsvRows, FIELD_TYPES, filledCount, keyFor, TEMPLATES, type ExtractionField, type ExtractionValues, type FieldType } from "@/lib/review/extraction";
import type { IncludedStudy } from "@/lib/review/included";
import { extractionToDataset, saveExtraction, saveExtractionForm, setExtractionChecked } from "./actions";
import { proposeExtraction, type ExtractionFillResponse } from "./ai-actions";
import { AiButton, AiError, AiLabel } from "@/components/ai";

export type StudyRecord = IncludedStudy & { values: ExtractionValues; saved: boolean; extractedBy: string | null; checkedBy: string | null };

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

export function ExtractionWorkspace({ studyId, studyTitle, canWrite, userId, initialFields, records: initialRecords, names, datasetId: initialDataset }: {
  studyId: string; studyTitle: string; canWrite: boolean; userId: string; initialFields: ExtractionField[]; records: StudyRecord[];
  names: Record<string, string>; datasetId: string | null;
}) {
  const [savedFields, setSavedFields] = useState(initialFields);
  const [records, setRecords] = useState(initialRecords);
  const [tab, setTab] = useState<"form" | "studies">(initialFields.length ? "studies" : "form");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [datasetId, setDatasetId] = useState(initialDataset);
  const [pending, start] = useTransition();
  const extracted = records.filter((r) => r.saved).length;

  const exportCsv = () => {
    const { header, rows } = extractionCsvRows(savedFields, records.filter((r) => r.saved).map((r) => ({ label: r.label, year: r.year, values: r.values })));
    download(`${fileSafe(studyTitle)}_extraction.csv`, new Blob([toCsv(header, rows)], { type: "text/csv;charset=utf-8" }));
  };
  const send = () => start(async () => {
    const r = await extractionToDataset(studyId);
    if (!r.ok) { setMessage({ ok: false, text: r.error }); return; }
    setDatasetId(r.datasetId);
    setMessage({ ok: true, text: `Sent ${r.rows} stud${r.rows === 1 ? "y" : "ies"} to Data Studio as a new version of the dataset "Review extraction".` });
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
        ? <FormBuilder studyId={studyId} canWrite={canWrite} saved={savedFields} onSaved={(f) => { setSavedFields(f); setMessage({ ok: true, text: "Form saved." }); }} onError={(t) => setMessage({ ok: false, text: t })} />
        : (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className={btn} disabled={!extracted || !savedFields.length} onClick={exportCsv}><Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV</button>
              {canWrite && <button type="button" className={btn} disabled={pending || !extracted || !savedFields.length} onClick={send}>{pending ? "Sending..." : "Send to Data Studio"}</button>}
              {datasetId && <Link href={`/studies/${studyId}/data/${datasetId}`} className="text-xs font-medium text-cobalt underline">Open the dataset</Link>}
              <Hint label="Using the data for a meta-analysis">
                <p>Send to Data Studio makes a dataset with one row per included study, or a new version of it each time. Then choose Meta-analysis there.</p>
                <p>With the two-group templates the columns are already named e1, n1, e2, n2 (counts) or m1, sd1, n1, m2, sd2, n2 (means). With the effect template, yi and se_yi are worked out from each estimate and its 95% CI: choose effect estimates with standard errors, and tick log scale for ratios. With the prevalence template, choose cases out of a total.</p>
              </Hint>
            </div>
            <Studies studyId={studyId} canWrite={canWrite} userId={userId} fields={savedFields} records={records} setRecords={setRecords} names={names}
              onError={(t) => setMessage({ ok: false, text: t })} onGoToForm={() => setTab("form")} />
          </>
        )}
    </div>
  );
}

// ---- Form builder ----

function FormBuilder({ studyId, canWrite, saved, onSaved, onError }: { studyId: string; canWrite: boolean; saved: ExtractionField[]; onSaved: (f: ExtractionField[]) => void; onError: (t: string) => void }) {
  const [fields, setFields] = useState(saved);
  const [template, setTemplate] = useState(TEMPLATES[0].id);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(fields) !== JSON.stringify(saved);
  const set = (i: number, patch: Partial<ExtractionField>) => setFields((fs) => fs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) => setFields((fs) => { const n = [...fs]; const [x] = n.splice(i, 1); n.splice(i + by, 0, x); return n; });
  const add = () => setFields((fs) => [...fs, { key: keyFor(`Field ${fs.length + 1}`, fs.map((x) => x.key)), label: `Field ${fs.length + 1}`, type: "text" }]);
  const save = () => start(async () => { const r = await saveExtractionForm(studyId, fields); if (r.ok) { setFields(r.fields); onSaved(r.fields); } else onError(r.error); });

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

function Studies({ studyId, canWrite, userId, fields, records, setRecords, names, onError, onGoToForm }: {
  studyId: string; canWrite: boolean; userId: string; fields: ExtractionField[]; records: StudyRecord[]; setRecords: (f: (r: StudyRecord[]) => StudyRecord[]) => void;
  names: Record<string, string>; onError: (t: string) => void; onGoToForm: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);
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
                  {r.saved ? `${filledCount(fields, r.values)} of ${fields.length} fields. Extracted by ${who(r.extractedBy)}.` : "Not extracted yet."}
                  {r.checkedBy ? ` Checked by ${who(r.checkedBy)}.` : r.saved ? " Not checked yet." : ""}
                </p>
              </div>
              <button type="button" className={btn} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? "Close" : canWrite ? (r.saved ? "Edit" : "Extract") : "View"}</button>
            </div>
            {open === r.id && <RecordForm studyId={studyId} canWrite={canWrite} userId={userId} fields={fields} record={r} onError={onError}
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

function RecordForm({ studyId, canWrite, userId, fields, record, fill, setFill, onSaved, onError }: {
  studyId: string; canWrite: boolean; userId: string; fields: ExtractionField[]; record: StudyRecord;
  fill: ExtractionFill | null; setFill: (f: ExtractionFill | null) => void;
  onSaved: (r: Partial<StudyRecord>) => void; onError: (t: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.key, record.values[f.key] === undefined || record.values[f.key] === null ? "" : String(record.values[f.key])])));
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
    const r = await saveExtraction(studyId, record.id, values);
    if (!r.ok) { onError(r.error); return; }
    onSaved({ values: r.record.values, saved: true, extractedBy: r.record.extractedBy, checkedBy: r.record.checkedBy });
    setNote("Saved.");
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
          {record.saved && (record.checkedBy
            ? <button type="button" className={btn} disabled={pending} onClick={() => check(false)}>Take the check off</button>
            : record.extractedBy !== userId && <button type="button" className={btn} disabled={pending} onClick={() => check(true)}>Mark as checked</button>)}
          <span role="status" className="text-xs text-navy/65">{note}</span>
          <Hint label="Checking">A second person compares the saved data with the paper and marks them as checked. Changing the data afterwards takes the check off.</Hint>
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

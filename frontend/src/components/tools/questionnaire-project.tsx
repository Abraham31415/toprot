"use client";

import { useEffect, useRef, useState } from "react";
import { FileUp, FolderOpen, Save, X } from "lucide-react";
import { listProjectQuestionnaires, openProjectQuestionnaire, saveProjectQuestionnaire, type SavedQuestionnaire } from "@/app/tools/questionnaire-actions";
import { importXlsform, type Sheet } from "@/lib/builders/questionnaire-import";
import { writeRows } from "@/lib/builders/questionnaire-edit";

type Inputs = { title: string; lang2: string; rows: string };
type Panel = null | "open" | "save";

const btn = "inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50";
const field = "mt-1 w-full min-w-0 rounded-md border border-navy/25 bg-white px-2.5 py-2 text-sm text-navy";
const label = "block text-xs font-medium text-navy/70";

/**
 * Import an XLSForm, and open or save the questionnaire in a project (with versions). Sits under the Questionnaire Builder's
 * form. `ready` is true once the browser draft has been restored, so opening from a link never gets overwritten by it.
 */
export function QuestionnaireProject({ studies, values, onReplace, ready }: { studies: { id: string; title: string }[]; values: Record<string, string>; onReplace: (inputs: Inputs) => void; ready: boolean }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [studyId, setStudyId] = useState("");
  const [list, setList] = useState<SavedQuestionnaire[] | null>(null);
  const [target, setTarget] = useState("");
  const [linked, setLinked] = useState<{ studyId: string; id: string; version: number } | null>(null);
  const [note, setNote] = useState("");
  const [addVars, setAddVars] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<{ inputs: Inputs; count: number; dropped: string[]; notes: string[] } | null>(null);
  const [report, setReport] = useState<{ dropped: string[]; notes: string[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const opened = useRef(false);
  const project = studyId || studies[0]?.id || "";

  // Opening from a link on the project's Outputs page: /tools/questionnaire-builder?study=...&questionnaire=...
  useEffect(() => {
    if (!ready || opened.current) return;
    const q = new URLSearchParams(window.location.search);
    const sid = q.get("study"), qid = q.get("questionnaire");
    if (!sid || !qid) return;
    opened.current = true;
    openProjectQuestionnaire(sid, qid).then((r) => {
      if (r.error || !r.inputs) { setStatus({ ok: false, text: r.error ?? "Could not open the questionnaire." }); return; }
      onReplace(r.inputs);
      setLinked({ studyId: sid, id: qid, version: r.version ?? 0 });
      setStudyId(sid); setTarget(qid);
      setStatus({ ok: true, text: `Opened version ${r.version} of "${r.inputs.title || "Questionnaire"}".` });
    }).catch(() => setStatus({ ok: false, text: "Could not reach the server. Try again." }));
  }, [ready, onReplace]);

  useEffect(() => {
    if (!panel || !project) return;
    let live = true;
    listProjectQuestionnaires(project)
      .then((r) => { if (live) setList(r.items ?? []); })
      .catch(() => { if (live) setList([]); });
    return () => { live = false; };
  }, [panel, project]);

  async function open(id: string) {
    setBusy(true); setStatus(null);
    try {
      const r = await openProjectQuestionnaire(project, id);
      if (r.error || !r.inputs) { setStatus({ ok: false, text: r.error ?? "Could not open the questionnaire." }); return; }
      onReplace(r.inputs);
      setLinked({ studyId: project, id, version: r.version ?? 0 });
      setTarget(id); setPanel(null);
      setStatus({ ok: true, text: `Opened version ${r.version} of "${r.inputs.title || "Questionnaire"}". Saving again makes version ${(r.version ?? 0) + 1}.` });
    } catch { setStatus({ ok: false, text: "Could not reach the server. Try again." }); } finally { setBusy(false); }
  }

  async function save() {
    setBusy(true); setStatus(null);
    try {
      const r = await saveProjectQuestionnaire({ studyId: project, questionnaireId: target || null, title: values.title ?? "", lang2: values.lang2 ?? "", rows: values.rows ?? "[]", note, addVariables: addVars });
      if (r.error) { setStatus({ ok: false, text: r.error }); return; }
      setLinked({ studyId: project, id: r.questionnaireId!, version: r.version ?? 0 });
      setTarget(r.questionnaireId!); setNote(""); setPanel(null);
      setStatus({ ok: true, text: r.message ?? "Saved." });
    } catch { setStatus({ ok: false, text: "Could not reach the server. Try again." }); } finally { setBusy(false); }
  }

  async function onFile(file: File | undefined) {
    if (!fileRef.current) return;
    fileRef.current.value = "";
    if (!file) return;
    setStatus(null); setReport(null);
    if (file.size > 10 * 1024 * 1024) { setStatus({ ok: false, text: "That file is larger than 10 MB." }); return; }
    try {
      const { readXlsx } = await import("@/lib/datastudio/parse/xlsx");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const first = await readXlsx(bytes);
      const names = first.sheets.map((s) => s.toLowerCase());
      const sheet = async (n: string): Promise<Sheet | undefined> => {
        const i = names.indexOf(n);
        return i < 0 ? undefined : (await readXlsx(bytes, first.sheets[i])).sheet.rows;
      };
      const survey = await sheet("survey");
      if (!survey) { setStatus({ ok: false, text: "This workbook has no sheet named survey, so it is not an XLSForm." }); return; }
      const r = importXlsform({ survey, choices: await sheet("choices"), settings: await sheet("settings") });
      if (!r.ok) { setStatus({ ok: false, text: r.error }); return; }
      setPending({ inputs: { title: r.title || file.name.replace(/\.xlsx$/i, ""), lang2: r.language, rows: writeRows(r.rows) }, count: r.rows.filter((x) => x.type !== "note").length, dropped: r.dropped, notes: r.notes });
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message || "The file could not be read." });
    }
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn} onClick={() => fileRef.current?.click()}><FileUp className="h-3.5 w-3.5" aria-hidden="true" /> Import XLSForm</button>
        <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" aria-label="XLSForm file" onChange={(e) => onFile(e.target.files?.[0])} />
        {studies.length > 0 && (
          <>
            <button type="button" className={btn} aria-expanded={panel === "open"} onClick={() => setPanel(panel === "open" ? null : "open")}><FolderOpen className="h-3.5 w-3.5" aria-hidden="true" /> Open from project</button>
            <button type="button" className={btn} aria-expanded={panel === "save"} onClick={() => setPanel(panel === "save" ? null : "save")}><Save className="h-3.5 w-3.5" aria-hidden="true" /> Save to project</button>
          </>
        )}
      </div>
      {linked && <p className="mt-2 text-xs text-ink-muted">Working on version {linked.version} saved in {studies.find((s) => s.id === linked.studyId)?.title ?? "a project"}.</p>}

      {pending && (
        <div className="mt-3 rounded-lg border border-cobalt/40 bg-soft p-3 text-sm text-navy">
          <p>Found {pending.count} question{pending.count === 1 ? "" : "s"} in &ldquo;{pending.inputs.title}&rdquo;{pending.inputs.lang2 ? ` with ${pending.inputs.lang2}` : ""}. Replace the questions on screen?</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white" onClick={() => { onReplace(pending.inputs); setReport({ dropped: pending.dropped, notes: pending.notes }); setLinked(null); setTarget(""); setPending(null); }}>Replace</button>
            <button type="button" className={btn} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}
      {report && (
        <div className="mt-3 rounded-lg border border-line bg-white p-3 text-xs text-navy/80">
          <div className="flex items-start justify-between gap-2">
            <p className="font-medium text-navy">{report.dropped.length ? `Imported. ${report.dropped.length} item${report.dropped.length === 1 ? " was" : "s were"} not kept:` : "Imported. Everything was kept."}</p>
            <button type="button" aria-label="Dismiss import report" onClick={() => setReport(null)} className="text-navy/50 hover:text-navy"><X className="h-4 w-4" aria-hidden="true" /></button>
          </div>
          {report.dropped.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4">{report.dropped.map((d, i) => <li key={i}>{d}</li>)}</ul>}
          {report.notes.length > 0 && <ul className="mt-2 space-y-0.5 text-ink-muted">{report.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        </div>
      )}

      {panel && (
        <div className="mt-3 rounded-lg border border-line bg-paper p-3">
          <label htmlFor="qp-study" className={label}>Project</label>
          <select id="qp-study" className={field} value={project} onChange={(e) => { setStudyId(e.target.value); setTarget(""); setList(null); }}>
            {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          {panel === "open" ? (
            <div className="mt-3">
              {list === null ? <p className="text-xs text-ink-muted">Loading…</p> : list.length === 0 ? <p className="text-xs text-ink-muted">No questionnaires saved in this project yet.</p> : (
                <ul className="space-y-1">
                  {list.map((q) => (
                    <li key={q.id} className="flex items-center justify-between gap-2 rounded-md border border-line bg-white px-2.5 py-2">
                      <span className="min-w-0 text-sm text-navy"><span className="block truncate">{q.title}</span><span className="text-xs text-ink-muted">Version {q.latestVersion} · {new Date(q.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span></span>
                      <button type="button" disabled={busy} className={btn} onClick={() => open(q.id)}>Open</button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-ink-muted">Opening replaces the questions on screen.</p>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="qp-target" className={label}>Save as</label>
                <select id="qp-target" className={field} value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">A new questionnaire</option>
                  {(list ?? []).map((q) => <option key={q.id} value={q.id}>New version of {q.title} (now version {q.latestVersion})</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="qp-note" className={label}>What changed (optional)</label>
                <input id="qp-note" className={field} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Added household questions" />
              </div>
              <label className="flex items-start gap-2 text-sm text-navy">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-cobalt" checked={addVars} onChange={(e) => setAddVars(e.target.checked)} />
                <span>Add questions missing from the protocol&apos;s variables</span>
              </label>
              <button type="button" disabled={busy || !project} onClick={save} className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50"><Save className="h-3.5 w-3.5" aria-hidden="true" /> {busy ? "Saving…" : "Save version"}</button>
            </div>
          )}
        </div>
      )}
      {status && <p role="status" className={`mt-2 text-sm ${status.ok ? "text-teal-ink" : "text-red-700"}`}>{status.text}</p>}
    </div>
  );
}

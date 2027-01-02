"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, Download, FilePlus2, FolderPlus, Printer, RotateCcw } from "lucide-react";
import { applyToolAction, insertMethodsIntoProtocol, listMyStudiesForTools, recordToolExport, saveCalculationToStudy } from "@/app/tools/actions";
import { GridEditor } from "./grid-editor";
import { QuestionnaireEditor } from "./questionnaire-editor";
import { QuestionnaireProject } from "./questionnaire-project";
import { RowsEditor } from "./rows-editor";
import { trackCalculator } from "@/components/analytics/tracker";
import { Hint } from "@/components/ds/hint";
import { browserStorage, clearDraft, defaultValues, isDefault, readDraft, writeDraft } from "@/lib/tools/draft";
import { buildXlsx } from "@/lib/xlsx/write";
import { getCalculator } from "@/lib/tools/registry";
import { returnWithDesign, safeReturnPath } from "@/lib/tools/design-handoff";
import { numberInputAttrs, parseNumbers } from "@/lib/tools/helpers";
import type { Calculator, Field, ToolResult } from "@/lib/tools/types";
import { More } from "@/components/ds/more";
import { ButtonLogo } from "@/components/brand/button-logo";
import { ServiceIcon } from "@/components/service-icon";
import { AiLabel } from "@/components/ai";
import { AiResultHelp } from "./ai-result-help";
import { useSignIn } from "@/components/auth/use-sign-in";
import type { ExplainKind } from "@/lib/tools/ai/explain";
import { canExplain, canJustify, prefillKey, readPrefillNote, type PrefillNote } from "@/lib/tools/ai/prefill";

const visible = (f: Field, v: Record<string, string>) => !f.showIf || v[f.showIf.id] === f.showIf.equals;

/** Long unbroken text such as a variable name may wrap anywhere, so a table fits a phone; ordinary words stay whole. */
const longWord = (c: string) => c.length > 12 && !/\s/.test(c);

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Plain HTML of the result. Word opens this as a document when saved with a .doc extension. */
function resultToHtml(tool: Calculator, values: Record<string, string>, r: ToolResult): string {
  const inputs = tool.fields.filter((f) => visible(f, values)).map((f) => `<tr><td>${escapeHtml(f.label)}</td><td>${escapeHtml(values[f.id] ?? "").replace(/\t/g, " ").replace(/\n/g, "<br>")}</td></tr>`).join("");
  const rows = (r.rows ?? []).map(([k, v]) => `<tr><td>${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`).join("");
  const steps = (r.steps ?? []).map((s) => `<li>${escapeHtml(s)}</li>`).join("");
  const refs = tool.references.map((s) => `<li>${escapeHtml(s)}</li>`).join("");
  return `<html><head><meta charset="utf-8"><title>${escapeHtml(tool.name)}</title></head><body style="font-family:Calibri,Arial,sans-serif">
<h1>${escapeHtml(tool.name)}</h1>
<p><em>Generated with ToProt.</em></p>
<h2>Inputs</h2><table border="1" cellpadding="4" style="border-collapse:collapse">${inputs}</table>
${r.headline ? `<h2>${escapeHtml(r.headline.label)}: ${escapeHtml(r.headline.value)}</h2>` : ""}
${rows ? `<table border="1" cellpadding="4" style="border-collapse:collapse">${rows}</table>` : ""}
${(r.blocks ?? []).map((b) => `<h2>${escapeHtml(b.title)}</h2><p>${escapeHtml(b.text).replace(/\n/g, "<br>")}</p>`).join("")}
${r.table ? `<table border="1" cellpadding="4" style="border-collapse:collapse"><tr>${r.table.head.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>${r.table.rows.map((row) => `<tr>${row.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</table>` : ""}
${steps ? `<h2>Calculation steps</h2><ol>${steps}</ol>` : ""}
<h2>Formula</h2><p>${escapeHtml(tool.formula)}</p>
${r.methods ? `<h2>Methods text</h2><p>${escapeHtml(r.methods)}</p>` : ""}
<h2>References</h2><ol>${refs}</ol></body></html>`;
}

/** Whether the visitor is signed in. The sign-in code loads only when this is called, so tools that need no account do without it. */
async function hasSession(): Promise<boolean> {
  try {
    const { createClient } = await import("@/lib/supabase/client");
    const { data } = await createClient().auth.getSession();
    return !!data.session;
  } catch {
    return false;
  }
}

export function ToolRunner({ slug }: { slug: string }) {
  const tool = getCalculator(slug);
  const [values, setValues] = useState<Record<string, string>>(() => defaultValues(tool?.fields ?? []));
  // False until the saved draft (if any) has been read, so the example never overwrites it.
  const [restored, setRestored] = useState(false);
  const [result, setResult] = useState<ToolResult | null>(null);
  // The inputs the shown result came from, so AI writes about that result even if the inputs are edited afterwards.
  const [resultValues, setResultValues] = useState<Record<string, string> | null>(null);
  // What AI filled when this tool was picked from a description on the Research Toolkit page (shown until the person calculates).
  const [prefill, setPrefill] = useState<PrefillNote | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [studies, setStudies] = useState<{ id: string; title: string }[]>([]);
  const [studyId, setStudyId] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  // Null until known. Tools that need an account (the Questionnaire Builder) ask signed-out visitors to sign in before building and
  // exporting; the page and its example stay public so search engines and first-time visitors can read them.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [askSignIn, setAskSignIn] = useState(false);
  // True while a press of Build waits for that answer, because it came first (a slow connection, a quick visitor).
  const [checking, setChecking] = useState(false);
  // The design picker this tool was opened from, if any (lib/tools/design-handoff.ts). Read after hydration so the page stays static.
  const [returnTo, setReturnTo] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReturnTo(safeReturnPath(new URLSearchParams(window.location.search).get("return")));
  }, []);

  const requiresAccount = !!tool?.requiresAccount;
  // Studies load after render so the page itself stays static and indexable. Empty when signed out.
  useEffect(() => {
    let live = true;
    if (requiresAccount) void hasSession().then((yes) => { if (live) setSignedIn(yes); });
    listMyStudiesForTools()
      .then((s) => { if (live) { setStudies(s); setStudyId(s[0]?.id ?? ""); } })
      .catch(() => {});
    return () => { live = false; };
  }, [requiresAccount]);

  // Inputs are kept in this browser per tool. Storage only exists after hydration, so the draft is read here, once, rather
  // than during render (which would make the server and browser render different inputs).
  useEffect(() => {
    if (!tool) return;
    const saved = readDraft(browserStorage(), tool.slug, tool.fields);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (saved) setValues(saved);
    setRestored(true);
    try {
      const note = readPrefillNote(window.sessionStorage.getItem(prefillKey(tool.slug)));
      window.sessionStorage.removeItem(prefillKey(tool.slug));
      if (note) setPrefill(note);
    } catch { /* storage unavailable */ }
  }, [tool]);

  useEffect(() => {
    if (tool && restored) writeDraft(browserStorage(), tool.slug, tool.fields, values);
  }, [tool, restored, values]);

  // Signing in opens over the page (components/auth/use-sign-in.tsx). Signed in there, the action carries on at once. After Google,
  // Microsoft or a confirmation email the inputs come back from this browser's draft, and the action that asked for the sign-in runs again:
  // the build or calculation, then AI on the result when that was what was asked.
  type Then = "build" | "calc" | ExplainKind;
  const [resumed, setResumed] = useState<Then | null>(null);
  const [aiAuto, setAiAuto] = useState<ExplainKind | null>(null);
  const auth = useSignIn<{ then: Then }>(`tool:${slug}`, (kept) => setResumed(kept?.then ?? "calc"));
  const reloadStudies = useCallback(() => { void listMyStudiesForTools().then((s) => { setStudies(s); setStudyId((id) => id || s[0]?.id || ""); }).catch(() => {}); }, []);
  useEffect(() => {
    if (!resumed || !restored) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResumed(null);
    if (requiresAccount) setSignedIn(true);
    reloadStudies();
    if (resumed !== "build" && resumed !== "calc") setAiAuto(resumed);
    void run();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumed, restored]);

  const replaceInputs = useCallback((next: Record<string, string>) => { setValues((s) => ({ ...s, ...next })); setResult(null); }, []);
  const hasQuestionnaire = !!tool?.fields.some((f) => f.editor === "questionnaire");

  const shown = useMemo(() => (tool ? tool.fields.filter((f) => visible(f, values)) : []), [tool, values]);
  if (!tool) return null;

  const needsSignIn = requiresAccount && signedIn === false;

  async function run() {
    if (!tool) return;
    if (requiresAccount) {
      let allowed = signedIn;
      if (allowed === null) {
        setChecking(true);
        allowed = await hasSession();
        setSignedIn(allowed);
        setChecking(false);
      }
      if (!allowed) {
        setResult(null); setStatus(null); setAskSignIn(true);
        auth.ask(`to build and export with the ${tool.name}`, { then: "build" }, () => { setSignedIn(true); setAskSignIn(false); reloadStudies(); void run(); });
        return;
      }
    }
    const parsed = parseNumbers(tool.fields, values);
    if ("error" in parsed) {
      setResult({ error: parsed.error });
      return;
    }
    try {
      setResult(tool.run(parsed.n, values));
      setResultValues(values);
      setPrefill(null);
      trackCalculator(tool.slug);
    } catch (e) {
      setResult({ error: (e as Error).message || "The calculation failed." });
    }
  }

  async function copy(kind: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  async function toStudy(kind: "save" | "insert" | number) {
    if (!studyId) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = typeof kind === "number" ? await applyToolAction(studyId, slug, values, kind) : kind === "save" ? await saveCalculationToStudy(studyId, slug, values) : await insertMethodsIntoProtocol(studyId, slug, values);
      setStatus(res.error ? { ok: false, text: res.error } : { ok: true, text: res.message ?? "Done." });
    } catch {
      setStatus({ ok: false, text: "Could not reach the server. Try again." });
    } finally {
      setBusy(false);
    }
  }

  function startAgain() {
    if (!tool) return;
    clearDraft(browserStorage(), tool.slug);
    setValues(defaultValues(tool.fields));
    setResult(null);
    setStatus(null);
    setPrefill(null);
  }

  function downloadXlsx() {
    if (!result?.xlsx) return;
    const bytes = buildXlsx(result.xlsx.sheets);
    const blob = new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = result.xlsx.filename;
    a.click();
    if (slug === "questionnaire-builder") void recordToolExport(slug, "xlsform").catch(() => {});
    URL.revokeObjectURL(a.href);
  }

  function downloadCsv(file = result?.csv) {
    if (!file) return;
    const blob = new Blob([file.content], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = file.filename;
    a.click();
    if (slug === "questionnaire-builder") void recordToolExport(slug, file.filename.includes("redcap") ? "redcap" : "codebook").catch(() => {});
    URL.revokeObjectURL(a.href);
  }

  async function downloadDocx() {
    if (!result?.docx) return;
    try {
      const { questionnaireDocxBlob } = await import("@/lib/builders/questionnaire-docx");
      const r = await questionnaireDocxBlob(values);
      if ("error" in r) { setResult({ error: r.error }); return; }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(r.blob);
      a.download = r.filename;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      setStatus({ ok: false, text: "The Word file could not be made. Try again." });
    }
  }

  function download() {
    if (!tool || !result || result.error) return;
    const blob = new Blob([resultToHtml(tool, values, result)], { type: "application/msword" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${tool.slug}.doc`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const resultText = result && !result.error
    ? [tool.name, result.headline ? `${result.headline.label}: ${result.headline.value}` : "", ...(result.rows ?? []).map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join("\n")
    : "";

  const inputClass = "mt-1 w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20";

  const renderField = (f: Field) => f.kind === "rows" && f.editor === "questionnaire" ? (
    <QuestionnaireEditor key={f.id} field={f} value={values[f.id] ?? "[]"} language={values.lang2 ?? ""} onChange={(v) => setValues((s) => ({ ...s, [f.id]: v }))} />
  ) : f.kind === "rows" ? (
    <RowsEditor key={f.id} field={f} value={values[f.id] ?? "[]"} onChange={(v) => setValues((s) => ({ ...s, [f.id]: v }))} />
  ) : f.kind === "grid" ? (
    <GridEditor key={f.id} field={f} value={values[f.id] ?? ""} onChange={(v) => setValues((s) => ({ ...s, [f.id]: v }))} />
  ) : (
    <div key={f.id}>
      <label htmlFor={`f-${f.id}`} className="block text-sm font-medium text-navy">{f.label}</label>
      {f.kind === "select" ? (
        <select id={`f-${f.id}`} className={inputClass} value={values[f.id]} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}>
          {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : f.kind === "date" ? (
        <input id={`f-${f.id}`} type="date" className={inputClass} value={values[f.id]} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} />
      ) : f.kind === "text" ? (
        <input id={`f-${f.id}`} type="text" className={inputClass} placeholder={f.placeholder} value={values[f.id]} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} />
      ) : f.kind === "textarea" ? (
        <textarea id={`f-${f.id}`} rows={f.rows ?? 4} className={`${inputClass} font-mono`} placeholder={f.placeholder} value={values[f.id]} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} />
      ) : (
        <input id={`f-${f.id}`} type="number" inputMode={f.integer ? "numeric" : "decimal"} className={inputClass} value={values[f.id]} {...numberInputAttrs(f)} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} />
      )}
      {f.help && <p className="mt-1 text-xs text-navy/65">{f.help}</p>}
    </div>
  );

  const tableFields = tool.tableLabels ? shown.filter((f) => ["a", "b", "c", "d"].includes(f.id)) : [];
  const otherFields = shown.filter((f) => !tableFields.includes(f));

  return (
    <div className="min-w-0">
      {auth.dialog}
      <form
        onSubmit={(e) => { e.preventDefault(); void run(); }}
        className="min-w-0 rounded-xl border border-line bg-white p-5 print:hidden"
        aria-label={`${tool.name} inputs`}
      >
        {prefill && (
          <div role="status" className="mb-4 rounded-lg border border-cobalt/30 bg-soft/40 p-3 text-sm text-navy">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{prefill.filled.length ? `AI filled ${prefill.filled.length === 1 ? "1 input" : `${prefill.filled.length} inputs`} from your description. Check ${prefill.filled.length === 1 ? "it" : "them"}, then press Calculate.` : "AI picked this calculator. Enter your values, then press Calculate."}</p>
              <AiLabel note="AI chose this calculator and filled only the values your description states. The calculator works out the result." />
            </div>
            {prefill.filled.length > 0 && <p className="mt-1 text-xs text-navy/75">{prefill.filled.map((f) => `${f.label}: ${f.value}`).join("; ")}</p>}
            {prefill.missing.length > 0 && <p className="mt-1 text-xs text-navy/75">Still to decide: {prefill.missing.join("; ")}</p>}
          </div>
        )}
        {tool.tableLabels && (
          <fieldset className="mb-5">
            <legend className="text-sm font-semibold text-navy">{tool.tableLabels.title}</legend>
            <div className="mt-2 grid grid-cols-[auto_1fr_1fr] items-end gap-2 text-sm">
              <span />
              {tool.tableLabels.cols.map((c) => <span key={c} className="text-center text-xs font-medium text-navy/70">{c}</span>)}
              {[0, 1].map((r) => (
                <FragmentRow key={r} label={tool.tableLabels!.rows[r]}>
                  {[0, 1].map((c) => {
                    const f = tableFields[r * 2 + c];
                    return f ? (
                      <div key={f.id}>
                        <label htmlFor={`f-${f.id}`} className="sr-only">{f.label}</label>
                        <input id={`f-${f.id}`} type="number" inputMode="numeric" min={0} step={1} className={`${inputClass} mt-0 text-center`} value={values[f.id]} onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))} />
                      </div>
                    ) : null;
                  })}
                </FragmentRow>
              ))}
            </div>
          </fieldset>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{otherFields.map(renderField)}</div>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="submit" disabled={checking} aria-busy={checking || undefined} className={`${checking ? "inline-flex items-center gap-2 " : ""}rounded-md bg-cobalt px-5 py-2.5 text-sm font-medium text-white hover:bg-cobalt-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt`}>
            {checking && <ButtonLogo variant="dark" />}
            {tool.formulaLabel === "How it works" ? "Build" : "Calculate"}
          </button>
          {restored && !isDefault(tool.fields, values) && (
            <button type="button" onClick={startAgain} className="inline-flex items-center gap-1.5 text-xs font-medium text-navy/70 hover:text-cobalt">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Start again from the example
            </button>
          )}
          <Hint label="Saved on this device">
            <p>Your inputs are kept in this browser, so they survive a reload or a closed tab. They are not sent anywhere until you save to a project. Clearing the browser&apos;s data removes them.</p>
          </Hint>
        </div>
        {askSignIn && needsSignIn && <SignInPrompt name={tool.name} onSignIn={() => auth.ask(`to build and export with the ${tool.name}`, { then: "build" }, () => { setSignedIn(true); setAskSignIn(false); reloadStudies(); void run(); })} />}
        {hasQuestionnaire && <QuestionnaireProject studies={studies} values={values} onReplace={replaceInputs} ready={restored} />}
      </form>

      <div aria-live="polite" className="mt-5">
        {result?.error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{result.error}</p>}
        {result && !result.error && (
          <section className="rounded-xl border border-line bg-white p-5" aria-label="Results">
            {result.headline && (
              <div className="rounded-lg bg-soft p-4">
                <p className="text-sm text-navy/70">{result.headline.label}</p>
                <p className={`font-semibold text-navy ${result.headline.value.length > 40 ? "text-lg" : "text-3xl"}`}>{result.headline.value}</p>
              </div>
            )}
            {result.pickDesign && returnTo && (
              <div className="mt-4 flex flex-col gap-2 rounded-lg border border-cobalt/30 p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-navy">Go back with <span className="font-medium">{result.pickDesign}</span> selected. Nothing changes until you confirm it there.</p>
                <Link href={returnWithDesign(returnTo, result.pickDesign)} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-md bg-cobalt px-4 text-sm font-medium text-white hover:bg-cobalt-dark">
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Use this design
                </Link>
              </div>
            )}
            {result.rows && (
              <dl className="mt-4 divide-y divide-line text-sm">
                {result.rows.map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-navy/70">{k}</dt><dd className="text-right font-medium text-navy">{v}</dd></div>
                ))}
              </dl>
            )}
            {result.table && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr>{result.table.head.map((h) => <th key={h} className="border-b border-line px-2 py-1.5 text-left font-medium text-navy/70">{h}</th>)}</tr></thead>
                  <tbody>{result.table.rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} className={`border-b border-line px-2 py-1.5 ${longWord(c) ? "[overflow-wrap:anywhere]" : ""}`}>{c}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
            {result.blocks && (
              <div className="mt-5 space-y-3">
                {result.blocks.map((b) => (
                  <div key={b.title} className="rounded-lg border border-line p-4">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-sm font-semibold text-navy">{b.title}</h3>
                      <button type="button" onClick={() => copy(`block-${b.title}`, b.text)} className="inline-flex items-center gap-1 text-xs font-medium text-navy/70 hover:text-cobalt print:hidden">
                        {copied === `block-${b.title}` ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied === `block-${b.title}` ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <p className="mt-2 whitespace-pre-line text-sm text-navy/85">{b.text}</p>
                  </div>
                ))}
              </div>
            )}
            {result.steps && (
              <div className="mt-5">
                <h3 className="text-sm font-semibold text-navy">Calculation steps</h3>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-navy/85">{result.steps.map((s, i) => <li key={i} className="break-words font-mono text-xs leading-5">{s}</li>)}</ol>
              </div>
            )}
            {!!result.notes?.length && <ul className="mt-4 space-y-1 text-xs text-navy/65">{result.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
            {result.methods && (
              <div className="mt-5 rounded-lg border border-line p-4">
                <h3 className="text-sm font-semibold text-navy">Copy-ready methods text</h3>
                <p className="mt-2 text-sm text-navy/85">{result.methods}</p>
                <button type="button" onClick={() => copy("methods", result.methods!)} className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                  {copied === "methods" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied === "methods" ? "Copied" : "Copy text"}
                </button>
              </div>
            )}
            {canExplain(tool) && resultValues && (
              <AiResultHelp key={JSON.stringify(resultValues)} slug={tool.slug} values={resultValues} justify={canJustify(tool)} studies={studies}
                autoRun={aiAuto} onAutoRun={() => setAiAuto(null)}
                onNeedSignIn={(kind, then) => auth.ask("to use AI on your result", { then: kind }, () => { reloadStudies(); then(); })} />
            )}
            <div className="mt-5 flex flex-wrap gap-2 print:hidden">
              <button type="button" onClick={() => copy("result", resultText)} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                {copied === "result" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied === "result" ? "Copied" : "Copy results"}
              </button>
              <More label="Download" buttonClassName="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt" className="gap-2">
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                  <Printer className="h-3.5 w-3.5" /> Print or save as PDF
                </button>
                {result.docx ? (
                  <button type="button" onClick={downloadDocx} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                    <ServiceIcon kind="word" /> {result.docx.label}
                  </button>
                ) : (
                  <button type="button" onClick={download} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                    <Download className="h-3.5 w-3.5" /> Download Word (.doc)
                  </button>
                )}
                {result.xlsx && (
                  <button type="button" onClick={downloadXlsx} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                    <ServiceIcon kind="spreadsheet" /> {result.xlsx.label}
                  </button>
                )}
                {result.csv && (
                  <button type="button" onClick={() => downloadCsv()} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                    <ServiceIcon kind="spreadsheet" /> Download CSV
                  </button>
                )}
                {result.extraCsv?.map((f) => (
                  <button key={f.filename} type="button" onClick={() => downloadCsv(f)} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">
                    <ServiceIcon kind="spreadsheet" /> {f.label}
                  </button>
                ))}
              </More>
            </div>
            <div className="mt-5 rounded-lg border border-line p-4 print:hidden">
              <h3 className="text-sm font-semibold text-navy">Use in a research project</h3>
              {studies.length === 0 ? (
                <p className="mt-1 text-sm text-navy/70">
                  <button type="button" onClick={() => auth.ask("to save results to a project", { then: "calc" }, reloadStudies)} className="font-medium text-cobalt underline">Sign in or create a free account</button> to save results to a project or insert the methods text into your protocol.
                </p>
              ) : (
                <>
                  <label htmlFor="study-pick" className="mt-2 block text-xs font-medium text-navy/70">Project</label>
                  <select id="study-pick" value={studyId} onChange={(e) => setStudyId(e.target.value)} className="mt-1 w-full rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy">
                    {studies.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                  </select>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => toStudy("save")} className="inline-flex items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">
                      <FolderPlus className="h-3.5 w-3.5" /> Save to project
                    </button>
                    {result.methods && (
                      <button type="button" disabled={busy} onClick={() => toStudy("insert")} className="inline-flex items-center gap-1.5 rounded-md border border-navy/25 px-3 py-1.5 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt disabled:opacity-50">
                        <FilePlus2 className="h-3.5 w-3.5" /> Add methods text to protocol
                      </button>
                    )}
                  </div>
                  {result.apply && result.apply.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {result.apply.map((a, i) => (
                        <button key={i} type="button" disabled={busy} onClick={() => toStudy(i)} className="inline-flex items-center gap-1.5 rounded-md border border-cobalt px-3 py-1.5 text-xs font-medium text-cobalt-dark hover:bg-soft disabled:opacity-50">
                          <FilePlus2 className="h-3.5 w-3.5" /> {a.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <Hint className="mt-2" label="What inserting does">
                    <p>Inserting adds to the Statistics section of the draft protocol and never overwrites your text. It is recalculated on the server from your inputs.</p>
                  </Hint>
                  {status && <p role="status" className={`mt-2 text-sm ${status.ok ? "text-teal-ink" : "text-red-700"}`}>{status.text}</p>}
                </>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function FragmentRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="pr-2 text-xs font-medium text-navy/70">{label}</span>
      {children}
    </>
  );
}

/** Shown when a signed-out visitor presses Build on a tool that needs an account, under the sign-in panel. The account is free. */
function SignInPrompt({ name, onSignIn }: { name: string; onSignIn: () => void }) {
  return (
    <div role="status" className="mt-4 rounded-lg border border-cobalt/40 bg-soft/40 p-3 text-sm text-navy">
      <p className="font-medium">Sign in to build and export with the {name}.</p>
      <p className="mt-1 text-navy/75">A ToProt account is free. Your questions stay in this browser while you sign in.</p>
      <p className="mt-2"><button type="button" onClick={onSignIn} className="font-medium text-cobalt underline">Sign in or create a free account</button></p>
    </div>
  );
}

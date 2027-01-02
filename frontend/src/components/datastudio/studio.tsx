"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, Database, FileCode2, FlaskConical, History, Loader2, Pin, Redo2, RotateCcw, Save, Table2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ds";
import { applyAll, OP_LABEL, roundSuffix, type Operation } from "@/lib/datastudio/transform";
import { pythonScript, datasetToCsv } from "@/lib/datastudio/export";
import { METHOD_BY_ID } from "@/lib/datastudio/engine/registry";
import { normalizeTier } from "@/lib/datastudio/entitlements";
import { nRows, type Dataset, type Variable } from "@/lib/datastudio/types";
import type { Limits } from "@/lib/datastudio/server";
import type { ObjectiveOption, PlannedAnalysis } from "@/lib/protocol/objective-links";
import {
  authorizeExport, combineDatasets, deleteAnalysis, deleteDataset, listAnalyses, loadDataset, restoreVersion, runAnalysisAction, saveChart, saveResultChart, saveVersion, updateAnalysis,
  type ExportFormat, type RunLink, type SavedAnalysis, type VersionMeta,
} from "@/app/studies/[id]/data/actions";
import { AnalysisPanel, type AnalysisPreset } from "./analysis-panel";
import { PlannedList } from "./planned-list";
import { FormSyncBanner } from "./form-sync";
import { ProtocolLinks, type ProtocolVarsProp } from "./protocol-links";
import { rolePrefill, roleColumns } from "@/lib/datastudio/protocol-vars";
import { analysisLog, decideSuggestion } from "@/app/studies/[id]/data/log-actions";
import type { LogEntry, Suggestion } from "@/lib/datastudio/log";
import { LogView, SuggestionList } from "./log-view";
import { placeSearch, readPlace } from "@/lib/datastudio/keep-place";
import { plannedItems, prefillParams, type PlannedItem } from "@/lib/datastudio/planned";
import { ResultAi } from "./analyst";
import { CleanPanel } from "./clean-panel";
import { DataGrid } from "./data-grid";
import { VariableView } from "./variables-view";
import { ChecksPanel } from "./checks-panel";
import { MissingView } from "./missing-view";
import { PrepareLine, PreparePanel, useFindings } from "./prepare-panel";
import { AnalyseLine, AnalysePanel } from "./analyse-panel";
import type { CheckRule, SkipRule } from "@/lib/datastudio/checks";
import { cleaningReport } from "@/lib/datastudio/cleaning-report";
import { ProfileView } from "./profile-view";
import { DEFAULT_REPORT, ResultView, type ReportStyle } from "./result-view";
import { Visualize, type ChartPreset } from "./visualize";
import { RunPanel, type RunItem, type RunView } from "./run-panel";
import { chartLabel } from "@/lib/datastudio/chart-ai";
import { download } from "./chart";
import { ExportMenu } from "./export-menu";
import { SaveToCloud } from "@/components/cloud/save-to-cloud";

type Section = "data" | "analyze" | "visualize" | "results";
type DataView = "grid" | "variables" | "profile" | "checks" | "missing" | "clean" | "history";
export type VersionListItem = { id: string; version_no: number; change_description: string; created_at: string; n_rows: number; n_cols: number; checksum: string; creator: string | null; operations: Operation[] };

const SECTIONS: { id: Section; label: string; icon: typeof Database }[] = [
  { id: "data", label: "Data Manager", icon: Database }, { id: "analyze", label: "Statistical Laboratory", icon: FlaskConical },
  { id: "visualize", label: "Visualization Studio", icon: BarChart3 }, { id: "results", label: "Results and Reporting", icon: Table2 },
];

export function DataStudio(props: {
  studyId: string; datasetId: string; datasetName: string; datasets: { id: string; name: string }[]; versions: VersionListItem[];
  canWrite: boolean; isOwner: boolean; initialAnalyses: SavedAnalysis[];
  /** The protocol's objectives a saved result can be linked to (lib/protocol/objective-links.ts). */
  objectives?: ObjectiveOption[];
  /** The protocol's planned analyses, with protocol variable names and this dataset's links to them. */
  plan?: { rows: PlannedAnalysis[]; variableNames: Record<string, string>; mappings: { slug: string; column: string }[] };
  /** Round labels of the forms behind datasets, by dataset id (Baseline, Follow-up). */
  rounds?: Record<string, string>;
  /** The protocol's variables and their links to this dataset's columns. */
  protocolVars?: ProtocolVarsProp;
  /** The dataset's saved checks, and the form's skip logic to suggest checks from. */
  checks?: { rules: CheckRule[]; skips: SkipRule[] };
}) {
  const { studyId, datasetId } = props;
  const router = useRouter();
  const search = useSearchParams();
  const [start] = useState(() => readPlace(search?.toString() ?? ""));
  const [section, setSection] = useState<Section>(start.section);
  const [view, setView] = useState<DataView>("grid");
  const [versionId, setVersionId] = useState<string | null>(null);
  const [base, setBase] = useState<Dataset | null>(null);
  const [meta, setMeta] = useState<VersionMeta | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [ops, setOps] = useState<Operation[]>([]);
  const [redo, setRedo] = useState<Operation[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [desc, setDesc] = useState("");
  const [analyses, setAnalyses] = useState<SavedAnalysis[]>(props.initialAnalyses);
  const [current, setCurrent] = useState<SavedAnalysis | null>(props.initialAnalyses[0] ?? null);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<ReportStyle>(DEFAULT_REPORT);
  const [preset, setPreset] = useState<AnalysisPreset | null>(null);
  // Bumped when a planned analysis is opened, so the form starts fresh on it; clearing the plan keeps what is filled in.
  const [panelKey, setPanelKey] = useState(0);
  // This dataset's protocol links, kept here so links made in the Variables view reach planned analyses and form filling at once.
  // Rows picked by a check or a quality issue, shown alone in the grid until cleared.
  const [only, setOnly] = useState<{ label: string; rows: number[] } | null>(null);
  const showRows = (label: string, rows: number[]) => { setOnly({ label, rows }); setView("grid"); };
  const [links, setLinks] = useState(props.protocolVars?.links ?? props.plan?.mappings ?? []);
  // "Prepare with AI": the panel beside the data, the form it can point to, and the column it just added.
  const [preparing, setPreparing] = useState(start.panel === "prepare");
  // "Analyse with AI": the panel beside the Statistical Laboratory.
  const [analysing, setAnalysing] = useState(start.panel === "analyse");
  // A figure Analyse with AI proposed, opened in the Visualization Studio to draw from the data.
  const [vizPreset, setVizPreset] = useState<(ChartPreset & { at: number }) | null>(null);
  const [cleanForm, setCleanForm] = useState<Operation["op"]>("compute");
  const [focus, setFocus] = useState<{ name: string; at: number } | null>(null);
  const [rules, setRules] = useState(props.checks?.rules ?? []);
  const latest = props.versions[0];
  const viewingOld = !!versionId && versionId !== latest?.id;

  const accept = useCallback((r: Awaited<ReturnType<typeof loadDataset>>) => {
    setLoading(false);
    if (!r.ok) { setMsg({ kind: "error", text: r.error }); return; }
    setBase(r.data.dataset); setMeta(r.data.version); setLimits(r.data.limits); setVersionId(r.data.version.id); setOps([]); setRedo([]);
  }, []);
  /** Loads a version (the current one by default). Called from event handlers. After a save the screen stays, with what was chosen on it. */
  const load = useCallback(async (vid?: string, stay = false) => {
    if (!stay) { setLoading(true); setMsg(null); }
    accept(await loadDataset(studyId, datasetId, vid));
  }, [studyId, datasetId, accept]);
  useEffect(() => {
    let live = true;
    loadDataset(studyId, datasetId).then((r) => { if (live) accept(r); });
    return () => { live = false; };
  }, [studyId, datasetId, accept]);

  const working = useMemo(() => {
    if (!base) return { data: null as Dataset | null, error: null as string | null };
    try { return { data: applyAll(base, ops).dataset, error: null }; } catch (e) { return { data: base, error: (e as Error).message }; }
  }, [base, ops]);
  const data = working.data;
  const editable = props.canWrite && !viewingOld;
  // Columns made by the unsaved steps, marked in the grid. Undoing a step or saving clears its mark.
  const added = useMemo(() => {
    const had = new Set(base?.variables.map((v) => v.name)), renamed = new Set(ops.flatMap((o) => (o.op === "rename" ? [o.to] : [])));
    return new Set(data?.variables.map((v) => v.name).filter((x) => !had.has(x) && !renamed.has(x)));
  }, [base, data, ops]);
  const panelOpen = preparing && editable && section === "data";
  const analyseOpen = analysing && editable && section === "analyze";
  const sideOpen = panelOpen || analyseOpen;
  // The section and the open side panel are kept in the address, so a reload (a phone reloading the tab, or the page answering after
  // ToProt was updated) comes back to the same place. Read once, from the address the page was opened with.
  useEffect(() => {
    const next = placeSearch(window.location.search, { section, panel: analyseOpen ? "analyse" : panelOpen ? "prepare" : null });
    if (next !== window.location.search) window.history.replaceState(window.history.state, "", `${window.location.pathname}${next}${window.location.hash}`);
  }, [section, analyseOpen, panelOpen]);

  const prepareProtocol = useMemo(() => (props.protocolVars ? { ...props.protocolVars, links } : null), [props.protocolVars, links]);
  const showColumn = (name: string) => { setOnly(null); setView("grid"); setFocus((f) => ({ name, at: (f?.at ?? 0) + 1 })); };

  useEffect(() => {
    if (!ops.length) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [ops.length]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (saving || !(e.ctrlKey || e.metaKey) || (e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.key === "z" && !e.shiftKey && ops.length) { e.preventDefault(); undo(); }
      else if ((e.key === "y" || (e.key === "z" && e.shiftKey)) && redo.length) { e.preventDefault(); redoOne(); }
      else if (e.key === "s" && ops.length && editable) { e.preventDefault(); void save(); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  function addOps(o: Operation[]) {
    // Merge consecutive cell edits into one step so the history stays readable.
    setOps((cur) => {
      const last = cur[cur.length - 1];
      if (o.length === 1 && o[0].op === "set_cells" && last?.op === "set_cells" && last.edits.length + o[0].edits.length <= 5000) return [...cur.slice(0, -1), { op: "set_cells", edits: [...last.edits, ...o[0].edits] }];
      return [...cur, ...o];
    });
    setRedo([]);
  }
  function undo() { setOps((cur) => { if (!cur.length) return cur; setRedo((r) => [cur[cur.length - 1], ...r]); return cur.slice(0, -1); }); }
  function redoOne() { setRedo((r) => { if (!r.length) return r; setOps((cur) => [...cur, r[0]]); return r.slice(1); }); }
  async function save() {
    if (!meta || !ops.length || saving) return;
    setSaving(true);
    try {
      const r = await saveVersion(studyId, datasetId, meta.id, ops, desc);
      if (!r.ok) { setMsg({ kind: "error", text: r.error }); return; }
      setMsg({ kind: "ok", text: `Saved as version ${r.data.versionNo}.` }); setDesc("");
      router.refresh();
      await load(undefined, true);
    } finally { setSaving(false); }
  }
  const canExport = useCallback(async (f: ExportFormat, what = "file") => {
    const r = await authorizeExport(studyId, f, `${props.datasetName}: ${what}`);
    if (!r.ok) setMsg({ kind: "error", text: r.error });
    return r.ok;
  }, [studyId, props.datasetName]);

  // The results panel: opens as soon as an analysis or a figure is asked for, with its progress, then the result or the figure.
  const [runs, setRuns] = useState<RunItem[]>([]);
  const [runView, setRunView] = useState<RunView>("side");
  const [runFocus, setRunFocus] = useState<string | null>(null);
  const wide = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
  /** Adds a run and shows the panel. From the Analyse with AI plan on a phone it starts small, because the plan shows each run too. */
  function startRun(item: Omit<RunItem, "id"> & { id?: string }, small = false): string {
    const id = item.id ?? crypto.randomUUID();
    setRuns((r) => [...r, { ...item, id }].slice(-8));
    setRunFocus(id); setRunView(small && !wide() ? "min" : "side");
    return id;
  }
  const finishRun = (id: string, patch: Partial<RunItem>) => setRuns((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  // A meta-analysis says what it is doing, because the forest plot is what people wait for.
  const runProgress = (method: string) => (method === "meta_analysis" ? "Pooling the studies and drawing the forest plot…" : undefined);
  const methodTitle = (method: string) => METHOD_BY_ID.get(method)?.label ?? "Analysis";

  async function run(method: string, params: Record<string, unknown>, link?: RunLink) {
    if (!meta) return;
    if (ops.length) { setMsg({ kind: "error", text: "Save or discard your unsaved data changes first. Analyses always run on a saved version, so they can be reproduced." }); return; }
    setRunning(true); setMsg(null);
    const id = startRun({ kind: "analysis", title: methodTitle(method), status: "running", progress: runProgress(method) });
    const r = await runAnalysisAction(studyId, datasetId, meta.id, method, params, link).catch(() => ({ ok: false as const, error: "The analysis did not get through. Check your connection and try again." }));
    setRunning(false);
    if (!r.ok) { finishRun(id, { status: "error", error: r.error }); return; }
    // A re-run's pin moves to the new result, so the replaced one shows unpinned straight away. The result shows in the panel, so the
    // person stays where they are.
    setAnalyses((a) => [r.data, ...a.map((x) => (x.id === link?.replaces && r.data.pinned ? { ...x, pinned: false } : x))]); setCurrent(r.data);
    finishRun(id, { status: "done", analysisId: r.data.id, title: r.data.title });
    if (link?.objectiveRef) setPreset(null);
  }

  const objectiveName = (ref: string) => { const o = props.objectives?.find((x) => x.ref === ref); return o ? o.short : "an objective"; };
  const planned = useMemo(() => (data && props.plan?.rows.length ? plannedItems({
    plan: props.plan.rows, columns: data.variables.map((v) => v.name), mappings: links, variableNames: props.plan.variableNames,
    analyses: analyses.filter((a) => a.status === "completed"), currentVersionId: latest?.id ?? null,
  }) : []), [data, props.plan, analyses, latest?.id, links]);
  const roles = useMemo(() => (data && props.protocolVars ? roleColumns(props.protocolVars.vars, links, data.variables.map((v) => v.name)) : null), [data, props.protocolVars, links]);
  const preparePlan = useMemo(() => (planned.length ? { items: planned, objectives: props.objectives ?? [], roles } : null), [planned, props.objectives, roles]);
  const found = useFindings(editable ? data : null, props.checks?.skips, rules, prepareProtocol, preparePlan);
  function runPlanned(it: PlannedItem) {
    if (!it.methodId) return;
    const note = [it.outcomeName && `${it.outcomeName}`, it.exposureName && `by ${it.exposureName}`].filter(Boolean).join(" ");
    setPanelKey((k) => k + 1);
    setPreset({ method: it.methodId, params: prefillParams(it.methodId, it.outcomeColumn, it.exposureColumn), objectiveRef: it.objectiveRef || null, objectiveLabel: objectiveName(it.objectiveRef), note });
    setSection("analyze");
  }
  /** Runs one proposal of Analyse with AI as an ordinary analysis linked to its objective, staying on the panel. */
  async function runProposal(x: { method: string; params: Record<string, unknown>; objectiveRef: string | null; reason?: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
    if (!meta) return { ok: false, error: "The dataset is still loading." };
    if (ops.length) return { ok: false, error: "Save or discard your unsaved data changes first." };
    const id = startRun({ kind: "analysis", title: methodTitle(x.method), status: "running", progress: runProgress(x.method) }, true);
    const r = await runAnalysisAction(studyId, datasetId, meta.id, x.method, x.params, { ...(x.objectiveRef ? { objectiveRef: x.objectiveRef } : {}), ...(x.reason ? { why: x.reason } : {}) })
      .catch(() => ({ ok: false as const, error: "The analysis did not get through. Check your connection and try again." }));
    if (!r.ok) { finishRun(id, { status: "error", error: r.error }); return { ok: false, error: r.error }; }
    setAnalyses((a) => [r.data, ...a]); setCurrent(r.data);
    finishRun(id, { status: "done", analysisId: r.data.id, title: r.data.title });
    return { ok: true, id: r.data.id };
  }
  async function refreshAnalyses() { const r = await listAnalyses(studyId, datasetId); if (r.ok) setAnalyses(r.data); }

  // The analysis log and the suggestions waiting in each step, read again when the person moves between steps or saves something.
  const [log, setLog] = useState<{ entries: LogEntry[]; suggestions: Suggestion[] } | null>(null);
  const logKey = `${section}|${preparing}|${analyses.length}|${props.versions.length}`;
  useEffect(() => {
    let live = true;
    void analysisLog(studyId, datasetId).then((r) => { if (live && r.ok) setLog(r.data); }).catch(() => {});
    return () => { live = false; };
  }, [studyId, datasetId, logKey]);
  const waiting = (to: Suggestion["to_step"]) => (props.canWrite ? (log?.suggestions ?? []).filter((x) => x.status === "open" && x.to_step === to) : []);
  async function decide(x: Suggestion, status: "opened" | "dismissed") {
    setLog((l) => (l ? { ...l, suggestions: l.suggestions.map((y) => (y.id === x.id ? { ...y, status } : y)) } : l));
    const r = await decideSuggestion(studyId, x.id, status);
    if (!r.ok) setMsg({ kind: "error", text: r.error });
  }
  function openSuggestion(x: Suggestion) {
    if (!x.method || !x.params) return;
    void decide(x, "opened");
    setPanelKey((k) => k + 1);
    setPreset({ method: x.method, params: x.params, objectiveRef: null, objectiveLabel: "", note: x.why || x.title, from: `Suggested by the results chat: ${x.title}` });
  }

  const tier = normalizeTier(limits?.method_tier);
  const versionOf = (vid: string) => props.versions.find((v) => v.id === vid);

  return (
    <div className="space-y-4">
      {/* Workspace bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-card">
        <label className="flex items-center gap-2 text-sm"><span className="sr-only">Dataset</span>
          <select value={datasetId} onChange={(e) => { if (!ops.length || confirm("Discard unsaved changes?")) router.push(`/studies/${studyId}/data/${e.target.value}`); }} className="rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm font-medium">
            {props.datasets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-soft">Version
          <select value={versionId ?? ""} onChange={(e) => { if (!ops.length || confirm("Discard unsaved changes?")) void load(e.target.value); }} className="rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm">
            {props.versions.map((v) => <option key={v.id} value={v.id}>v{v.version_no}{v.id === latest?.id ? " (current)" : ""}</option>)}
          </select>
        </label>
        {data && <span className="type-caption">{nRows(data).toLocaleString("en-GB")} rows × {data.variables.length} variables{meta ? ` · checksum ${meta.checksum.slice(0, 10)}` : ""}</span>}
        {limits && <span className="type-caption">Plan: {limits.plan}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {ops.length > 0 && <span className="rounded-full bg-warning-bg px-2 py-0.5 text-xs font-medium text-warning-ink">{ops.length} unsaved step{ops.length === 1 ? "" : "s"}</span>}
          <button type="button" onClick={undo} disabled={!ops.length || saving} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)" className="rounded-control p-2 text-ink-soft hover:bg-hover disabled:opacity-40"><Undo2 className="h-4 w-4" /></button>
          <button type="button" onClick={redoOne} disabled={!redo.length || saving} aria-label="Redo (Ctrl+Y)" title="Redo (Ctrl+Y)" className="rounded-control p-2 text-ink-soft hover:bg-hover disabled:opacity-40"><Redo2 className="h-4 w-4" /></button>
          {editable && ops.length > 0 && <input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} placeholder="Describe this change (optional)" aria-label="Change description" className="w-56 rounded-control border border-line-strong px-2 py-1.5 text-sm" />}
          {editable && <Button size="sm" onClick={save} loading={saving} disabled={!ops.length}><Save className="h-4 w-4" aria-hidden="true" />Save version</Button>}
        </div>
      </div>
      <FormSyncBanner studyId={studyId} datasetId={datasetId} canWrite={props.canWrite} busy={ops.length > 0 || viewingOld}
        onUpdated={async (text) => { setMsg({ kind: "ok", text }); router.refresh(); await load(); }} />
      {viewingOld && <p className="rounded-control border border-info-line bg-info-bg p-2 text-sm text-info-ink">You are viewing version {meta?.version_no}, an earlier version. It is read-only; restore it from History to continue from it.</p>}
      {msg && <p role={msg.kind === "error" ? "alert" : "status"} className={`rounded-control border p-2 text-sm ${msg.kind === "error" ? "border-danger-line bg-danger-bg text-danger-ink" : "border-success-line bg-success-bg text-success-ink"}`}>{msg.text}</p>}
      {working.error && <p role="alert" className="rounded-control border border-danger-line bg-danger-bg p-2 text-sm text-danger-ink">{working.error} Undo the last step.</p>}

      <div className={`grid gap-4 ${sideOpen ? "lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[200px_minmax(0,1fr)_380px]" : "lg:grid-cols-[200px_1fr]"}`}>
        <nav aria-label="Data Studio sections" className={`flex gap-1 overflow-x-auto ${sideOpen ? "lg:col-span-2 xl:col-span-1 xl:flex-col" : "lg:flex-col"}`}>
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" onClick={() => setSection(s.id)} aria-current={section === s.id ? "page" : undefined}
              className={`flex items-center gap-2 whitespace-nowrap rounded-control px-3 py-2 text-left text-sm font-medium ${section === s.id ? "bg-surface-soft text-primary-hover" : "text-ink-soft hover:bg-hover"}`}>
              <s.icon className="h-4 w-4 flex-none" aria-hidden="true" />{s.label}
            </button>
          ))}
        </nav>

        <main className="min-w-0 rounded-card border border-line bg-surface p-4 shadow-card" aria-busy={loading || saving} inert={saving}>
          {loading || !data ? (
            <p className="flex items-center gap-2 text-sm text-ink-soft" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Loading and verifying the dataset…</p>
          ) : section === "data" ? (
            <div className="space-y-4">
              {editable && <PrepareLine found={found.length} open={panelOpen} onToggle={() => { if (!panelOpen) setView("grid"); setPreparing(!panelOpen); }} />}
              <div role="tablist" aria-label="Data views" className="flex flex-wrap gap-1 border-b border-line">
                {([["grid", "Data"], ["variables", "Variables"], ["profile", "Quality profile"], ["checks", "Checks"], ["missing", "Missing data"], ["clean", "Clean and transform"], ["history", "History"]] as [DataView, string][]).map(([k, l]) => (
                  <button key={k} role="tab" type="button" aria-selected={view === k} onClick={() => setView(k)} className={`px-3 py-2 text-sm font-medium ${view === k ? "border-b-2 border-primary text-primary-hover" : "text-ink-soft hover:text-ink"}`}>{l}</button>
                ))}
                <ExportMenu dataset={data} baseName={`${props.datasetName} v${meta?.version_no}`} canExport={(f) => canExport(f, "dataset")}
                  onDone={(notes) => setMsg({ kind: "ok", text: notes.length ? `Exported. ${notes.join(" ")}` : "Exported." })} />
                <SaveToCloud label="Save CSV to cloud" convert="spreadsheet" make={async () => (await canExport("csv", "dataset")) ? { blob: new Blob([datasetToCsv(data)], { type: "text/csv" }), name: `${props.datasetName} v${meta?.version_no}.csv` } : null} />
              </div>
              {view === "grid" && <DataGrid dataset={data} editable={editable} onOps={addOps} only={only} onClearOnly={() => setOnly(null)} added={added} focus={focus} />}
              {view === "variables" && props.protocolVars && <ProtocolLinks studyId={studyId} datasetId={datasetId} columns={data.variables.map((v) => v.name)} protocol={{ ...props.protocolVars, links }} canWrite={props.canWrite} onChange={setLinks} />}
              {view === "variables" && <VariableView key={`${versionId}-${ops.length}`} studyId={studyId} dataset={data} editable={editable} onOps={addOps} />}
              {view === "profile" && <ProfileView dataset={data} datasetName={props.datasetName} canExport={(f) => canExport(f, "dictionary")} onShowRows={showRows} />}
              {view === "checks" && <ChecksPanel studyId={studyId} datasetId={datasetId} dataset={data} rules={rules} onRules={setRules} skips={props.checks?.skips ?? []} canWrite={props.canWrite} editable={editable} onShowRows={showRows} onOps={addOps} />}
              {view === "missing" && <MissingView dataset={data} onShowRows={showRows} />}
              {view === "clean" && (editable ? <CleanPanel key={cleanForm} start={cleanForm} dataset={data} onAdd={(o) => addOps([o])} combine={limits && !limits.can_combine ? <p className="type-caption rounded-control border border-line p-2">Merging and appending datasets is part of Pro and above.</p> : <Combine studyId={studyId} datasetId={datasetId} datasets={props.datasets} rounds={props.rounds ?? {}} busy={!!ops.length} onDone={async (t) => { setMsg({ kind: "ok", text: t }); router.refresh(); await load(); }} onError={(t) => setMsg({ kind: "error", text: t })} />} /> : <p className="type-support">Cleaning needs editor access to the current version.</p>)}
              {view === "history" && (
                <div className="space-y-4">
                  {ops.length > 0 && (
                    <section><h3 className="type-card">Unsaved steps</h3>
                      <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-ink-soft">{ops.map((o, i) => <li key={i}>{OP_LABEL[o.op]} <code className="text-xs text-ink-muted">{JSON.stringify(o).slice(0, 140)}</code></li>)}</ol>
                    </section>
                  )}
                  <CleaningReport versions={props.versions} data={data} datasetName={props.datasetName} />
                  <section><h3 className="type-card">Saved versions</h3>
                    <ul className="mt-2 divide-y divide-line rounded-control border border-line">
                      {props.versions.map((v) => (
                        <li key={v.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm">
                          <div className="min-w-0">
                            <p className="font-medium text-ink">Version {v.version_no}{v.id === latest?.id && <span className="ml-2 rounded-full bg-success-bg px-2 py-0.5 text-xs text-success-ink">current</span>}</p>
                            <p className="text-ink-soft">{v.change_description || "No description"}</p>
                            <p className="type-caption">{new Date(v.created_at).toLocaleString("en-GB")}{v.creator ? ` by ${v.creator}` : ""} · {v.n_rows.toLocaleString("en-GB")} × {v.n_cols} · SHA-256 {v.checksum.slice(0, 12)}…</p>
                            {v.operations.length > 0 && <details className="mt-1"><summary className="cursor-pointer text-xs text-primary">{v.operations.length} step(s)</summary><ol className="mt-1 list-decimal pl-5 text-xs text-ink-muted">{v.operations.map((o, i) => <li key={i}>{OP_LABEL[o.op]}: <code>{JSON.stringify(o).slice(0, 160)}</code></li>)}</ol></details>}
                          </div>
                          <div className="flex gap-2">
                            <button type="button" className="text-xs text-primary hover:underline" onClick={() => void load(v.id)}>View</button>
                            {props.canWrite && v.id !== latest?.id && <button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={async () => { const r = await restoreVersion(studyId, datasetId, v.id); if (!r.ok) setMsg({ kind: "error", text: r.error }); else { setMsg({ kind: "ok", text: `Restored as version ${r.data.versionNo}.` }); router.refresh(); await load(); } }}><RotateCcw className="h-3 w-3" aria-hidden="true" />Restore</button>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                  {props.isOwner && <DeleteDataset studyId={studyId} datasetId={datasetId} name={props.datasetName} onError={(t) => setMsg({ kind: "error", text: t })} />}
                </div>
              )}
            </div>
          ) : section === "analyze" ? (
            <div className="space-y-4">
              <SuggestionList items={waiting("analyse")} onOpen={openSuggestion} onDismiss={(x) => void decide(x, "dismissed")} />
              {editable && <AnalyseLine open={analyseOpen} planned={planned.filter((i) => i.state === "not_run").length} onToggle={() => setAnalysing(!analyseOpen)} />}
              <PlannedList items={planned} objectives={props.objectives ?? []} canRun={props.canWrite && !ops.length && !viewingOld} studyId={studyId}
                onRun={runPlanned}
                onOpen={(it) => { if (it.result) { const a = analyses.find((x) => x.id === it.result!.id); if (a) { setCurrent(a); setSection("results"); } } }}
                onRerun={(it) => { const a = it.result && analyses.find((x) => x.id === it.result!.id); if (a) void run(a.method, a.config, { replaces: a.id }); }} />
              <AnalysisPanel key={panelKey} dataset={data} tier={tier} plan={limits?.plan} canRun={props.canWrite && !ops.length} unsaved={ops.length} saving={saving} onSave={save} running={running} onRun={run}
                preset={preset} onClearPreset={() => setPreset(null)} roleDefaults={roles?.outcome ? (m) => rolePrefill(m, roles) : undefined} roles={roles && (roles.exposures.length || roles.covariates.length) ? roles : null}
                recent={[...analyses].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at)).map((a) => ({ id: a.id, title: a.title, method: a.method, config: a.config }))} />
            </div>
          ) : section === "visualize" ? (
            <Visualize key={vizPreset?.at ?? 0} preset={vizPreset}
              onFigure={(e) => { if (e.stage === "start") startRun({ id: e.id, kind: "figure", title: e.title, status: "running" }); else if (e.stage === "done") finishRun(e.id, { status: "done", spec: e.spec, reason: e.reason, title: `Figure: ${chartLabel(e.spec.kind)}` }); else finishRun(e.id, { status: "error", error: e.error }); }} ai={editable && meta ? { studyId, datasetId, versionId: meta.id, freePlan: limits?.plan === "free" } : null} dataset={data} canExport={(f) => canExport(f, "chart")} canSave={props.canWrite && !!meta} objectives={props.objectives ?? []}
              onSave={async (spec, title, objectiveRef) => { const r = await saveChart(studyId, datasetId, meta!.id, spec.chart.kind, title, spec, objectiveRef); setMsg(r.ok ? { kind: "ok", text: "Chart saved to the project. In Writing, use Insert Data Studio chart to place it as a linked figure." } : { kind: "error", text: r.error }); }} />
          ) : (
            <div className="space-y-4">
            <LogView entries={log?.entries ?? null} />
            <Results studyId={studyId} analyses={analyses} current={current} setCurrent={setCurrent} report={report} setReport={setReport} canWrite={props.canWrite} isOwner={props.isOwner}
              versionOf={versionOf} latestId={latest?.id} canExport={canExport} datasetName={props.datasetName} variables={data?.variables}
              onPin={async (a) => { await updateAnalysis(studyId, a.id, { pinned: !a.pinned }); await refreshAnalyses(); }}
              objectives={props.objectives ?? []}
              onLink={async (a, ref) => { const r = await updateAnalysis(studyId, a.id, { objective_ref: ref }); if (!r.ok) setMsg({ kind: "error", text: r.error }); await refreshAnalyses(); }}
              onDelete={async (a) => { if (!confirm("Delete this saved result? This cannot be undone.")) return; const r = await deleteAnalysis(studyId, a.id); if (!r.ok) setMsg({ kind: "error", text: r.error }); else { setCurrent(null); await refreshAnalyses(); } }}
              onRerun={async (a) => { if (!meta) return; setSection("results"); await run(a.method, a.config, { replaces: a.id }); }}
              onEdit={(a) => {
                const ref = (a as SavedAnalysis & { objective_ref?: string | null }).objective_ref ?? null;
                setPanelKey((k) => k + 1);
                setPreset({ method: a.method, params: a.config, objectiveRef: ref, objectiveLabel: ref ? objectiveName(ref) : "", note: a.result?.why ?? "", from: `Settings of "${a.title}". Change them, then run; the new result is saved beside the old one` });
                setSection("analyze");
              }} />
            </div>
          )}
        </main>
        {data && editable && meta && (
          <AnalysePanel key={`analyse-${meta.id}`} open={analyseOpen} onClose={() => setAnalysing(false)} studyId={studyId} datasetId={datasetId} versionId={meta.id} dataset={data} tier={tier} freePlan={limits?.plan === "free"}
            objectives={props.objectives ?? []} planned={planned} roles={roles} canRun={props.canWrite && !viewingOld} unsaved={ops.length}
            onChange={(x) => { setPanelKey((k) => k + 1); setPreset({ method: x.method, params: x.params, objectiveRef: x.objectiveRef, objectiveLabel: x.objectiveRef ? objectiveName(x.objectiveRef) : "", note: x.reason }); }}
            onRun={runProposal} onDraw={(f) => { setVizPreset({ spec: f.spec, objectiveRef: f.objectiveRef, reason: f.reason, at: Date.now() }); startRun({ kind: "figure", title: `Figure: ${chartLabel(f.spec.kind)}`, status: "done", spec: f.spec, reason: f.reason }); }} onOpen={(id) => { const a = analyses.find((x) => x.id === id); if (a) { setCurrent(a); setSection("results"); } }} />
        )}
        {data && editable && meta && (
          <PreparePanel key={meta.id} open={panelOpen} onClose={() => setPreparing(false)} studyId={studyId} datasetId={datasetId} versionId={meta.id} ops={ops} dataset={data} freePlan={limits?.plan === "free"} found={found}
            skips={props.checks?.skips ?? []} rules={rules} onRules={setRules} protocol={prepareProtocol} plan={preparePlan}
            onAdd={(o, name) => { addOps(o); showColumn(name); }} onShowColumn={showColumn} onShowRows={showRows}
            suggestions={waiting("prepare")} onSuggestion={(x, status) => void decide(x, status)}
            onGo={(to) => {
              if (to === "analysis") { setSection("analyze"); return; }
              if (to === "variables" || to === "checks") { setView(to); return; }
              setCleanForm(to === "combine_datasets" ? "compute" : to); setView("clean");
            }} />
        )}
      {runs.length > 0 && (
        <RunPanel items={runs} view={runView} focus={runFocus} onView={setRunView} onFocus={setRunFocus} dataset={data} besidePanel={sideOpen}
          onClose={() => { setRuns([]); setRunFocus(null); }}
          onOpen={(x) => {
            setRunView("min");
            if (x.kind === "analysis") { const a = analyses.find((y) => y.id === x.analysisId); if (a) setCurrent(a); setSection("results"); return; }
            if (x.spec) setVizPreset({ spec: x.spec, objectiveRef: null, reason: x.reason ?? "", at: Date.now() });
            setSection("visualize");
          }}
          renderAnalysis={(id) => {
            const a = analyses.find((y) => y.id === id);
            if (!a?.result) return null;
            return (
              <div className="space-y-4">
                <ResultAi key={a.id} studyId={studyId} analysisId={a.id} canUse={props.canWrite} objective={(props.objectives ?? []).find((o) => o.ref === a.objective_ref) ?? null}
                  objectiveResults={a.objective_ref ? analyses.filter((y) => y.status === "completed" && y.objective_ref === a.objective_ref).length : 0} />
                <ResultView result={a.result} style={report} canExport={(f) => canExport(f, a.title)} figuresFirst={a.method === "meta_analysis"}
                  onSaveChart={props.canWrite ? async (i) => { const r = await saveResultChart(studyId, a.id, i); return r.ok ? null : r.error; } : undefined} />
              </div>
            );
          }} />
      )}
      </div>
    </div>
  );
}

function Results(p: {
  studyId: string;
  analyses: SavedAnalysis[]; current: SavedAnalysis | null; setCurrent: (a: SavedAnalysis) => void; report: ReportStyle; setReport: (r: ReportStyle) => void;
  canWrite: boolean; isOwner: boolean; versionOf: (id: string) => VersionListItem | undefined; latestId?: string; datasetName: string;
  canExport: (f: ExportFormat, what?: string) => Promise<boolean>; onPin: (a: SavedAnalysis) => void; onDelete: (a: SavedAnalysis) => void; onRerun: (a: SavedAnalysis) => void;
  /** Opens the Statistical Laboratory on this result's settings, for example to change how its adjusted factors were chosen. */
  onEdit: (a: SavedAnalysis) => void;
  objectives: ObjectiveOption[]; onLink: (a: SavedAnalysis, ref: string | null) => void;
  /** The current version's variables, so the Python script treats missing-value codes as missing. */
  variables?: Variable[];
}) {
  const sorted = [...p.analyses].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at));
  if (!sorted.length) return <p className="type-support">No results yet. Run an analysis in the Statistical Laboratory.</p>;
  // Look the chosen result up in the fresh list, so a pin or an objective link shows as soon as the list reloads.
  const cur = (p.current && sorted.find((a) => a.id === p.current?.id)) ?? p.current ?? sorted[0];
  const v = cur ? p.versionOf(cur.version_id) : undefined;
  return (
    <div className="grid gap-5 xl:grid-cols-[200px_1fr]">
      {/* On a phone the history is a menu, so the chosen result starts at the top of the screen. */}
      <label className="block xl:hidden">
        <span className="type-label">Saved result</span>
        <select value={cur?.id ?? ""} onChange={(e) => { const a = sorted.find((x) => x.id === e.target.value); if (a) p.setCurrent(a); }} className="mt-1 w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-sm">
          {sorted.map((a) => <option key={a.id} value={a.id}>{a.pinned ? "Pinned: " : ""}{a.title} · v{p.versionOf(a.version_id)?.version_no ?? "?"} · {new Date(a.created_at).toLocaleDateString("en-GB")}</option>)}
        </select>
      </label>
      <aside aria-label="Analysis history" className="hidden space-y-2 xl:block">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><History className="h-4 w-4" aria-hidden="true" />History</h3>
        <ul className="max-h-[70vh] space-y-1 overflow-y-auto">
          {sorted.map((a) => (
            <li key={a.id}><button type="button" onClick={() => p.setCurrent(a)} aria-current={cur?.id === a.id ? "true" : undefined} className={`w-full rounded-control px-2 py-1.5 text-left text-sm ${cur?.id === a.id ? "bg-surface-soft" : "hover:bg-hover"}`}>
              <span className="flex items-center gap-1 font-medium text-ink">{a.pinned && <Pin className="h-3 w-3 text-primary" aria-label="Pinned" />}{a.title}</span>
              <span className="type-caption">{METHOD_BY_ID.get(a.method)?.label} · v{p.versionOf(a.version_id)?.version_no ?? "?"}{a.version_id !== p.latestId ? " (older data)" : ""} · {new Date(a.created_at).toLocaleDateString("en-GB")}</span>
            </button></li>
          ))}
        </ul>
      </aside>
      {cur?.result && (
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-control border border-line bg-canvas p-2 text-sm">
            <label className="flex items-center gap-1">Decimals<select value={p.report.decimals} onChange={(e) => p.setReport({ ...p.report, decimals: Number(e.target.value) })} className="rounded border border-line-strong px-1 py-0.5">{[1, 2, 3, 4].map((d) => <option key={d}>{d}</option>)}</select></label>
            <label className="flex items-center gap-1">P-values<select value={p.report.pStyle} onChange={(e) => p.setReport({ ...p.report, pStyle: e.target.value as ReportStyle["pStyle"] })} className="rounded border border-line-strong px-1 py-0.5"><option value="apa">p &lt; 0.001 style</option><option value="exact">Exact</option><option value="stars">With stars</option></select></label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={!p.report.leadingZero} onChange={(e) => p.setReport({ ...p.report, leadingZero: !e.target.checked })} />No leading zero (APA)</label>
            <div className="ml-auto flex gap-3">
              {p.canWrite && <button type="button" className="text-primary hover:underline" onClick={() => p.onPin(cur)}>{cur.pinned ? "Unpin" : "Pin"}</button>}
              {p.canWrite && <button type="button" className="text-primary hover:underline" onClick={() => p.onRerun(cur)} title="Run the same settings on the current version">Re-run on current version</button>}
              {p.canWrite && <button type="button" className="text-primary hover:underline" onClick={() => p.onEdit(cur)} title="Open these settings in the Statistical Laboratory to change them">Change settings</button>}
              <button type="button" className="inline-flex items-center gap-1 text-primary hover:underline" onClick={async () => { if (await p.canExport("python", cur.method)) download(`${cur.title}.py`, pythonScript({ datasetName: p.datasetName, versionNo: v?.version_no ?? 0, checksum: v?.checksum ?? "", method: cur.method, params: cur.config, csvName: `${p.datasetName} v${v?.version_no ?? 0}.csv`, operations: v?.operations, variables: p.variables }), "text/x-python"); }}><FileCode2 className="h-4 w-4" aria-hidden="true" />Python script</button>
              {p.isOwner && <button type="button" aria-label="Delete result" className="text-danger-ink" onClick={() => p.onDelete(cur)}><Trash2 className="h-4 w-4" /></button>}
            </div>
          </div>
          {(p.objectives.length > 0 || cur.objective_ref) && (
            <label className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-soft">Answers</span>
              <select value={cur.objective_ref ?? ""} disabled={!p.canWrite} onChange={(e) => p.onLink(cur, e.target.value || null)}
                className="min-w-0 max-w-full flex-1 rounded border border-line-strong px-2 py-1 sm:flex-none">
                <option value="">No objective</option>
                {p.objectives.map((o) => <option key={o.ref} value={o.ref}>{o.short}: {o.description.length > 70 ? `${o.description.slice(0, 70)}…` : o.description}</option>)}
                {cur.objective_ref && !p.objectives.some((o) => o.ref === cur.objective_ref) && <option value={cur.objective_ref}>An objective no longer in the protocol</option>}
              </select>
            </label>
          )}
          {cur.version_id !== p.latestId && <p className="rounded-control border border-warning-line bg-warning-bg p-2 text-sm text-warning-ink">This result was computed on version {v?.version_no ?? "?"}; the dataset has changed since. Re-run it if the result should reflect the current data.</p>}
          <ResultAi key={cur.id} studyId={p.studyId} analysisId={cur.id} canUse={p.canWrite} objective={p.objectives.find((o) => o.ref === cur.objective_ref) ?? null}
            objectiveResults={cur.objective_ref ? p.analyses.filter((a) => a.status === "completed" && a.objective_ref === cur.objective_ref).length : 0} />
          <ResultView result={cur.result} style={p.report} canExport={(f) => p.canExport(f, cur.title)}
            onSaveChart={p.canWrite ? async (i) => { const r = await saveResultChart(p.studyId, cur.id, i); return r.ok ? null : r.error; } : undefined} />
          <details className="rounded-control border border-line p-3 text-xs text-ink-soft">
            <summary className="cursor-pointer font-medium text-ink">Reproducibility record</summary>
            <dl className="mt-2 grid grid-cols-1 gap-1 break-all sm:grid-cols-[160px_1fr]">
              <dt>Method</dt><dd>{cur.method}</dd>
              <dt>Settings</dt><dd><code>{JSON.stringify(cur.config)}</code></dd>
              <dt>Dataset version</dt><dd>v{v?.version_no} · SHA-256 {v?.checksum}</dd>
              <dt>Engine</dt><dd>{cur.engine_version}</dd>
              <dt>Computed</dt><dd>{new Date(cur.created_at).toLocaleString("en-GB")} in {cur.duration_ms} ms</dd>
            </dl>
          </details>
        </div>
      )}
    </div>
  );
}

function Combine({ studyId, datasetId, datasets, rounds, busy, onDone, onError }: { studyId: string; datasetId: string; datasets: { id: string; name: string }[]; rounds: Record<string, string>; busy: boolean; onDone: (t: string) => void; onError: (t: string) => void }) {
  const others = datasets.filter((d) => d.id !== datasetId);
  const [src, setSrc] = useState(others[0]?.id ?? "");
  const [how, setHow] = useState<"append" | "left" | "inner">("left");
  const [keys, setKeys] = useState("");
  const [working, setWorking] = useState(false);
  const [byRound, setByRound] = useState(true);
  // Both datasets came from forms with round labels: rounds can be kept apart by name.
  const roundPair = rounds[datasetId] && rounds[src] ? { here: rounds[datasetId], there: rounds[src] } : null;
  if (!others.length) return null;
  return (
    <div className="rounded-control border border-line p-2">
      <p className="type-eyebrow px-1">Combine datasets</p>
      <div className="mt-1 space-y-2 text-sm">
        <select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Dataset to combine" className="w-full rounded border border-line-strong px-1 py-1">{others.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        <select value={how} onChange={(e) => setHow(e.target.value as typeof how)} aria-label="How to combine" className="w-full rounded border border-line-strong px-1 py-1"><option value="left">Merge (keep all rows here)</option><option value="inner">Merge (matching rows only)</option><option value="append">Append rows</option></select>
        {how !== "append" && <input value={keys} onChange={(e) => setKeys(e.target.value)} placeholder={roundPair ? "Participant ID, e.g. participant_id" : "Key variables, e.g. id"} aria-label="Key variables" className="w-full rounded border border-line-strong px-1 py-1" />}
        {roundPair && (
          <label className="flex items-start gap-2 text-xs text-ink-soft"><input type="checkbox" checked={byRound} onChange={(e) => setByRound(e.target.checked)} className="mt-0.5" />
            <span>{how === "append" ? `Add a "round" variable (${roundPair.here}, ${roundPair.there})` : `Name ${roundPair.there} variables with "${roundSuffix(roundPair.there)}" where both rounds have them`}</span></label>
        )}
        <Button size="sm" variant="secondary" loading={working} disabled={busy} onClick={async () => { setWorking(true); const r = await combineDatasets(studyId, datasetId, src, how, keys.split(",").map((k) => k.trim()).filter(Boolean), !!roundPair && byRound); setWorking(false); if (r.ok) onDone(`Saved as version ${r.data.versionNo}. ${r.data.summary}`); else onError(r.error); }}>Combine and save</Button>
        {busy && <p className="type-caption">Save your unsaved steps first.</p>}
      </div>
    </div>
  );
}

function DeleteDataset({ studyId, datasetId, name, onError }: { studyId: string; datasetId: string; name: string; onError: (t: string) => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  return (
    <section className="rounded-control border border-danger-line p-3">
      <h3 className="text-sm font-semibold text-danger-ink">Delete dataset</h3>
      <p className="type-caption mt-1">Removes every version and its files. Saved results that used it are deleted too. This cannot be undone. Type the dataset name to confirm.</p>
      <div className="mt-2 flex gap-2"><input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Dataset name to confirm" className="rounded-control border border-line-strong px-2 py-1 text-sm" />
        <Button size="sm" variant="secondary" disabled={typed !== name} onClick={async () => { const r = await deleteDataset(studyId, datasetId, typed); if (!r.ok) onError(r.error); else router.push(`/studies/${studyId}/data`); }}>Delete</Button></div>
    </section>
  );
}

/** The cleaning report for the methods chapter, from the saved versions and the data shown. */
function CleaningReport({ versions, data, datasetName }: { versions: VersionListItem[]; data: Dataset; datasetName: string }) {
  const [copied, setCopied] = useState(false);
  const text = useMemo(() => cleaningReport(versions, data, { datasetName }), [versions, data, datasetName]);
  if (!text.length) return null;
  return (
    <section className="rounded-control border border-line bg-canvas p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="type-card">Cleaning report</h3>
        <button type="button" className="text-sm text-primary hover:underline" onClick={async () => { await navigator.clipboard.writeText(text.join("\n\n")); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>{copied ? "Copied" : "Copy for the methods"}</button>
      </div>
      <div className="mt-2 space-y-2 text-sm text-ink">{text.map((t, i) => <p key={i}>{t}</p>)}</div>
      <p className="type-caption mt-2">Written from the saved versions, so it covers saved steps only.</p>
    </section>
  );
}

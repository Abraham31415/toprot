import type { Dataset } from "@/lib/datastudio/types";
import type { AnalysisResult } from "@/lib/datastudio/engine/common";
import type { Operation } from "@/lib/datastudio/transform";
import { datasetToCsv, dictionaryRows, pythonScript, resultToCsv, toCsv } from "@/lib/datastudio/export";
import { safeSegment, type PackageEntry } from "./build";

// Collects the Data Studio part of the package: saved analyses (always, as result tables and Python scripts where the plan allows)
// and, only when the person asks for them, the datasets themselves. Everything is read through the caller's own database client,
// so row level security decides what they can see; nothing here widens access.

type Q = { select: (c: string) => Q; eq: (c: string, v: unknown) => Q; is: (c: string, v: null) => Q; in: (c: string, v: unknown[]) => Q; order: (c: string, o?: { ascending: boolean }) => Q; limit: (n: number) => Q; then: PromiseLike<{ data: unknown; error: unknown }>["then"] };
export type Db = { from: (t: string) => unknown };
const q = (db: Db, t: string) => db.from(t) as Q;

type DatasetRow = { id: string; name: string; current_version_id: string | null };
type VersionRow = { id: string; dataset_id: string; version_no: number; checksum: string; operations: Operation[] | null; storage_path: string; [k: string]: unknown };
type AnalysisRow = { id: string; dataset_id: string; version_id: string; method: string; title: string; config: Record<string, unknown>; result: AnalysisResult | null };

export const MAX_ANALYSES = 200;
export const MAX_DATA_FILES = 40;
/** Largest total size of dataset files placed in one package. Beyond it the remaining datasets are listed but not included. */
export const MAX_DATA_BYTES = 60 * 1024 * 1024;

export type CollectOptions = {
  db: Db;
  studyId: string;
  includeData: boolean;
  /** Export formats the project's plan allows ("csv", "python", ...). */
  exports: string[];
  /** Loads the decoded data for a stored version (server only). */
  loadData: (v: VersionRow) => Promise<Dataset>;
  /** Called once per kind of export, for metering and the audit log. */
  record: (format: "csv" | "python", what: string) => Promise<void>;
};

const pad = (n: number) => String(n).padStart(2, "0");

export async function collectDataStudio(o: CollectOptions): Promise<{ entries: PackageEntry[]; notes: string[] }> {
  const entries: PackageEntry[] = [];
  const notes: string[] = [];
  const canCsv = o.exports.includes("csv");
  const canPython = o.exports.includes("python");

  const { data: ds } = await q(o.db, "ds_datasets").select("id, name, current_version_id").eq("study_id", o.studyId).is("deleted_at", null).order("created_at", { ascending: true });
  const datasets = (ds ?? []) as DatasetRow[];
  if (!datasets.length) return { entries, notes };
  const nameOf = new Map(datasets.map((d) => [d.id, d.name]));

  const { data: an } = await q(o.db, "ds_analyses").select("id, dataset_id, version_id, method, title, config, result").eq("study_id", o.studyId).eq("status", "completed").order("created_at", { ascending: true }).limit(MAX_ANALYSES);
  const analyses = ((an ?? []) as AnalysisRow[]).filter((a) => nameOf.has(a.dataset_id));

  // Versions: every one an analysis used, plus each dataset's current version (only needed when data is included).
  const wanted = new Set<string>(analyses.map((a) => a.version_id));
  if (o.includeData) for (const d of datasets) if (d.current_version_id) wanted.add(d.current_version_id);
  const versions = new Map<string, VersionRow>();
  if (wanted.size) {
    const { data: vs } = await q(o.db, "ds_versions").select("*").eq("study_id", o.studyId).in("id", [...wanted]);
    for (const v of (vs ?? []) as VersionRow[]) versions.set(v.id, v);
  }

  const dataPath = (v: VersionRow) => `${safeSegment(nameOf.get(v.dataset_id) ?? "dataset", "dataset", 50)}_v${v.version_no}`;
  const included = new Set<string>();

  if (o.includeData) {
    if (!canCsv) {
      notes.push("Datasets were not included because CSV export is not part of this project's plan.");
    } else {
      let bytes = 0;
      let skipped = 0;
      const ordered = [...versions.values()].sort((a, b) => a.dataset_id.localeCompare(b.dataset_id) || a.version_no - b.version_no);
      for (const v of ordered) {
        if (included.size >= MAX_DATA_FILES) { skipped += 1; continue; }
        let d: Dataset;
        try { d = await o.loadData(v); } catch { notes.push(`Dataset "${nameOf.get(v.dataset_id)}" version ${v.version_no} could not be read and was left out.`); continue; }
        const csv = datasetToCsv(d);
        const dict = dictionaryRows(d);
        const dictCsv = toCsv(dict.header, dict.rows);
        const size = csv.length + dictCsv.length;
        if (bytes + size > MAX_DATA_BYTES) { skipped += 1; continue; }
        bytes += size;
        included.add(v.id);
        const base = dataPath(v);
        entries.push({ path: `data/${base}.csv`, data: csv, description: `Dataset "${nameOf.get(v.dataset_id)}", version ${v.version_no} (${v.checksum.slice(0, 12)})` });
        entries.push({ path: `data/${base}_dictionary.csv`, data: dictCsv, description: `Data dictionary for "${nameOf.get(v.dataset_id)}", version ${v.version_no}` });
      }
      if (skipped) notes.push(`${skipped} dataset version(s) were not included because of the package size limit.`);
      await o.record("csv", "package datasets");
    }
  } else {
    notes.push("Datasets were not included, as they can hold sensitive data. Tick the option to include them.");
  }

  let n = 0;
  let wrotePython = false;
  for (const a of analyses) {
    if (!a.result) continue;
    n += 1;
    const v = versions.get(a.version_id);
    const base = `${pad(n)}_${safeSegment(a.title, a.method, 60)}`;
    if (canCsv) entries.push({ path: `analyses/${base}.csv`, data: resultToCsv(a.result), description: `Results: ${a.title}${v ? ` (dataset "${nameOf.get(a.dataset_id)}", version ${v.version_no})` : ""}` });
    if (canPython && v) {
      const csvName = included.has(v.id) ? `../data/${dataPath(v)}.csv` : `${dataPath(v)}.csv`;
      try {
        const script = pythonScript({ datasetName: nameOf.get(a.dataset_id) ?? "dataset", versionNo: v.version_no, checksum: v.checksum, method: a.method, params: a.config ?? {}, csvName, operations: v.operations ?? [] });
        entries.push({ path: `analyses/${base}.py`, data: script, description: `Python script that reproduces: ${a.title}` });
        wrotePython = true;
      } catch {
        // One analysis with unusual settings must not cost the person every other file.
        notes.push(`A Python script could not be written for "${a.title}".`);
      }
    }
  }
  if (n && canCsv) await o.record("csv", "package results");
  if (wrotePython) await o.record("python", "package scripts");
  if (n && !canPython) notes.push("Python scripts were not included because they are not part of this project's plan.");
  if (n && wrotePython && !o.includeData) notes.push("Each Python script reads its dataset as a CSV exported from Data Studio. Put that file next to the script before running it.");
  if (!n) notes.push("No saved analyses were found.");
  return { entries, notes };
}

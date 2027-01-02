// The analysis log: one record per dataset of what was done and why. It is built from what is already saved, never kept twice: each
// version's steps (with the note of the request a step answered), each analysis (its settings, how the adjusted factors were chosen, and
// why it was run), and the suggestions one AI step made for another. The results chat, Analyse with AI, Prepare with AI and the writing
// tasks read it as text, so each knows what the others did. A suggestion is never applied by itself: it waits in its step until the
// person opens or dismisses it. Pure, for tests.

import { z } from "zod";
import { ADJUST_RULES, DEFAULT_CUTOFF, isFactorTable, ruleOf } from "./engine/adjust";
import { METHOD_BY_ID } from "./engine/registry";
import { PLAN_METHODS, toParams } from "./analyse/plan";
import { validateParams } from "./engine/params";
import { DataError, type Dataset } from "./types";
import type { Operation } from "./transform";

export type LogVersion = { id: string; version_no: number; created_at: string; change_description: string; operations: Operation[] };
export type LogAnalysis = { id: string; title: string; method: string; created_at: string; version_id: string; config: Record<string, unknown>; result: { why?: string; keyResults?: Record<string, unknown>; /** The events-per-coefficient check of an adjusted model, as the result states it. */ modelCheck?: string } | null; status: string };
export type Suggestion = {
  id: string; analysis_id: string | null; from_step: "results" | "analyse" | "prepare"; to_step: "analyse" | "prepare";
  title: string; why: string; method: string | null; params: Record<string, unknown> | null; request: string | null;
  status: "open" | "opened" | "dismissed"; created_at: string;
};

export type LogEntry =
  | { kind: "step"; at: string; version: number; text: string; why: string }
  | { kind: "analysis"; at: string; version: number; id: string; text: string; why: string }
  | { kind: "suggestion"; at: string; id: string; text: string; why: string; status: Suggestion["status"]; to: Suggestion["to_step"] };

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One step in plain words. Layout-only steps (sorting, empty rows or columns) say nothing and are left out. */
export function opLine(o: Operation): string | null {
  switch (o.op) {
    case "compute": return `Made ${o.name}${o.label ? ` (${o.label})` : ""} = ${cut(o.expr, 160)}`;
    case "recode": return `Recoded ${o.source} into ${o.target}${o.label ? ` (${o.label})` : ""} with ${plural(o.rules.length, "rule")}`;
    case "bin": return `Grouped ${o.name} into bands as ${o.target}, cut at ${o.breaks.join(", ")}`;
    case "standardize": return `Made ${o.target} as the ${o.method === "z" ? "z-score" : o.method === "minmax" ? "0 to 1 scaling" : "centred value"} of ${o.name}`;
    case "math": return `Made ${o.target} = ${o.fn}(${o.name})`;
    case "split_multi": return `Split the answers in ${o.name} into yes/no columns`;
    case "filter_rows": return `Kept only rows where ${cut(o.expr, 160)}`;
    case "drop_duplicates": return `Removed duplicate rows${o.by?.length ? ` matching on ${list(o.by)}` : ""}`;
    case "drop_missing": return `Removed rows with missing ${list(o.names)}`;
    case "delete_rows": return `Deleted ${plural(o.rows.length, "row")} by hand`;
    case "set_cells": return `Corrected ${plural(o.edits.length, "value")} by hand`;
    case "replace": return `Replaced ${JSON.stringify(o.find)} with ${JSON.stringify(o.replace)} in ${o.name}`;
    case "impute": return `Filled missing ${o.name} with the ${o.method === "constant" ? "value given" : o.method}${o.by ? ` within each ${o.by} group` : ""}`;
    case "rename": return `Renamed ${o.from} to ${o.to}`;
    case "delete_columns": return `Deleted ${list(o.names)}`;
    case "text_clean": return `Cleaned the text in ${o.name}`;
    case "flag_outliers": return `Flagged outliers in ${o.name} as ${o.target}`;
    case "set_variable": return o.note ? `Changed the settings of ${o.name}` : null;
    case "wide_to_long": case "long_to_wide": return "Reshaped the data";
    default: return null;
  }
}

/** How the adjusted model of a factors table was chosen, in words, from its saved settings. */
export function adjustPhrase(method: string, config: Record<string, unknown>, labelOf: (n: string) => string = (n) => n): string {
  if (!isFactorTable(method)) return "";
  const adjusted = Array.isArray(config.adjusted) ? (config.adjusted as string[]) : [];
  if (!adjusted.length) return "crude only";
  const rule = ruleOf(config);
  const how = rule === "p" ? `factors with a crude p-value below ${(config.cutoff as number | undefined) ?? DEFAULT_CUTOFF}` : ADJUST_RULES.find((r) => r.value === rule)!.label.toLowerCase();
  return `adjusted for ${list(adjusted.map(labelOf))} (chosen as: ${how})`;
}

/** Everything, oldest first. Several setting changes in one version count as one line. */
export function buildLog(versions: LogVersion[], analyses: LogAnalysis[], suggestions: Suggestion[], labelOf: (n: string) => string = (n) => n): LogEntry[] {
  const out: LogEntry[] = [], no = new Map(versions.map((v) => [v.id, v.version_no]));
  for (const v of versions) {
    let settings = 0;
    for (const o of v.operations ?? []) {
      if (o.op === "set_variable" && !o.note) { settings++; continue; }
      const text = opLine(o);
      if (text) out.push({ kind: "step", at: v.created_at, version: v.version_no, text, why: o.note ?? "" });
    }
    if (settings) out.push({ kind: "step", at: v.created_at, version: v.version_no, text: `Changed the labels or settings of ${plural(settings, "column")}`, why: "" });
  }
  for (const a of analyses) {
    if (a.status !== "completed") continue;
    const adjust = adjustPhrase(a.method, a.config ?? {}, labelOf);
    const check = a.result?.modelCheck?.replace(/\s+/g, " ").trim();
    out.push({ kind: "analysis", at: a.created_at, version: no.get(a.version_id) ?? 0, id: a.id, text: `${a.title}${adjust ? `, ${adjust}` : ""}${check ? `. Adjusted model: ${cut(check, 240).replace(/\.$/, "")}` : ""}`, why: a.result?.why ?? "" });
  }
  for (const s of suggestions) {
    const to = s.to_step === "analyse" ? "the Statistical Laboratory" : "Prepare";
    const from = s.from_step === "results" ? "The results chat" : s.from_step === "analyse" ? "Analyse with AI" : "Prepare with AI";
    out.push({ kind: "suggestion", at: s.created_at, id: s.id, to: s.to_step, status: s.status, text: `${from} suggested for ${to}: ${s.title}`, why: s.why });
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

const STATUS = { open: "waiting for the researcher", opened: "opened by the researcher", dismissed: "dismissed by the researcher" } as const;
export const MAX_LOG_CHARS = 6000;

/** The log as text for an AI step: the newest entries that fit, oldest first. Notes are the researcher's words and stay data. */
export function logText(entries: LogEntry[], max = MAX_LOG_CHARS): string {
  const lines = entries.map((e) => {
    const where = e.kind === "suggestion" ? `Suggestion (${STATUS[e.status]})` : e.kind === "analysis" ? `Analysis on version ${e.version}` : `Data step, version ${e.version}`;
    return `- ${where}: ${e.text}.${e.why ? ` Why: ${cut(e.why.replace(/\s+/g, " "), 300)}` : ""}`;
  });
  const kept: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (size + lines[i].length + 1 > max) break;
    kept.unshift(lines[i]); size += lines[i].length + 1;
  }
  if (!kept.length) return "";
  return `${kept.length < lines.length ? `(${lines.length - kept.length} older entries left out)\n` : ""}${kept.join("\n")}`;
}

// --- Suggestions an AI step makes for another step ------------------------------------------------------------------------------------

/** What an AI step may suggest: an analysis for the Statistical Laboratory, or a request for Prepare. Empty `to` means none. */
export const SuggestionSchema = z.object({
  to: z.enum(["", "analyse", "prepare"]),
  title: z.string(), why: z.string(),
  /** For Prepare: the request, in the researcher's words. */
  request: z.string(),
  method: z.enum([...PLAN_METHODS, ""]),
  outcome: z.string(), event: z.string(), exposure: z.string(), by: z.string(), time: z.string(),
  variables: z.array(z.string()), factors: z.array(z.string()), adjusted: z.array(z.string()), tests: z.array(z.string()),
  adjust_rule: z.enum(["protocol", "p", "all", "pick", ""]),
});
export type RawSuggestion = z.infer<typeof SuggestionSchema>;
export type CheckedSuggestion = { to: "analyse"; title: string; why: string; method: string; params: Record<string, unknown> } | { to: "prepare"; title: string; why: string; request: string };

export const SUGGESTION_RULES = `SUGGESTION: besides the answer, you may suggest ONE next step for another part of ToProt, only when the conversation leads to it (for example a smaller adjusted model when there are too few events per coefficient, or a grouping of small categories). The researcher sees it in that step and decides; nothing runs by itself.
- to "analyse": an analysis for the Statistical Laboratory. method and its fields as the column names in the RESULT (factors, adjusted, adjust_rule "pick" with the factors you would keep, outcome, and so on). title: a short name of the change, such as "Prevalence ratios adjusted for age, sex and diabetes only".
- to "prepare": a data step for Prepare, written as the researcher would ask it in request, such as "Group district into urban and rural".
- why: one sentence from the RESULT or the log. Otherwise set to "" and leave every other field empty.`;

/** A suggestion checked against the dataset: an analysis must pass the same checks as any run; otherwise it is dropped. */
export function readSuggestion(raw: RawSuggestion, d: Dataset | null): CheckedSuggestion | null {
  const title = cut(raw.title.replace(/\s+/g, " ").trim(), 200), why = cut(raw.why.replace(/\s+/g, " ").trim(), 600);
  if (!raw.to || !title) return null;
  if (raw.to === "prepare") {
    const request = cut(raw.request.replace(/\s+/g, " ").trim(), 400);
    return request ? { to: "prepare", title, why, request } : null;
  }
  if (!raw.method || !d || !METHOD_BY_ID.has(raw.method)) return null;
  try {
    const { params } = validateParams(raw.method, toParams(raw.method, raw), d);
    return { to: "analyse", title, why, method: raw.method, params };
  } catch (e) {
    if (e instanceof DataError) return null;
    throw e;
  }
}

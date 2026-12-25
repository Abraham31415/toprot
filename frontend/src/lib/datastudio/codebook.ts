// Labels from a codebook in one step (Data Studio follow-up, cleaning PR). A dataset imported from Kobo, ODK, REDCap or Excel has
// codes but no labels. The project's questionnaires and protocol already say what each variable is: its label, the meaning of each
// code, its missing codes (88 Don't know, 99 Refused) and its valid range. These are applied as ordinary "Edit variable properties"
// steps, so they can be previewed, undone and saved like any other. Pure, for tests.

import { DONT_KNOW, REFUSED, questionVariables, type Question } from "@/lib/builders/questionnaire";
import { NOT_APPLICABLE } from "@/lib/data-collection/to-dataset";
import type { Operation } from "./transform";
import type { Dataset } from "./types";

export type CodebookEntry = { names: string[]; label?: string; valueLabels?: Record<string, string>; missingCodes?: number[]; validMin?: number; validMax?: number };
export type Codebook = { id: string; title: string; entries: CodebookEntry[] };

/** A questionnaire's codebook: each variable by its own name and its export column (Kobo and ODK write group/question). */
export function codebookFromQuestions(qs: Question[]): CodebookEntry[] {
  return qs.flatMap((q) => questionVariables(q).map((v): CodebookEntry => {
    const codes = Object.fromEntries(v.codes);
    const missing = v.option ? [] : v.codes.filter(([c]) => c === DONT_KNOW[0] || c === REFUSED[0]).map(([c]) => Number(c));
    if (!v.option && q.showIf && v.codes.length && !codes[NOT_APPLICABLE[0]]) { codes[NOT_APPLICABLE[0]] = NOT_APPLICABLE[1]; missing.push(Number(NOT_APPLICABLE[0])); }
    return {
      // An option column's last path segment is the bare option code ("1"), shared by every multi question, so it is not a name.
      names: [...new Set([v.variable, v.exportColumn, v.option ? "" : v.exportColumn.split("/").pop() ?? ""].filter(Boolean))],
      label: v.label,
      valueLabels: v.codes.length ? codes : undefined,
      missingCodes: missing.length ? missing : undefined,
      validMin: !v.option && q.min !== null ? q.min : undefined,
      validMax: !v.option && q.max !== null ? q.max : undefined,
    };
  }));
}

/** The protocol's variables as a codebook: name, value labels where the protocol gives them. */
export function codebookFromProtocol(vars: { slug: string; name: string; value_labels?: unknown }[]): CodebookEntry[] {
  return vars.map((v) => {
    const labels = v.value_labels && typeof v.value_labels === "object" && !Array.isArray(v.value_labels)
      ? Object.fromEntries(Object.entries(v.value_labels as Record<string, unknown>).filter(([, l]) => typeof l === "string").map(([k, l]) => [k, l as string]))
      : null;
    return { names: [v.slug], label: v.name, valueLabels: labels && Object.keys(labels).length ? labels : undefined };
  });
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/**
 * The steps that give a dataset's columns their codebook labels. A column matches an entry by name, ignoring case and punctuation, or
 * by its original header (the label an import keeps), including the last part of a Kobo or ODK group path. Labels the person wrote and
 * ranges the column already has are kept; value labels and missing codes are added to its own. Returns the steps and the columns.
 */
export function labelOps(d: Dataset, entries: CodebookEntry[]): { ops: Operation[]; matched: string[] } {
  const byName = new Map<string, CodebookEntry>();
  for (const e of entries) for (const n of e.names) if (!byName.has(norm(n))) byName.set(norm(n), e);
  const ops: Operation[] = [], matched: string[] = [];
  for (const v of d.variables) {
    // Imports turn a header like "group/smoke" into a valid name and keep the header as the label, so the label is matched too.
    const header = v.label ?? "";
    // A group path is tried by its last two parts first (group/q3_drops/1 is q3_drops_1, an option column), then by its last part.
    const parts = header.split("/");
    const e = byName.get(norm(v.name)) ?? byName.get(norm(header))
      ?? (parts.length > 2 ? byName.get(norm(parts.slice(-2).join("_"))) : undefined) ?? byName.get(norm(parts[parts.length - 1] ?? ""));
    if (!e) continue;
    const patch: Record<string, unknown> = {};
    const labelIsHeader = !!header && (header.includes("/") || e.names.some((n) => norm(n) === norm(header)));
    if (e.label && (!v.label || labelIsHeader) && e.label !== v.label) patch.label = e.label.slice(0, 256);
    if (e.valueLabels) {
      const merged = Object.fromEntries(Object.entries({ ...e.valueLabels, ...(v.valueLabels ?? {}) }).slice(0, 500).map(([k, l]) => [k.slice(0, 64), l.slice(0, 256)]));
      if (JSON.stringify(merged) !== JSON.stringify(v.valueLabels ?? {})) patch.valueLabels = merged;
    }
    if (e.missingCodes?.length) {
      const own = v.missingCodes ?? [];
      const add = e.missingCodes.filter((c) => !own.some((o) => String(o) === String(c))).map((c) => (v.type === "numeric" ? c : String(c)));
      if (add.length) patch.missingCodes = [...own, ...add];
    }
    if (v.type === "numeric" && e.validMin !== undefined && v.validMin === undefined) patch.validMin = e.validMin;
    if (v.type === "numeric" && e.validMax !== undefined && v.validMax === undefined) patch.validMax = e.validMax;
    if (Object.keys(patch).length) { ops.push({ op: "set_variable", name: v.name, patch } as Operation); matched.push(v.name); }
  }
  return { ops, matched };
}

/** The steps that set one property on many variables at once: missing codes (added to each one's own) or measurement level. */
export function bulkOps(d: Dataset, names: string[], what: { missingCodes?: (string | number)[]; measure?: string }): Operation[] {
  const ops: Operation[] = [];
  for (const name of names) {
    const v = d.variables.find((x) => x.name === name);
    if (!v) continue;
    const patch: Record<string, unknown> = {};
    if (what.missingCodes?.length) {
      const own = v.missingCodes ?? [];
      const add = what.missingCodes.map((c) => (v.type === "numeric" && Number.isFinite(Number(c)) ? Number(c) : String(c))).filter((c) => !own.some((o) => String(o) === String(c)));
      if (add.length) patch.missingCodes = [...own, ...add];
    }
    if (what.measure && what.measure !== v.measure && !(v.type === "string" && what.measure === "scale")) patch.measure = what.measure;
    if (Object.keys(patch).length) ops.push({ op: "set_variable", name, patch } as Operation);
  }
  return ops;
}

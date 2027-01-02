// The tasks in "Prepare with AI". Only what works is listed. Pure, for tests.

import type { Definition } from "@/lib/protocol/front-matter";
import type { ProtocolVar } from "../protocol-vars";
import type { Dataset } from "../types";
import { describeColumns, words } from "./columns";
import type { EyeResult } from "./build";
import { eyePairs, type EyePair } from "./eyes";

export type TaskId = "any" | "eyes" | "composite" | "first" | "group" | "count" | "definitions" | "checks" | "conflicts" | "protocol" | "ready" | "codes";
export type Task = { id: TaskId; label: string; /** Whether fixed rules answer it, or AI helps to choose. */ by: "rules" | "ai" };
export const TASK_GROUPS: { id: "combine" | "validate"; label: string; tasks: Task[] }[] = [
  {
    id: "combine", label: "Combine", tasks: [
      { id: "any", label: "Any of these conditions", by: "ai" }, { id: "eyes", label: "Combine both eyes", by: "rules" },
      { id: "composite", label: "Composite outcome", by: "ai" }, { id: "first", label: "Merge columns that hold the same thing", by: "ai" },
      { id: "group", label: "Group small categories", by: "ai" }, { id: "count", label: "Count conditions", by: "ai" },
      { id: "definitions", label: "Groups my definitions set", by: "ai" },
    ],
  },
  {
    id: "validate", label: "Validate", tasks: [
      { id: "checks", label: "Suggest checks", by: "ai" }, { id: "conflicts", label: "Find contradicting answers", by: "ai" },
      { id: "ready", label: "Ready for each objective", by: "rules" }, { id: "protocol", label: "Compare with the protocol", by: "rules" },
      { id: "codes", label: "Questionnaire labels and missing codes", by: "rules" },
    ],
  },
];
export const TASKS: Task[] = TASK_GROUPS.flatMap((g) => g.tasks);
export const isTask = (x: unknown): x is TaskId => TASKS.some((t) => t.id === x);

const some = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** What a task puts in the box, using this dataset's own columns. The person edits it before anything runs. */
export function fillFor(task: TaskId, d: Dataset, protocolVars: ProtocolVar[] = [], column?: string, definitions: Definition[] = []): string {
  const info = describeColumns(d), paired = new Set(eyePairs(d).flatMap((p) => [p.right, p.left]));
  const yn = info.filter((c) => c.kind === "yesno" && !paired.has(c.name)).slice(0, 4).map((c) => c.label);
  const named = yn.length >= 2 ? yn : null;
  switch (task) {
    case "any": return named ? `One yes/no column that is yes for a patient with any of these: ${some(named)}` : "One yes/no column that is yes for a patient with any of these: ";
    case "count": return named ? `How many of these each patient has: ${some(named)}` : "How many of these each patient has: ";
    case "composite": {
      const o = protocolVars.find((v) => v.role === "outcome" && !!v.description);
      return o ? `The outcome "${o.name}", as my protocol defines it` : named ? `One outcome that is yes when any of these happened: ${some(named)}` : "One outcome that is yes when any of these happened: ";
    }
    case "eyes": return "Combine the right and left eye columns";
    case "first": return "Merge the columns that hold the same thing, taking the first one that is filled";
    case "group": { const c = column ? info.find((x) => x.name === column) : undefined; return c ? `Group small categories of ${c.label} by what they mean` : "Group small categories by what they mean"; }
    case "checks": return "Suggest checks for this dataset";
    case "conflicts": return "Find answers that contradict each other, and dates in the wrong order";
    case "protocol": return "Compare this dataset with my protocol's variables";
    case "ready": return "Check the data is ready for each objective's analysis";
    case "codes": return "Add the questionnaire's labels and missing codes";
    case "definitions": {
      const c = column ? info.find((x) => x.name === column) : undefined, d1 = definitions.find((x) => x.term.trim());
      return c ? `Make the groups my protocol's operational definitions set for ${c.label}` : d1 ? `Make the groups my protocol's operational definitions set, such as ${d1.term.trim()}` : "Make the groups my protocol's operational definitions set";
    }
  }
}

/** The columns a request names, by name or label, longest match first. */
export function columnsNamed(text: string, d: Dataset): string[] {
  const t = ` ${words(text).join(" ")} `;
  const hit = (s: string | undefined) => { const w = words(s ?? "").join(" "); return w.length >= 2 && t.includes(` ${w} `) ? w.length : 0; };
  return describeColumns(d).map((c) => ({ name: c.name, n: Math.max(hit(c.name), hit(c.variable.label)) })).filter((x) => x.n).sort((a, b) => b.n - a.n).map((x) => x.name);
}

/** A request in the person's own words that fixed rules can answer, so it costs no credits. Null: it needs AI, or a task was not clear. */
export function rulesTask(text: string, d: Dataset): TaskId | null {
  const t = ` ${words(text).join(" ")} `;
  const combine = /\b(combine|merge|join|either|both|worse|better|which)\b/.test(t);
  if (/\beyes?\b/.test(t) && combine && eyePairs(d).some((p) => p.kind === "yesno" || p.kind === "number")) {
    // "Cataract in either eye, or glaucoma" and "worse eye below 6/18" ask for more than the rules make.
    if (!/\b(any|or|and not|only if|when|unless|than|above|below|over|under|before|after|if)\b/.test(t.replace(/\b(right|left|either|better|worse) (or|and) (the )?(right|left|both|better|worse)\b/g, ""))) return "eyes";
  }
  if (/\bcompare\b/.test(t) && /\bprotocol\b/.test(t)) return "protocol";
  if (/\bready\b/.test(t) && /\bobjectives?\b/.test(t)) return "ready";
  if (/\b(labels?|codes?|codebook)\b/.test(t) && /\b(questionnaire|codebook|missing codes?)\b/.test(t) && !/\b(group|make|new)\b/.test(t)) return "codes";
  return null;
}

/** The pairs and results a request about eyes asks for: "worse eye for IOP" means that pair and that result. All pairs when it names none. */
export function eyesAsked(text: string, pairs: EyePair[]): { pairs: EyePair[]; results: EyeResult[] } {
  const w = new Set(words(text)), named = pairs.filter((p) => { const l = words(p.label); return l.length > 0 && l.every((x) => w.has(x)); });
  const results = (["either", "both", "which", "worse", "better"] as EyeResult[]).filter((r) => w.has(r));
  return { pairs: named.length ? named : pairs, results: results.length ? results : ["either", "worse"] };
}

/** Whether edited text is still the chosen task's request: it starts the same way. */
export const stillTask = (text: string, fill: string) => { const lead = (s: string) => words(s).slice(0, 3).join(" "); return lead(text) === lead(fill); };

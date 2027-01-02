import { z } from "zod";
import { CALCULATORS } from "../registry";
import { publicSlugFor } from "../aliases";
import type { Calculator, Field } from "../types";

// "Which tool do I need" on the Research Toolkit page. The person describes their study question in plain words; AI picks one
// calculator from the list below and fills the inputs the description states. Nothing is computed here: the person checks the inputs
// and presses Calculate, and the calculator's own formula gives every number. Only number and choice inputs are ever filled, and each
// is checked against the calculator's own field (known id, in range, whole number where required, one of the listed choices).

export { MAX_QUESTION } from "./prefill";

/** Tools AI may pick: the in-page calculators and builders (what the toolkit runs), not the pages that live inside a project. */
export const PICKABLE: Calculator[] = CALCULATORS;

const fillable = (f: Field) => f.kind === "number" || f.kind === "select";

function fieldLine(f: Field): string {
  if (f.kind === "select") return `${f.id} (${f.label}; one of: ${(f.options ?? []).map((o) => o.value).join(", ")})`;
  const range = f.min !== undefined && f.max !== undefined ? `; ${f.min} to ${f.max}` : f.min !== undefined ? `; at least ${f.min}` : f.max !== undefined ? `; at most ${f.max}` : "";
  return `${f.id} (${f.label}${range}${f.integer ? "; whole number" : ""}${f.showIf ? `; only when ${f.showIf.id}=${f.showIf.equals}` : ""})`;
}

/** The list sent to the model: one line per tool, with the inputs AI may fill. Fixed text, so it is the same for everyone. */
export function catalogueText(tools: Calculator[] = PICKABLE): string {
  return tools.map((c) => {
    const fields = c.fields.filter(fillable);
    return `- ${c.slug}: ${c.name}. ${c.summary}${fields.length ? ` Inputs: ${fields.map(fieldLine).join("; ")}.` : ""}`;
  }).join("\n");
}

export const PICK_SYSTEM = `You help health researchers choose one calculator from the ToProt Research Toolkit for the study question they describe.

Pick the single tool from the TOOLS list that answers what they describe. Use only a slug from the list. If none fits, set slug to "none".
Give a one-sentence reason in plain words that names what in their description led to the choice (for example the design, the outcome type, or whether they are planning a sample size or analysing data they already have).
Fill an input only when their description states its value or it follows directly from a stated value (for example "30%" gives 0.3 for a proportion entered as a decimal, and "10% dropout" gives 0.1). Never invent, assume or look up a value: leave every other input out, and the calculator keeps its own example. Use the input ids exactly as listed, and values within the listed ranges. Write numbers as plain decimals without units or percent signs.
In "missing", list in plain words the values they still need to decide for this tool (for example "the expected prevalence"), at most four.

TOOLS:
`;

export const PickSchema = z.object({
  slug: z.string().describe('A slug from TOOLS, or "none"'),
  reason: z.string().describe("One plain sentence"),
  inputs: z.array(z.object({ id: z.string(), value: z.string() })).describe("Only inputs whose value the description states"),
  missing: z.array(z.string()).describe("Values still to decide, in plain words, at most four"),
});
export type PickRaw = z.infer<typeof PickSchema>;

export type ToolPick =
  | { kind: "tool"; slug: string; href: string; name: string; reason: string; inputs: Record<string, string>; filled: { id: string; label: string; value: string }[]; missing: string[] }
  | { kind: "none"; reason: string };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** One input value AI proposed, checked against the calculator's field. Null when it cannot be used as it is. */
export function checkInput(f: Field, value: string): string | null {
  const v = value.trim();
  if (f.kind === "select") return (f.options ?? []).some((o) => o.value === v) ? v : null;
  if (f.kind !== "number" || !/^-?\d+(\.\d+)?$/.test(v)) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  if (f.min !== undefined && n < f.min) return null;
  if (f.max !== undefined && n > f.max) return null;
  if (f.integer && !Number.isInteger(n)) return null;
  return String(n);
}

/**
 * What the model answered, made safe to show: an unknown slug is treated as no pick, only fillable inputs of that calculator are kept,
 * each value is checked against its field, and the wording is shortened. The values shown are exactly the values that will be filled.
 */
export function readPick(raw: PickRaw, tools: Calculator[] = PICKABLE): ToolPick {
  const reason = clip(String(raw.reason ?? "").replace(/\s+/g, " ").trim(), 300);
  const calc = raw.slug === "none" ? undefined : tools.find((c) => c.slug === raw.slug);
  if (!calc) return { kind: "none", reason: reason || "No tool in the toolkit fits this description." };
  const inputs: Record<string, string> = {};
  const filled: { id: string; label: string; value: string }[] = [];
  for (const { id, value } of raw.inputs ?? []) {
    const f = calc.fields.find((x) => x.id === id);
    if (!f || !fillable(f) || id in inputs || typeof value !== "string") continue;
    const ok = checkInput(f, value);
    if (ok === null) continue;
    inputs[id] = ok;
    const label = f.kind === "select" ? f.options?.find((o) => o.value === ok)?.label ?? ok : ok;
    filled.push({ id, label: f.label, value: label });
  }
  const missing = (raw.missing ?? []).filter((m) => typeof m === "string" && m.trim()).slice(0, 4).map((m) => clip(m.replace(/\s+/g, " ").trim(), 120));
  return { kind: "tool", slug: calc.slug, href: `/tools/${publicSlugFor(calc.slug)}`, name: calc.name, reason, inputs, filled, missing };
}

import { z } from "zod";
import { wrapUntrusted } from "@/lib/ai/untrusted";
import { formatPassages, locateQuote, type Passage } from "@/lib/pdf/qa";
import type { ExtractionField } from "./extraction";

// "Fill from the PDF" for a review's extraction form: the model proposes a value for each field from numbered excerpts of the study's
// own PDF and copies the exact words that support it. Each proposal is then checked here: the quote must be found word for word in the
// stored text; a number must appear in that quote; a choice must be one of the field's choices. Anything that fails is dropped, never
// shown. Nothing here saves anything: the reviewer accepts each value on the page and saves the form as usual.

/** At most this many fields are sent in one request; longer forms are filled in parts. */
export const FILL_FIELDS = 40;
export const MAX_VALUE = 600;

export function fillSystem(fields: readonly ExtractionField[]): string {
  const line = (f: ExtractionField) => {
    const kind = f.type === "number" ? "a number" : f.type === "integer" ? "a whole number" : f.type === "yes_no" ? "yes or no"
      : f.type === "choice" ? `one of: ${(f.options ?? []).join(" | ")}` : f.type === "long_text" ? "a few sentences" : "a few words";
    return `- ${f.key}: ${f.label} (${kind})${f.help ? `. ${f.help}` : ""}`;
  };
  return `You help a reviewer extract data from one included study for a systematic or scoping review. You are given numbered excerpts of that study's paper, with PDF page numbers.

For each field below, give a value ONLY if the excerpts state it:
${fields.map(line).join("\n")}

Rules:
- Use ONLY the excerpts. Never add facts from your own knowledge, never calculate a value the paper does not state, and never guess.
- For each value, give the number of the excerpt it comes from and copy the exact words from that excerpt that support it (verbatim; "..." may join two parts of the same excerpt). For a number, the quote must contain that number as the paper writes it.
- Keep numbers exactly as the paper reports them, without units.
- For a choice field, answer with one of its choices exactly as written, or leave it out.
- Leave a field out if the excerpts do not state it. An empty result is better than a guess.
- Give at most one value per field.`;
}

export function fillSchema(fields: readonly ExtractionField[]) {
  const keys = fields.map((f) => f.key) as [string, ...string[]];
  return z.object({
    values: z.array(z.object({
      field: z.enum(keys).describe("The field's key."),
      value: z.string().describe("The value, stating only what the excerpt says. Numbers as digits."),
      excerpt: z.number().int().describe("The number of the excerpt the value comes from."),
      quote: z.string().describe("Exact words copied from that excerpt that support the value."),
    })).max(fields.length + 10),
  });
}
export type FillOutput = { values: { field: string; value: string; excerpt: number; quote: string }[] };

export function fillUser(study: { label: string; title: string }, passages: Passage[]): string {
  return wrapUntrusted(`Study: ${study.label}. ${study.title}\n\nExcerpts:\n\n${formatPassages(passages)}`);
}

/** Search wording for a field, used to pick excerpts when the whole paper does not fit. */
export const fieldQuery = (f: ExtractionField) => [f.label, f.help ?? "", ...(f.options ?? [])].join(" ").slice(0, 300);

export type ValueProposal = { field: string; label: string; value: string | number; quote: string; page: number };
export type FillCheck = { proposals: ValueProposal[]; dropped: number };

/** The numbers written in a text: "1,234", "12.5", "12·5" and "-3" all count. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(?<![\d.])[-−]?\d{1,3}(?:[, ]\d{3})+(?:[.·]\d+)?|(?<![\d.])[-−]?\d+(?:[.·]\d+)?/g)) {
    const n = Number(m[0].replace(/[, ]/g, "").replace("·", ".").replace("−", "-"));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

const clip = (s: string, max: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`;
};

/**
 * Keeps a proposal only if its quote is found word for word in the excerpt it cites (or another excerpt of the same paper), and its
 * value fits the field: a number that appears in the quote, a choice from the list, yes or no. The quote and page shown are the stored
 * text's own. One value per field, in form order.
 */
export function checkFill(out: FillOutput, fields: readonly ExtractionField[], passages: Passage[]): FillCheck {
  const byKey = new Map<string, ValueProposal>();
  let dropped = 0;
  for (const v of out.values) {
    const f = fields.find((x) => x.key === v.field);
    const raw = clip(v.value, MAX_VALUE);
    if (!f || !raw || byKey.has(v.field)) { if (raw) dropped++; continue; }
    const cited = passages.find((p) => p.n === v.excerpt);
    let found: { quote: string; page: number } | null = null;
    for (const p of cited ? [cited, ...passages.filter((x) => x !== cited)] : passages) {
      const q = locateQuote(p.text, v.quote);
      if (q) { found = { quote: q, page: p.page }; break; }
    }
    if (!found) { dropped++; continue; }
    let value: string | number = raw;
    if (f.type === "number" || f.type === "integer") {
      const n = Number(raw.replace(/,/g, "").replace("·", ".").replace("−", "-"));
      if (!Number.isFinite(n) || (f.type === "integer" && !Number.isInteger(n)) || !numbersIn(found.quote).some((x) => Math.abs(x - n) < 1e-9)) { dropped++; continue; }
      value = n;
    } else if (f.type === "choice") {
      const hit = (f.options ?? []).find((o) => o.toLowerCase() === raw.toLowerCase());
      if (!hit) { dropped++; continue; }
      value = hit;
    } else if (f.type === "yes_no") {
      const t = raw.toLowerCase();
      if (t !== "yes" && t !== "no") { dropped++; continue; }
      value = t;
    }
    byKey.set(f.key, { field: f.key, label: f.label, value, quote: found.quote, page: found.page });
  }
  return { proposals: fields.map((f) => byKey.get(f.key)).filter((p): p is ValueProposal => !!p), dropped };
}

import type { CitationCheck } from "./checks";
import type { JournalReview } from "./journal-review";
import type { FitItem } from "./journals";
import type { ChecklistId, ItemStatus } from "@/lib/checklists/data";

// "Ready to submit?": the checks a manuscript goes through before submission, gathered in one list in the Journal tab. It only reads
// results that already exist (the journal's limits, the citation style, the citation check, the project's reporting checklist marks
// and the last AI fit review); it runs no AI and changes nothing. "open" means not checked yet, never a pass.

export type ReadyStatus = "ok" | "todo" | "open";
export type ReadyItem = { id: string; label: string; status: ReadyStatus; detail: string };

/** The reporting guideline a Writing template is written to, where there is one. Others fall back to the one the design suggests. */
const TEMPLATE_GUIDELINE: Partial<Record<string, ChecklistId>> = {
  observational_article: "strobe", trial_article: "consort", diagnostic_accuracy_article: "stard", systematic_review: "prisma", case_report: "care",
};
export function guidelineFor(template: string, suggested: ChecklistId | null): ChecklistId | null {
  if (template === "narrative_review" || template === "conference_abstract") return null;
  // A scoping review written in the review template reports to PRISMA-ScR, not PRISMA 2020.
  if (template === "systematic_review" && suggested === "prisma_scr") return "prisma_scr";
  return TEMPLATE_GUIDELINE[template] ?? suggested;
}

export type ReadyInput = {
  /** The target journal's name, or null when none is chosen. */
  journal: string | null;
  /** The limits check, or null when the journal has no limits recorded for this article type. */
  fit: FitItem[] | null;
  /** The journal's citation style and the manuscript's own. */
  journalStyleId: string | null;
  styleId: string;
  citations: CitationCheck;
  /** The guideline's name, its item count and the researcher's marks on the project's checklist; null when no guideline applies. */
  reporting: { name: string; total: number; marks: Record<string, ItemStatus> } | null;
  review: JournalReview | null;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function readyList(i: ReadyInput): ReadyItem[] {
  const out: ReadyItem[] = [];
  if (!i.journal) out.push({ id: "journal", label: "Target journal", status: "open", detail: "Choose the journal you will submit to." });
  else if (!i.fit) out.push({ id: "journal", label: "Journal limits", status: "open", detail: `No limits recorded for this article type at ${i.journal}: check its instructions.` });
  else {
    const n = i.fit.filter((f) => f.status === "over" || f.status === "missing").length;
    out.push({ id: "journal", label: "Journal limits", status: n ? "todo" : "ok", detail: n ? `${plural(n, "thing")} to fix for ${i.journal}, listed below.` : `Within ${i.journal}'s recorded limits.` });
  }
  if (i.journal && i.journalStyleId) {
    const same = i.journalStyleId === i.styleId;
    out.push({ id: "style", label: "Citation style", status: same ? "ok" : "todo", detail: same ? `${i.journal}'s style.` : `Not ${i.journal}'s style. Choose the journal again, or pick its style below.` });
  }

  const c = i.citations;
  const parts = [
    c.statistics.length && `${plural(c.statistics.length, "figure")} with no citation`,
    c.missing.length && `${plural(c.missing.length, "citation")} to a reference no longer in the project`,
    c.unverifiable.length && `${plural(c.unverifiable.length, "cited reference")} with no abstract or PDF`,
  ].filter(Boolean);
  out.push({ id: "citations", label: "Citations", status: parts.length ? "todo" : "ok", detail: parts.length ? `${parts.join("; ")}. See AI, then Check citations.` : "No problems found." });

  if (i.reporting) {
    const marks = Object.values(i.reporting.marks);
    const done = marks.filter((m) => m === "reported" || m === "not_applicable").length;
    const left = i.reporting.total - done;
    out.push(!marks.length
      ? { id: "reporting", label: i.reporting.name, status: "open", detail: "Not checked yet. Run it in AI, then Check, or mark the Checklists tab." }
      : { id: "reporting", label: i.reporting.name, status: left ? "todo" : "ok", detail: left ? `${done} of ${i.reporting.total} items marked reported or not applicable; ${plural(left, "item")} to look at.` : `All ${i.reporting.total} items marked reported or not applicable.` });
  }

  if (i.journal) {
    const r = i.review;
    if (!r || r.journal !== i.journal) out.push({ id: "review", label: "AI fit review", status: "open", detail: `Not run yet for ${i.journal}.` });
    else {
      const major = r.comments.filter((x) => x.severity === "major").length;
      const scopeOff = r.scope.verdict === "does_not_fit" || r.scope.verdict === "partly";
      const bits = [major && `${plural(major, "major comment")}`, scopeOff && "a question about the scope"].filter(Boolean);
      out.push({ id: "review", label: "AI fit review", status: bits.length ? "todo" : "ok", detail: bits.length ? `${bits.join(" and ")} in the last review, below.` : "No major comments in the last review." });
    }
  }
  return out;
}

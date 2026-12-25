import type { Doc, DocNode } from "@/lib/writing/doc";
import type { ProtocolCompletion } from "./completion";
import type { SectionKey } from "./quality";

// The live protocol preview beside the protocol builder: the protocol document as it would be built now, split under its headings,
// each heading linked to the builder step where its text is written. Pure functions, so they can be tested.

/** A step of the protocol builder: one of its sections, or the protocol document step (front matter, appendices, build). */
export type BuilderStep = SectionKey | "document";

/** Which builder step writes the text under each heading of the protocol document (lib/writing/templates.ts, PROTOCOL_SECTIONS). */
export const HEADING_STEP: Readonly<Record<string, BuilderStep>> = {
  "declaration": "document",
  "approval": "document",
  "list of abbreviations": "document",
  "operational definitions": "document",
  "abstract": "document",
  "chapter one: introduction": "background",
  "background": "background",
  "problem statement": "background",
  "justification": "background",
  "research questions": "objectives",
  "objectives": "objectives",
  "conceptual framework": "variables",
  "scope of the study": "background",
  "chapter two: literature review": "background",
  "chapter three: methodology": "design",
  "study design": "design",
  "study setting": "identity",
  "study period": "identity",
  "study population and eligibility": "population",
  "sample size": "sample_size",
  "sampling procedure": "sample_size",
  "study variables": "variables",
  "data collection": "data_collection",
  "quality control": "data_collection",
  "data management and analysis": "statistics",
  "ethical considerations": "ethics",
  "study limitations": "ethics",
  "dissemination of results": "ethics",
  "references": "background",
  "appendices": "document",
  "appendix 1: consent form": "ethics",
  "appendix 2: questionnaires": "data_collection",
  "appendix 3: study budget": "document",
  "appendix 4: work plan and timeline": "document",
  "appendix 5: data management plan": "data_collection",
  "appendix 6: analysis plan": "statistics",
};

/** Headings whose text comes from elsewhere, so an empty one is not something to fill: the reference list is made from the citations. */
const NOT_FILLED_HERE = new Set(["references"]);

export type PreviewPart = {
  /** Position in the document, for React keys. */
  index: number;
  title: string;
  level: number;
  /** The builder step that writes this part. */
  step: BuilderStep;
  /** The text under the heading, up to the next heading. */
  body: DocNode[];
  /** Nothing written under it yet, and it is not a chapter whose parts follow. */
  toFill: boolean;
};

export const headingText = (n: DocNode): string => (n.content ?? []).map((c) => c.text ?? "").join("").replace(/\s+/g, " ").trim();

/** True when a node holds no text, citation or picture: the empty lines the template puts under each heading. */
export function isBlank(n: DocNode): boolean {
  if (n.type === "text") return !(n.text ?? "").trim();
  if (n.type === "citation" || n.type === "figure" || n.type === "horizontalRule") return false;
  return (n.content ?? []).every(isBlank);
}

/**
 * The document split under its headings. A heading the map does not know (chapter two's own headings, a further appendix) takes the
 * step of the heading before it; a further appendix belongs to the protocol document step, where it is written.
 */
export function previewParts(doc: Doc): PreviewPart[] {
  const parts: PreviewPart[] = [];
  let step: BuilderStep = "identity";
  doc.content.forEach((n, i) => {
    if (n.type === "heading") {
      const title = headingText(n);
      const key = title.toLowerCase();
      step = HEADING_STEP[key] ?? (/^appendix\s+\d+/.test(key) ? "document" : step);
      parts.push({ index: i, title, level: Number(n.attrs?.level ?? 1), step, body: [], toFill: false });
      return;
    }
    // Text before the first heading has nowhere to go in the outline; the protocol template always starts with a heading.
    if (parts.length && !isBlank(n)) parts[parts.length - 1].body.push(n);
  });
  parts.forEach((p, i) => {
    const next = parts[i + 1];
    const chapterWithParts = !!next && next.level > p.level;
    p.toFill = !p.body.length && !chapterWithParts && !NOT_FILLED_HERE.has(p.title.toLowerCase());
  });
  return parts;
}

/** The references cited in the document, in the order they are first cited, for numbering the preview's citations. */
export function citedOrder(doc: Doc): string[] {
  const seen: string[] = [];
  const walk = (n: DocNode) => {
    if (n.type === "citation") {
      for (const it of (n.attrs?.items as { id?: unknown }[] | undefined) ?? []) {
        if (typeof it?.id === "string" && !seen.includes(it.id)) seen.push(it.id);
      }
    }
    (n.content ?? []).forEach(walk);
  };
  doc.content.forEach(walk);
  return seen;
}

/** What is still missing, section by section, for the build button's list. Only the sections this design uses are counted. */
export function protocolGaps(completion: ProtocolCompletion): { key: SectionKey; missing: string[] }[] {
  return completion.sections.filter((s) => !s.complete).map((s) => ({ key: s.key, missing: s.missing }));
}

// Chapter two of a protocol, the literature review, as a Writing document (reorganisation plan, PR 12). Writing's AI works on it
// unchanged, with two differences that live here: the material for a heading is that heading and, for an objective heading, the
// objective with its research question and variables, instead of the whole protocol; and the drafting instructions say it is a
// protocol's literature review.

export const LIT_REVIEW_BRIEF = "This is the literature review (chapter two) of a research protocol, written before the study is done. Synthesise what the papers found on this heading: compare their designs, settings and results, say where they agree and disagree, and end with what is still unknown. Do not describe this study's own methods, results or sample size.";

export const litReviewTitle = (heading: string) => `Literature review of a study protocol, heading: ${heading}`;

/** The closing heading of chapter two, the gap in the literature ("Gap in the literature", "Research gap", "Summary of gaps"). */
export const isGapHeading = (heading: string) => /\bgaps?\b/i.test(heading);

export const LIT_REVIEW_GAP_BRIEF = "This heading closes the literature review: say what the studies discussed under the earlier headings leave unanswered, especially in this study's setting, and how this study's objectives answer it. Stay consistent with the gap stated in the protocol's Background, and do not repeat its wording. Cite only the numbered papers.";

export type ReviewObjective = { label: string; ref?: string | null; description: string; question?: string | null };
export type ReviewVariable = { variable_name: string; role: string; objective_refs?: string[] | null };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The objective a heading is about: its text appears in the heading, or the heading names it ("Specific objective 2"). */
export function objectiveForHeading<T extends ReviewObjective>(heading: string, objectives: T[]): T | null {
  const h = norm(heading);
  if (!h) return null;
  const byText = objectives.find((o) => {
    const d = norm(o.description);
    return d.length >= 12 && (h.includes(d) || h.includes(d.slice(0, 60)));
  });
  if (byText) return byText;
  const m = /\bspecific objective (\d{1,2})\b/.exec(h);
  if (m) return objectives.find((o) => norm(o.label) === `specific objective ${m[1]}`) ?? null;
  return null;
}

/**
 * What the AI is told about the study for one heading: the title and design, and for an objective heading that objective with its
 * research question and the variables that serve it; for any other heading, the objectives in brief.
 */
export function headingContext(
  heading: string, study: { title: string; design?: string | null }, objectives: ReviewObjective[], variables: ReviewVariable[],
  /** For the gap heading: the protocol's stated gap, and what the chapter's earlier headings say. */
  gap?: { protocolGap?: string | null; earlier?: string | null },
): string {
  const lines = [`Study title: ${study.title}`];
  if (study.design?.trim()) lines.push(`Design: ${study.design.trim()}`);
  lines.push(`Heading being written: ${heading}`);
  const o = objectiveForHeading(heading, objectives);
  if (o) {
    lines.push(`This heading is about ${o.label}: ${o.description.trim()}`);
    if (o.question?.trim()) lines.push(`Its research question: ${o.question.trim()}`);
    const vars = variables.filter((v) => o.ref && (v.objective_refs ?? []).includes(o.ref));
    if (vars.length) lines.push(`Variables that serve it: ${vars.map((v) => `${v.variable_name} (${v.role})`).join("; ")}`);
  } else if (objectives.length) {
    lines.push("The study's objectives:", ...objectives.map((x) => `- ${x.label}: ${x.description.trim()}`));
  }
  if (isGapHeading(heading)) {
    if (gap?.protocolGap?.trim()) lines.push(`The gap stated in the protocol's Background: ${gap.protocolGap.trim()}`);
    if (gap?.earlier?.trim()) lines.push(`What the earlier headings of this chapter say (the author's own text):\n${gap.earlier.trim().slice(0, 12000)}`);
  }
  return lines.join("\n");
}

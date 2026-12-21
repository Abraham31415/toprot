import { sizedObjectives } from "@/lib/protocol/objective-sample-size";
import { cleanAnalysisPlan, type LinkableObjective } from "@/lib/protocol/objective-links";

// The trace view (reorganisation plan, PR 24): each objective with its research question, the variables that serve it, the questions
// that collect each variable, the dataset column that holds it and the analyses that answer the objective, with the gaps flagged.
// Pure, so it can be tested; lib/consistency/load.ts gathers the inputs.

export type TraceInput = {
  objectives: (LinkableObjective & { ref?: string | null })[];
  variables: { name: string; slug: string; role: string; objectiveRefs: string[] }[];
  /** Latest saved version of each questionnaire: its title and the variable names it produces. */
  questionnaires: { title: string; slugs: string[] }[];
  datasets: { id: string; name: string; columns: string[] }[];
  mappings: { slug: string; datasetId: string; column: string }[];
  analysisPlan: unknown;
  analyses: { id: string; datasetId: string; title: string; objectiveRef: string | null }[];
};

export type TraceVariable = { name: string; slug: string; questions: string[]; column: { dataset: string; datasetId: string; column: string } | null; gaps: string[] };
export type TraceObjective = {
  ref: string; label: string; description: string; question: string | null; variables: TraceVariable[];
  planned: string[]; analyses: { id: string; datasetId: string; title: string }[]; gaps: string[];
};

/** Where a variable is collected: questionnaires whose columns include it (a "choose all that apply" question gives name_1, name_2...). */
function questionsFor(slug: string, qs: TraceInput["questionnaires"]): string[] {
  return qs.filter((q) => q.slugs.some((s) => s === slug || s.startsWith(`${slug}_`))).map((q) => q.title);
}

/** The dataset column holding a variable: the researcher's link first, then a column of the same name. */
function columnFor(slug: string, input: TraceInput): TraceVariable["column"] {
  const m = input.mappings.find((x) => x.slug === slug);
  const ds = m ? input.datasets.find((d) => d.id === m.datasetId && d.columns.includes(m.column)) : undefined;
  if (m && ds) return { dataset: ds.name, datasetId: ds.id, column: m.column };
  const byName = input.datasets.find((d) => d.columns.includes(slug));
  return byName ? { dataset: byName.name, datasetId: byName.id, column: slug } : null;
}

export function buildTrace(input: TraceInput): TraceObjective[] {
  const objectives = sizedObjectives(input.objectives.map((o) => ({ ...o, description: o.description ?? "" })));
  const plan = cleanAnalysisPlan(input.analysisPlan);
  const anyQuestionnaire = input.questionnaires.length > 0, anyDataset = input.datasets.length > 0;
  return objectives.map((o) => {
    const variables: TraceVariable[] = input.variables.filter((v) => v.role !== "identifier" && v.objectiveRefs.includes(o.ref)).map((v) => {
      const questions = questionsFor(v.slug, input.questionnaires);
      const column = columnFor(v.slug, input);
      const gaps = [
        ...(anyQuestionnaire && !questions.length ? ["no question collects it"] : []),
        ...(anyDataset && !column ? ["no dataset column"] : []),
      ];
      return { name: v.name, slug: v.slug, questions, column, gaps };
    });
    const planned = plan.filter((p) => p.objective_ref === o.ref).map((p) => [p.method, p.outcome && `of ${p.outcome}`, p.exposure && `by ${p.exposure}`].filter(Boolean).join(" "));
    const analyses = input.analyses.filter((a) => a.objectiveRef === o.ref).map(({ id, datasetId, title }) => ({ id, datasetId, title }));
    const gaps = [
      ...(o.objective_type === "secondary" && !(o.research_question ?? "").trim() ? ["no research question"] : []),
      ...(!variables.length ? ["no variables linked"] : []),
      ...(!planned.length ? ["no planned analysis"] : []),
      ...(anyDataset && !analyses.length ? ["no saved analysis yet"] : []),
    ];
    return { ref: o.ref, label: o.label, description: o.description, question: (o.research_question ?? "").trim() || null, variables, planned, analyses, gaps };
  });
}

/** Variables serving no objective (identifiers aside), which the trace cannot place. */
export function unlinkedVariables(input: TraceInput): string[] {
  return input.variables.filter((v) => v.role !== "identifier" && !v.objectiveRefs.length).map((v) => v.name);
}

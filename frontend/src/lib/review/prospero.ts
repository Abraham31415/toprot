import { cleanDesignDetails } from "@/lib/protocol/design-details";
import { cleanSites, countryName } from "@/lib/protocol/sites";
import type { ObjectiveRow, ProtocolVersionRow } from "@/lib/protocol/types";

// Answers for a PROSPERO registration, taken from the review protocol so they can be copied field by field into the PROSPERO form.
// Only what the protocol holds is offered; nothing is written for the researcher. Field names follow PROSPERO's registration form,
// which PROSPERO may reword, so each answer is labelled with the protocol part it came from as well.

export type ProsperoAnswer = { field: string; from: string; value: string };

const lines = (xs: readonly string[]) => xs.map((x) => x.trim()).filter(Boolean);
const bullets = (xs: readonly string[]) => lines(xs).map((x) => `- ${x}`).join("\n");
const longDate = (d: string | null | undefined) => {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return "";
  const t = new Date(`${d.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(t.getTime()) ? "" : t.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};

/** The PROSPERO fields this protocol can fill, in the form's order, and the fields it asks for that the protocol does not hold. */
export function prosperoAnswers(v: Pick<ProtocolVersionRow, "study_title" | "study_design" | "anticipated_start_date" | "anticipated_end_date" | "principal_investigator_name"
  | "research_question" | "target_population" | "setting" | "inclusion_criteria" | "exclusion_criteria" | "statistical_methods" | "design_details"> & { sites?: unknown; dissemination_plan?: string | null; site?: string | null },
  objectives: readonly Pick<ObjectiveRow, "objective_type" | "description" | "display_order">[]): { answers: ProsperoAnswer[]; missing: string[] } {
  const d = cleanDesignDetails(v.design_details);
  const sorted = [...objectives].sort((a, b) => a.display_order - b.display_order);
  const primary = sorted.filter((o) => o.objective_type === "primary").map((o) => o.description);
  const secondary = sorted.filter((o) => o.objective_type === "secondary").map((o) => o.description);
  const countries = [...new Set(cleanSites(v.sites, v.site).map((s) => countryName(s.country)).filter(Boolean))];
  const eligibility = [
    lines(v.inclusion_criteria ?? []).length ? `Inclusion:\n${bullets(v.inclusion_criteria ?? [])}` : "",
    lines(v.exclusion_criteria ?? []).length ? `Exclusion:\n${bullets(v.exclusion_criteria ?? [])}` : "",
  ].filter(Boolean).join("\n\n");
  const all: (ProsperoAnswer & { required?: boolean })[] = [
    { field: "Review title", from: "Title", value: v.study_title ?? "" },
    { field: "Anticipated or actual start date", from: "Start date", value: longDate(v.anticipated_start_date) },
    { field: "Anticipated completion date", from: "End date", value: longDate(v.anticipated_end_date) },
    { field: "Named contact", from: "Principal investigator", value: v.principal_investigator_name ?? "" },
    { field: "Review question", from: "Review question (PICO)", value: d.review_question || v.research_question || "" },
    { field: "Searches", from: "Databases and other sources", value: d.databases ?? "" },
    { field: "Search strategy", from: "Search strategy", value: d.search_strategy ?? "" },
    { field: "Participants or population", from: "Target population", value: v.target_population ?? "" },
    { field: "Eligibility (population, intervention or exposure, comparator and study types)", from: "Inclusion and exclusion criteria", value: eligibility },
    { field: "Context", from: "Setting", value: v.setting ?? "" },
    { field: "Main outcome(s)", from: "Primary objectives", value: primary.length > 1 ? bullets(primary) : primary[0] ?? "" },
    { field: "Additional outcome(s)", from: "Secondary objectives", value: secondary.length > 1 ? bullets(secondary) : secondary[0] ?? "" },
    { field: "Data extraction (selection and coding)", from: "Screening process and Data extraction", value: lines([d.screening_process ?? "", d.data_extraction ?? ""]).join("\n\n") },
    { field: "Risk of bias (quality) assessment", from: "Risk of bias tool", value: d.risk_of_bias_tool ?? "" },
    { field: "Strategy for data synthesis", from: "Synthesis method", value: d.synthesis_method || v.statistical_methods || "" },
    { field: "Type and method of review", from: "Study design", value: v.study_design ?? "" },
    { field: "Country", from: "Study sites", value: countries.join(", ") },
    { field: "Dissemination plans", from: "Dissemination of results", value: v.dissemination_plan ?? "" },
  ];
  return {
    answers: all.filter((a) => a.value.trim()),
    missing: [...all.filter((a) => !a.value.trim()).map((a) => a.field), "Condition or domain being studied", "Analysis of subgroups or subsets", "Review team members", "Funding sources", "Conflicts of interest", "Language", "Keywords"],
  };
}

/** All answers as one plain-text file, field name then answer. */
export function prosperoText(answers: readonly ProsperoAnswer[]): string {
  return answers.map((a) => `${a.field}\n${a.value.trim()}`).join("\n\n") + "\n";
}

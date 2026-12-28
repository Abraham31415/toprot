// Which area of the signed-in workspace a page belongs to, for the admin Engagement page. Only the area's name is counted, once per page
// opened, in a daily total with nobody attached: no account, no visitor code, no project id, no page address. Safe in the browser.
// The same list of names is accepted by public.usage_count_bump in the database (migration 20270325090000_admin_insights.sql).

export const AREAS = [
  "dashboard", "projects", "protocol", "references", "calculators", "questionnaires", "data_collection", "data_studio",
  "systematic_review", "writing", "documents", "execution", "supervision", "sharing", "library", "assistant", "teams", "account", "billing",
] as const;
export type Area = (typeof AREAS)[number];
export const isArea = (v: unknown): v is Area => typeof v === "string" && (AREAS as readonly string[]).includes(v);

export const AREA_LABELS: Record<Area, string> = {
  dashboard: "Dashboard", projects: "Projects and project overview", protocol: "Protocol builder", references: "References and evidence",
  calculators: "Calculations in a project", questionnaires: "Questionnaire builder", data_collection: "Data collection (forms and collectors)",
  data_studio: "Data Studio", systematic_review: "Systematic review (screening, extraction, risk of bias, certainty)", writing: "Writing",
  documents: "Documents and outputs", execution: "Milestones and deviations", supervision: "Supervision and review", sharing: "Sharing",
  library: "Library", assistant: "Research assistant", teams: "Teams", account: "Account and notifications", billing: "Billing and AI usage",
};

// Sections of a project, by the folder after /studies/<id>/.
const PROJECT_SECTIONS: Record<string, Area> = {
  protocol: "protocol", context: "protocol", discussion: "protocol", consistency: "protocol", checklists: "protocol",
  references: "references", evidence: "references",
  calculations: "calculators",
  questionnaires: "questionnaires",
  data: "data_studio",
  screening: "systematic_review", extraction: "systematic_review", "risk-of-bias": "systematic_review", certainty: "systematic_review",
  writing: "writing",
  documents: "documents", outputs: "documents", package: "documents", "deviation-report": "documents",
  milestones: "execution", deviations: "execution",
  review: "supervision",
  share: "sharing",
};

// Top-level workspace folders.
const TOP: Record<string, Area> = {
  dashboard: "dashboard", "data-studio": "data_studio", collect: "data_collection", writing: "writing", library: "library",
  assistant: "assistant", supervisor: "supervision", teams: "teams", account: "account", notifications: "account",
  billing: "billing", "ai-usage": "billing",
};

/** The workspace area of a page address, or null for public pages (which are counted as page views instead) and anything unknown. */
export function workspaceArea(path: unknown): Area | null {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) return null;
  const parts = path.split(/[?#]/)[0].split("/").filter(Boolean);
  if (parts.length === 0) return null;
  if (parts[0] === "studies") {
    if (parts.length <= 2) return "projects";
    if (parts[2] === "questionnaires" && parts[4] === "collectors") return "data_collection";
    return PROJECT_SECTIONS[parts[2]] ?? "projects";
  }
  return TOP[parts[0]] ?? null;
}

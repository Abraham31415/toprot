// Plan limits people run into, for the admin Engagement page. Each refusal adds one to a daily total for that limit, with nobody attached:
// no account, no project, no content. The same keys are accepted by public.usage_count_bump (migration 20270325090000_admin_insights.sql).

export const LIMIT_KEYS = ["projects", "team_projects", "ai_credits", "pdf_library", "pdf_file_size", "open_forms", "responses", "storage", "datasets", "collections"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export const LIMIT_LABELS: Record<LimitKey, string> = {
  projects: "Projects on the plan", team_projects: "Team projects", ai_credits: "AI credits", pdf_library: "PDF library (number or storage)",
  pdf_file_size: "PDF file size", open_forms: "Open forms", responses: "Responses per month", storage: "Data storage",
  datasets: "Datasets per project", collections: "Data collection projects",
};

// The database refusal codes for each limit.
const CODES: [RegExp, LimitKey][] = [
  [/\bplan_project_limit\b/, "projects"], [/\bteam_project_limit\b/, "team_projects"], [/\binsufficient_credits\b/, "ai_credits"],
  [/\bpdf_library_full\b|\bpdf_quota_exceeded\b/, "pdf_library"], [/\bpdf_file_too_large\b/, "pdf_file_size"], [/\bopen_form_limit\b/, "open_forms"],
  [/\bresponse_limit\b/, "responses"], [/\bstorage_full\b/, "storage"], [/\bds_dataset_limit\b/, "datasets"], [/\bcollection_limit\b/, "collections"],
];

/** The plan limit a refusal message stands for, or null for any other error. */
export function limitKeyFor(message: unknown): LimitKey | null {
  if (typeof message !== "string" || !message) return null;
  for (const [re, key] of CODES) if (re.test(message)) return key;
  return null;
}

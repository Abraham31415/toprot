import { STAGE_LABEL, STAGE_ORDER, type StageId } from "@/lib/protocol/pathways";

// Labels for the admin insights (user page, Users list, Engagement page). Everything shown is a count, a date or a plan limit: never a
// title, text, answer, dataset or AI chat. The keys come from public.admin_user_usage and public.admin_engagement.

export const USAGE_AREAS: { key: string; label: string }[] = [
  { key: "projects", label: "Projects created" },
  { key: "protocol", label: "Protocol versions saved (in their projects)" },
  { key: "references", label: "References saved (in their projects)" },
  { key: "calculations", label: "Calculations saved" },
  { key: "questionnaires", label: "Questionnaire versions saved" },
  { key: "forms", label: "Forms published" },
  { key: "responses", label: "Responses received (in their projects)" },
  { key: "datasets", label: "Datasets created" },
  { key: "analyses", label: "Analyses run" },
  { key: "screening", label: "Screening decisions" },
  { key: "extraction", label: "Extraction records" },
  { key: "library", label: "PDFs added to the library" },
  { key: "manuscripts", label: "Manuscripts created" },
  { key: "documents", label: "Documents generated" },
  { key: "assistant", label: "Questions to the research assistant" },
  { key: "ai", label: "AI requests" },
];
export const usageLabel = (key: string): string => USAGE_AREAS.find((a) => a.key === key)?.label ?? key;

export const MILESTONES: { key: string; label: string }[] = [
  { key: "registered", label: "Registered" },
  { key: "first_project", label: "First project" },
  { key: "first_ai_request", label: "First AI request" },
  { key: "first_protocol_locked", label: "First protocol locked" },
  { key: "first_questionnaire", label: "First questionnaire saved" },
  { key: "first_form_opened", label: "First form published" },
  { key: "first_response", label: "First response received" },
  { key: "first_analysis", label: "First analysis run" },
  { key: "first_manuscript", label: "First manuscript" },
  { key: "first_payment", label: "First payment" },
];

export const PLAN_LIMITS: Record<string, string> = {
  projects: "Projects", ai_credits: "AI credits", pdf_library: "PDF library", open_forms: "Open forms (fullest project)",
  responses: "Responses this month (fullest project)", storage: "Data storage",
};
export const planLimitLabel = (key: string): string => PLAN_LIMITS[key] ?? key;

export type LimitRow = { key: string; used: number; max: number | null; left?: number; state: "ok" | "near" | "at" };

/** "3 of 5", "12.5 MB of 250 MB" or "40.0 of 150.0 credits used, 110.0 left". */
export function limitUse(l: LimitRow): string {
  const n = (v: number) => v.toLocaleString("en-GB", { maximumFractionDigits: 1 });
  if (l.key === "storage") return `${mb(l.used)} of ${l.max === null ? "no limit" : mb(l.max)}`;
  if (l.key === "ai_credits") return `${n(l.left ?? 0)} credits left${l.max ? ` of ${n(l.max)} this period` : ""}`;
  return l.max === null ? `${n(l.used)} (no limit)` : `${n(l.used)} of ${n(l.max)}`;
}
const mb = (bytes: number) => `${(bytes / 1048576).toLocaleString("en-GB", { maximumFractionDigits: 1 })} MB`;

export const LIMIT_STATE: Record<LimitRow["state"], { text: string; tone: "success" | "warning" | "danger" }> = {
  ok: { text: "Room left", tone: "success" }, near: { text: "Nearly full", tone: "warning" }, at: { text: "Full", tone: "danger" },
};

export const stageLabel = (stage: string | null | undefined): string =>
  stage && (STAGE_ORDER as readonly string[]).includes(stage) ? STAGE_LABEL[stage as StageId] : "No project yet";

// The work plan and timeline appendix (20270316090000): each activity with the month it starts and the month it ends, stored in
// protocol_versions.work_plan as { activities: [{ activity, start: "YYYY-MM", end: "YYYY-MM" }] }. The protocol document sets it out
// as a chart table, one column a month, with the months each activity runs marked.

export type Activity = { activity: string; start: string; end: string };
export type WorkPlan = { activities?: Activity[] };

export const MAX_ACTIVITIES = 40;
/** A longer plan is set out as a list of dates instead of one column a month. */
export const MAX_CHART_MONTHS = 18;
export const SUGGESTED_ACTIVITIES = [
  "Proposal development", "Ethical approval", "Training of research assistants", "Pretesting of tools", "Data collection", "Data analysis",
  "Report writing", "Dissemination of results",
];

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const month = (v: unknown) => (typeof v === "string" && MONTH.test(v.trim()) ? v.trim() : "");
/** Months since year 0, so two months can be compared and counted. */
const index = (m: string) => { const [, y, mo] = MONTH.exec(m)!; return Number(y) * 12 + Number(mo) - 1; };
const label = (i: number, withYear: boolean) => {
  const d = new Date(Date.UTC(Math.floor(i / 12), i % 12, 1));
  return d.toLocaleDateString("en-GB", { month: "short", ...(withYear ? { year: "2-digit" } : {}), timeZone: "UTC" });
};
const longLabel = (m: string) => new Date(Date.UTC(Math.floor(index(m) / 12), index(m) % 12, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** The stored plan as a clean object. A start after its end is swapped. With `keepEmpty`, a row still being typed is kept. */
export function cleanWorkPlan(raw: unknown, keepEmpty = false): WorkPlan {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const list = (raw as Record<string, unknown>).activities;
  if (!Array.isArray(list)) return {};
  const activities: Activity[] = [];
  for (const x of list) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    const o = x as Record<string, unknown>;
    const activity = typeof o.activity === "string" ? o.activity.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    let start = month(o.start), end = month(o.end);
    if (!keepEmpty) {
      if (!activity) continue;
      if (!start && end) start = end;
      if (!end && start) end = start;
      if (start && end && index(start) > index(end)) [start, end] = [end, start];
    }
    activities.push({ activity, start, end });
    if (activities.length >= MAX_ACTIVITIES) break;
  }
  return activities.length ? { activities } : {};
}

/** "2027-01" from an ISO date, for the first activity's start. */
export const monthOf = (iso: string | null | undefined) => (/^\d{4}-\d{2}/.test(iso ?? "") ? (iso as string).slice(0, 7) : "");

/**
 * The plan as table rows. Within MAX_CHART_MONTHS, a chart: Activity, then one column a month (with the year when the plan crosses
 * one), each month the activity runs marked "■". Longer, a list: Activity, Start, End. Activities without both months are left
 * out. Null when none has them.
 */
export function workPlanTable(p: WorkPlan): { headers: string[]; rows: string[][] } | null {
  const acts = (p.activities ?? []).filter((a) => a.activity && a.start && a.end);
  if (!acts.length) return null;
  const first = Math.min(...acts.map((a) => index(a.start))), last = Math.max(...acts.map((a) => index(a.end)));
  const span = last - first + 1;
  if (span > MAX_CHART_MONTHS) return { headers: ["Activity", "Start", "End"], rows: acts.map((a) => [a.activity, longLabel(a.start), longLabel(a.end)]) };
  const crossesYear = Math.floor(first / 12) !== Math.floor(last / 12);
  const months = Array.from({ length: span }, (_, i) => first + i);
  return {
    headers: ["Activity", ...months.map((m) => label(m, crossesYear))],
    rows: acts.map((a) => [a.activity, ...months.map((m) => (m >= index(a.start) && m <= index(a.end) ? "■" : ""))]),
  };
}

import { limitsByPlan, moreLimits, type LimitsByPlan, type MoreLimits } from "./plan-display";

// Server only: every plan limit the pricing and billing pages show, read from the tables the app enforces them from. A table that cannot
// be read is left out, and the pages leave out its rows rather than guess.

type Db = { from: (table: string) => { select: (cols: string) => PromiseLike<{ data: unknown; error: unknown }> } };

const DS = "plan_key, max_datasets_per_project, max_rows, max_columns, max_upload_bytes, max_project_storage_bytes, max_account_storage_bytes, max_analyses_per_day, max_versions_per_dataset, exports, can_combine";

export async function loadPlanLimits(db: Db): Promise<{ limits: LimitsByPlan; more: MoreLimits }> {
  const read = async (table: string, cols: string) => {
    try { const r = await db.from(table).select(cols); return r.error ? null : (r.data as Record<string, unknown>[] | null); } catch { return null; }
  };
  const [ds, library, collection, people, team] = await Promise.all([
    read("ds_plan_limits", DS),
    read("pdf_plan_limits", "plan_key, max_documents, max_storage_bytes, max_file_bytes"),
    read("dc_plan_limits", "plan_key, max_open_forms, max_responses_per_month, team_tools, live_datasets"),
    read("collab_role_limits", "plan_key, role, max_per_project"),
    read("team_limits", "plan_key, limit_key, value"),
  ]);
  return { limits: limitsByPlan(ds), more: moreLimits({ library, collection, people, team }) };
}

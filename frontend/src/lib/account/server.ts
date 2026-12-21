import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { deletionBlockers, type DeletionFacts } from "./deletion";

type Admin = SupabaseClient;

/** The facts the deletion rules need, read with the service client for this one person. */
export async function loadDeletionFacts(db: Admin, userId: string): Promise<DeletionFacts> {
  const [sub, owned, admin, audit] = await Promise.all([
    db.from("ai_subscriptions").select("status, current_period_end, cancel_at_period_end, provider_subscription_id").eq("user_id", userId).maybeSingle(),
    db.from("team_memberships").select("teams(name)").eq("user_id", userId).eq("role", "owner"),
    db.from("app_admins").select("user_id").eq("user_id", userId).maybeSingle(),
    db.from("admin_audit_log").select("id").eq("actor_id", userId).limit(1),
  ]);
  const failed = [sub, owned, admin, audit].find((r) => r.error);
  if (failed?.error) throw new Error(`deletion_facts: ${failed.error.message}`);
  const ownedTeams = (owned.data ?? []).map((r) => {
    const t = (r as { teams: { name: string } | { name: string }[] | null }).teams;
    return (Array.isArray(t) ? t[0]?.name : t?.name) ?? "Untitled team";
  });
  return { subscription: sub.data ?? null, ownedTeams, isAdmin: !!admin.data, inAdminAudit: (audit.data ?? []).length > 0 };
}

export async function blockersFor(userId: string): Promise<string[]> {
  return deletionBlockers(await loadDeletionFacts(createAdminClient(), userId));
}

/** Projects this person owns, which are deleted with the account, with how many other people have access to each. */
export async function ownedProjects(db: Admin, userId: string): Promise<{ id: string; title: string; members: number }[]> {
  const { data, error } = await db.from("studies").select("id, title, project_memberships(count)").eq("owner_id", userId).order("created_at");
  if (error) throw new Error(`owned_projects: ${error.message}`);
  return (data ?? []).map((s) => {
    const m = (s as { project_memberships?: { count: number }[] }).project_memberships;
    return { id: s.id as string, title: (s.title as string) || "Untitled project", members: m?.[0]?.count ?? 0 };
  });
}

// Tables copied into "Download my data". Project tables are read for the projects this person owns; personal tables by their own id.
const PROJECT_TABLES = [
  "protocol_versions", "amendments", "milestones", "deviations", "deviation_reports", "study_references", "reference_collections", "study_reference_links",
  "saved_calculations", "manuscripts", "reporting_checklist_items", "project_contexts", "review_submissions", "review_approvals", "review_threads",
  "review_comments", "review_tasks", "ds_datasets", "ds_analyses", "ds_charts", "generated_outputs",
] as const;
const PERSONAL_TABLES: { table: string; column: string }[] = [
  { table: "project_memberships", column: "user_id" }, { table: "team_memberships", column: "user_id" },
  { table: "pdf_documents", column: "owner_id" }, { table: "pdf_annotations", column: "owner_id" },
  { table: "assistant_threads", column: "owner_id" }, { table: "assistant_messages", column: "owner_id" },
  { table: "notification_preferences", column: "user_id" }, { table: "ai_subscriptions", column: "user_id" },
  { table: "payments", column: "user_id" }, { table: "ai_credit_transactions", column: "user_id" },
];
const PAGE = 1000;

async function allRows(db: Admin, table: string, column: string, values: string[]): Promise<unknown[] | { error: string }> {
  if (values.length === 0) return [];
  const rows: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from(table).select("*").in(column, values).range(from, from + PAGE - 1);
    if (error) return { error: "Could not be read; write to us and we will send it." };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/**
 * Everything we hold about this person in one JSON document: account details, profile, the projects they own with their contents, and
 * their personal records. Uploaded files are listed (name, size) but not included; they can be downloaded from the app.
 */
export async function exportFor(user: { id: string; email?: string | null; created_at?: string; last_sign_in_at?: string | null }) {
  const db = createAdminClient();
  const [{ data: profile }, { data: studies }] = await Promise.all([
    db.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    db.from("studies").select("*").eq("owner_id", user.id),
  ]);
  const ids = (studies ?? []).map((s) => s.id as string);
  const projectData: Record<string, unknown> = {};
  for (const t of PROJECT_TABLES) projectData[t] = await allRows(db, t, "study_id", ids);
  const personal: Record<string, unknown> = {};
  for (const p of PERSONAL_TABLES) personal[p.table] = await allRows(db, p.table, p.column, [user.id]);
  return {
    exported_at: new Date().toISOString(),
    about: "Your Toprot data. Projects you own are included in full; projects other people own and share with you are not.",
    account: { id: user.id, email: user.email ?? null, created_at: user.created_at ?? null, last_sign_in_at: user.last_sign_in_at ?? null },
    profile: profile ?? null,
    projects: studies ?? [],
    project_data: projectData,
    personal,
  };
}

/** Removes every file under a folder of a storage bucket (list() is one level deep, so this walks down). Returns how many failed. */
async function removeFolder(db: Admin, bucket: string, prefix: string, depth = 0): Promise<number> {
  if (depth > 6) return 0;
  let failed = 0;
  for (;;) {
    const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 1000 });
    if (error) return failed + 1;
    if (!data || data.length === 0) return failed;
    const files = data.filter((e) => e.id !== null).map((e) => `${prefix}/${e.name}`);
    const folders = data.filter((e) => e.id === null).map((e) => `${prefix}/${e.name}`);
    for (const f of folders) failed += await removeFolder(db, bucket, f, depth + 1);
    if (files.length > 0) {
      const r = await db.storage.from(bucket).remove(files);
      if (r.error) return failed + 1;
    }
    if (data.length < 1000) return failed;
  }
}

/** Where this person's files are, worked out before the account (and the rows that point at the files) is deleted. */
export async function filesToRemove(db: Admin, userId: string, ownedProjectIds: string[]) {
  const folders: { bucket: string; prefix: string }[] = [
    { bucket: "research-pdfs", prefix: userId },
    { bucket: "manuscript-figures", prefix: userId },
  ];
  for (const id of ownedProjectIds) for (const bucket of ["protocol-outputs", "ds-data", "ds-uploads", "project-documents"]) folders.push({ bucket, prefix: id });
  // Figures that collaborators uploaded to this person's manuscripts are kept under the collaborator's folder.
  if (ownedProjectIds.length > 0) {
    const [{ data: manuscripts }, { data: members }] = await Promise.all([
      db.from("manuscripts").select("id").in("study_id", ownedProjectIds),
      db.from("project_memberships").select("user_id").in("study_id", ownedProjectIds),
    ]);
    const people = [...new Set((members ?? []).map((m) => m.user_id as string))];
    for (const m of manuscripts ?? []) for (const p of people) folders.push({ bucket: "manuscript-figures", prefix: `${p}/${m.id}` });
  }
  return folders;
}

export async function removeFiles(db: Admin, folders: { bucket: string; prefix: string }[]): Promise<number> {
  let failed = 0;
  for (const f of folders) failed += await removeFolder(db, f.bucket, f.prefix);
  return failed;
}

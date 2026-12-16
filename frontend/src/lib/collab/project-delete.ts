import type { SupabaseClient } from "@supabase/supabase-js";

// Deleting a project (supabase/migrations/20261230090000_project_trash.sql). The database closes the project at once; purging removes
// its files through the Storage API and then its records. A purge that cannot remove every file stops before touching the records, so
// nothing is left pointing at missing files, and the daily housekeeping job tries it again.

export const TRASH_DAYS = 30;

const MESSAGES: Record<string, string> = {
  not_project_owner: "Only the project owner can delete or restore a project.",
  not_found: "This project no longer exists or has already been deleted.",
  title_mismatch: "Type the project's title exactly to confirm.",
  plan_project_limit: "You are at your plan's project limit. Delete another project, or upgrade, before restoring this one.",
  team_project_limit: "The team is at its project limit. Delete another team project before restoring this one.",
};

export function projectDeleteError(message: string | undefined | null): string {
  for (const code of Object.keys(MESSAGES)) if (message?.includes(code)) return MESSAGES[code];
  return "Something went wrong. Try again.";
}

type File = { bucket: string; name: string };

/** Purges one project that is due. Returns true once the project's files and records are gone. Never throws. */
export async function purgeProject(db: SupabaseClient, studyId: string): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("study_purge_files", { p_study: studyId });
    if (error) return false;
    const byBucket = new Map<string, string[]>();
    for (const f of (Array.isArray(data) ? data : []) as File[]) {
      if (typeof f?.bucket !== "string" || typeof f?.name !== "string") continue;
      byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.name]);
    }
    for (const [bucket, names] of byBucket) {
      for (let i = 0; i < names.length; i += 100) {
        const r = await db.storage.from(bucket).remove(names.slice(i, i + 100));
        if (r.error) return false;
      }
    }
    const purged = await db.rpc("study_purge", { p_study: studyId });
    return !purged.error && purged.data === true;
  } catch {
    return false;
  }
}

/** For the daily job: purges projects whose time in Trash is over, and any permanent delete that did not finish. */
export async function purgeDueProjects(db: SupabaseClient, limit = 20): Promise<{ purged: number; failed: number }> {
  const out = { purged: 0, failed: 0 };
  const { data, error } = await db.rpc("study_purge_due", { p_limit: limit });
  if (error || !Array.isArray(data)) return out;
  for (const id of data as string[]) {
    if (await purgeProject(db, id)) out.purged++; else out.failed++;
  }
  return out;
}

import type { SupabaseClient } from "@supabase/supabase-js";

/** Stores a verified iD on the profile with the service role. "taken" when another account already has it. */
export async function linkOrcid(db: SupabaseClient, userId: string, orcid: string): Promise<"linked" | "taken" | "error"> {
  const { data: other } = await db.from("profiles").select("id").eq("orcid_id", orcid).neq("id", userId).maybeSingle();
  if (other) return "taken";
  const { error } = await db.from("profiles").update({ orcid_id: orcid, orcid_verified_at: new Date().toISOString() }).eq("id", userId);
  if (error) return error.code === "23505" ? "taken" : "error";
  return "linked";
}

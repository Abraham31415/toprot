import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type Profile = {
  id: string;
  role: "student" | "supervisor" | null;
  full_name: string;
  institution: string | null;
  created_at: string;
  /** Present once the ORCID migration (plan PR 31) has run and the researcher has linked an iD. */
  orcid_id?: string | null;
};

/**
 * The signed-in user, checked with the Auth server. Wrapped in React's cache so the layouts and the page of one request share
 * a single lookup instead of each asking the Auth server again (outside a server render, such as in a server action, it is a
 * plain call).
 */
export const getSessionUser = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
});

/** The signed-in user's profile row, or null when signed out. Shared across one request in the same way as getSessionUser. */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  return data as Profile | null;
});

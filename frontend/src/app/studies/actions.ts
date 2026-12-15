"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createStudyRecord } from "@/lib/protocol/create-study";
import { redirect } from "next/navigation";

export type CreateStudyState = { error?: string } | undefined;

export async function createStudy(
  _prevState: CreateStudyState,
  formData: FormData,
): Promise<CreateStudyState> {
  const title = (formData.get("title") as string)?.trim();
  if (!title) return { error: "Study title is required." };

  const profile = await getCurrentProfile();
  if (!profile) return { error: "Sign in to create a study." };

  const r = await createStudyRecord(await createClient(), profile.id, title);
  if (r.error !== undefined) return { error: r.error };

  redirect(`/studies/${r.id}/protocol`);
}

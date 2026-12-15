"use server";

import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { redirect } from "next/navigation";
import { sendDueEmailsSoon } from "@/lib/lifecycle/kick";
import { safeNext } from "@/lib/collab/next-path";

export type OnboardingState = { error?: string } | undefined;

export async function chooseRole(
  _prevState: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  const role = formData.get("role") as string;
  if (role !== "student" && role !== "supervisor") {
    return { error: "Invalid role." };
  }

  const next = safeNext(formData.get("next"));
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role) redirect(next ?? (profile.role === "supervisor" ? "/supervisor" : "/dashboard"));

  const supabase = await createClient();

  const { error } = await supabase.from("profiles").update({ role }).eq("id", profile.id);
  if (error) return { error: error.message };

  if (role === "supervisor") {
    const { error: workspaceError } = await supabase
      .from("workspaces")
      .insert({ supervisor_id: profile.id, name: `${profile.full_name || "My"}'s workspace` });
    if (workspaceError) return { error: workspaceError.message };
  }

  // The welcome email (when it is switched on in the admin console) goes out once this response has been sent.
  sendDueEmailsSoon(profile.id);
  redirect(next ?? (role === "supervisor" ? "/supervisor" : "/dashboard"));
}

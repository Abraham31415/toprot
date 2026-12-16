"use server";

import { createClient } from "@/lib/supabase/server";
import { appOrigin } from "@/lib/app-origin";
import { friendlyAuthError } from "@/lib/auth-errors";

export type ForgotPasswordState = { error?: string; sent?: boolean } | undefined;

export async function requestPasswordReset(
  _prevState: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const email = (formData.get("email") as string)?.trim();
  if (!email) return { error: "Email is required." };

  // The link in the email is built on our own address (appOrigin), never on the Origin header the request claims.
  const origin = await appOrigin();
  const supabase = await createClient();

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });

  if (error) return { error: friendlyAuthError(error.message) };
  return { sent: true };
}

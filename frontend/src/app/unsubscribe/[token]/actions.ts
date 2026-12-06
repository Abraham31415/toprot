"use server";

import { createAdminClient } from "@/lib/supabase/admin";

const TOKEN = /^[0-9a-f]{64}$/;

export async function unsubscribeAction(_prev: { ok: boolean; error?: string } | undefined, f: FormData): Promise<{ ok: boolean; error?: string }> {
  const token = String(f.get("token") ?? "");
  if (!TOKEN.test(token)) return { ok: false, error: "This unsubscribe link is not valid." };
  const { data, error } = await createAdminClient().rpc("email_unsubscribe", { p_token: token });
  if (error) return { ok: false, error: "Something went wrong. Try again in a moment." };
  if (!data) return { ok: false, error: "This unsubscribe link is not valid." };
  return { ok: true };
}

"use server";

import { cookies } from "next/headers";
import { safeNext } from "@/lib/collab/next-path";
import { RETURN_COOKIE, RETURN_COOKIE_OPTIONS, SAVED_RETURN_KEY, typedReturnPath } from "@/lib/auth/return-path";
import { createClient } from "@/lib/supabase/server";

/** Remembers where to return after Google sign-in. Only our own known paths are kept. */
export async function rememberReturnPath(next: string): Promise<void> {
  const path = safeNext(next);
  if (path) (await cookies()).set(RETURN_COOKIE, path, RETURN_COOKIE_OPTIONS);
}

/** After confirming a new account from its email: where the person was going when they signed up, used once. */
export async function takeReturnPath(): Promise<string | null> {
  const store = await cookies();
  const path = safeNext(store.get(RETURN_COOKIE)?.value);
  if (store.has(RETURN_COOKIE)) store.delete(RETURN_COOKIE);
  // Taken off the account even when this browser's cookie already says where to go, so it is not left there.
  const saved = await takeSavedReturnPath();
  return path ?? saved;
}

async function takeSavedReturnPath(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const value = (await supabase.auth.getUser()).data.user?.user_metadata?.[SAVED_RETURN_KEY];
    if (value) await supabase.auth.updateUser({ data: { [SAVED_RETURN_KEY]: null } });
    return typedReturnPath(value);
  } catch {
    return null;
  }
}

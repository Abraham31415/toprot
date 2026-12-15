"use server";

import { cookies } from "next/headers";
import { safeNext } from "@/lib/collab/next-path";
import { RETURN_COOKIE, RETURN_COOKIE_OPTIONS } from "@/lib/auth/return-path";

/** Remembers where to return after Google sign-in. Only our own known paths are kept. */
export async function rememberReturnPath(next: string): Promise<void> {
  const path = safeNext(next);
  if (path) (await cookies()).set(RETURN_COOKIE, path, RETURN_COOKIE_OPTIONS);
}

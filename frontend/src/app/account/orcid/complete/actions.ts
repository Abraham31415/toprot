"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeNext } from "@/lib/collab/next-path";
import { linkOrcid } from "@/lib/orcid/link";
import { PENDING_COOKIE, PENDING_PATH, readPending } from "@/lib/orcid/pending";

/** Links the iD held after "Sign in with ORCID" to the account now signed in, on the researcher's yes. */
export async function linkPendingOrcid(formData: FormData): Promise<void> {
  const store = await cookies();
  const orcid = readPending(store.get(PENDING_COOKIE)?.value);
  store.delete({ name: PENDING_COOKIE, path: PENDING_PATH });
  const next = safeNext(formData.get("next"));
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) redirect("/login");
  if (!orcid) redirect("/account?orcid=error");
  const r = await linkOrcid(createAdminClient(), user.id, orcid);
  redirect(r === "linked" && next ? next : `/account?orcid=${r}`);
}

/** Forgets the held iD without linking it. */
export async function discardPendingOrcid(formData: FormData): Promise<void> {
  (await cookies()).delete({ name: PENDING_COOKIE, path: PENDING_PATH });
  redirect(safeNext(formData.get("next")) ?? "/dashboard");
}

import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Container, PageHeader, buttonClass } from "@/components/ds";
import { getSessionUser } from "@/lib/supabase/profile";
import { safeNext } from "@/lib/collab/next-path";
import { orcidUrl } from "@/lib/orcid/orcid";
import { PENDING_COOKIE, readPending } from "@/lib/orcid/pending";
import { discardPendingOrcid, linkPendingOrcid } from "./actions";

export const metadata: Metadata = { title: "Link your ORCID iD", robots: { index: false } };
export const dynamic = "force-dynamic";

// After "Sign in with ORCID" found no account with that iD, the researcher logged in or signed up. Ask before linking it.
export default async function CompleteOrcidPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const orcid = readPending((await cookies()).get(PENDING_COOKIE)?.value);
  if (!orcid) redirect(next ?? "/dashboard");
  return (
    <Container width="narrow">
      <PageHeader title="Link your ORCID iD?" lead={<>Then you can sign in with ORCID next time.</>} />
      <div className="rounded-card border border-line bg-surface p-5">
        <p className="text-sm text-ink-soft">ORCID iD</p>
        <p className="break-all font-medium text-ink"><a href={orcidUrl(orcid)} target="_blank" rel="noreferrer" className="text-primary underline">{orcidUrl(orcid)}</a></p>
        <p className="mt-3 text-sm text-ink-soft">ToProt account</p>
        <p className="break-all font-medium text-ink">{user.email}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <form action={linkPendingOrcid}>
            {next && <input type="hidden" name="next" value={next} />}
            <button type="submit" className={buttonClass("primary")}>Link this iD</button>
          </form>
          <form action={discardPendingOrcid}>
            {next && <input type="hidden" name="next" value={next} />}
            <button type="submit" className={buttonClass("secondary")}>Not now</button>
          </form>
        </div>
      </div>
    </Container>
  );
}

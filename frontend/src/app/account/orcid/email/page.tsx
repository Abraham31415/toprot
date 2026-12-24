import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Container, Hint, PageHeader, buttonClass } from "@/components/ds";
import { getSessionUser } from "@/lib/supabase/profile";
import { safeNext } from "@/lib/collab/next-path";
import { isPlaceholderEmail } from "@/lib/auth/no-email";
import { AddEmailForm } from "./add-email-form";
import { switchToExistingAccount } from "./actions";

export const metadata: Metadata = { title: "Add your email", robots: { index: false } };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  taken: "Another ToProt account already uses that email. If it is yours, use that account instead (below).",
  link: "That link is not for this account, or it has run out. Send a new one.",
  failed: "Your email could not be added just now. Send a new link and try again.",
  has_projects: "This account already has projects, so it cannot be removed here. Add your email instead.",
  not_removed: "This account could not be removed just now. Try again.",
};

// After "Sign in with ORCID" made a new account with no email: asked once. Receipts, invitations and password resets need one.
export default async function AddEmailPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next: rawNext, error } = await searchParams;
  const next = safeNext(rawNext);
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isPlaceholderEmail(user.email)) redirect(next ?? "/dashboard");
  const fromOrcid = user.user_metadata?.orcid_signup === true;
  return (
    <Container width="narrow">
      <PageHeader title="Add your email" lead="Your ORCID record doesn't share one. ToProt needs it for receipts, invitations and password resets." />
      <div className="flex flex-col gap-6 pb-16">
        <section className="rounded-card border border-line bg-surface p-5">
          {error && ERRORS[error] && <p role="alert" className="mb-4 text-sm text-danger-ink">{ERRORS[error]}</p>}
          <AddEmailForm next={next} />
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <Link href={next ?? "/dashboard"} className="text-sm text-ink-soft underline">Not now</Link>
            <Hint><p>We send a link to the address. Opening it adds the email to this account. You can also add it later in Account settings.</p></Hint>
          </div>
        </section>
        {fromOrcid && (
          <section className="rounded-card border border-line bg-surface p-5">
            <h2 className="text-base font-semibold text-ink">Already have a ToProt account?</h2>
            <p className="mt-1 text-sm text-ink-soft">Use it instead, so your projects stay in one place. ToProt removes this new, empty account, then you log in and link your ORCID iD to your own account.</p>
            <form action={switchToExistingAccount} className="mt-4">
              {next && <input type="hidden" name="next" value={next} />}
              <button type="submit" className={buttonClass("secondary")}>Use my existing account</button>
            </form>
          </section>
        )}
      </div>
    </Container>
  );
}

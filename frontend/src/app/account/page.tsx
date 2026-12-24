import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/profile";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { Container, PageHeader, buttonClass } from "@/components/ds";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { deletionBlockers } from "@/lib/account/deletion";
import { loadDeletionFacts, ownedProjects } from "@/lib/account/server";
import { orcidConfigured } from "@/lib/orcid/orcid";
import { isPlaceholderEmail } from "@/lib/auth/no-email";
import { secretsConfigured } from "@/lib/crypto/secrets";
import { providerConfigured } from "@/lib/cloud/providers";
import { cloudStatuses } from "@/lib/cloud/tokens";
import { CloudSection, DeleteForm, EmailForm, OrcidSection, PasswordForm, ProfileForm } from "./forms";

export const metadata: Metadata = { title: "Account settings", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ orcid?: string; cloud?: string; provider?: string }> }) {
  const { orcid: orcidStatus, cloud: cloudStatus, provider: cloudProvider } = await searchParams;
  const supabase = await createClient();
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/account");
  const db = createAdminClient();
  const [{ data: profile }, facts, projects, cloud] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    loadDeletionFacts(db, user.id).catch(() => null),
    ownedProjects(db, user.id).catch(() => []),
    cloudStatuses(db, user.id).catch(() => []),
  ]);
  const cloudOn = { google: providerConfigured("google") && secretsConfigured(), microsoft: providerConfigured("microsoft") && secretsConfigured() };
  const hasPassword = (user.identities ?? []).some((i) => i.provider === "email");
  // If the checks cannot be read, deletion is not offered rather than offered without them.
  const blockers = facts ? deletionBlockers(facts) : ["We could not check your account just now. Reload the page to try again."];
  const email = user.email ?? "";

  return (
    <Container width="default">
      <PageHeader title="Account settings" eyebrow="Account" lead="Your details, how you sign in, and your data." />
      <div className="flex flex-col gap-6 pb-16">
        <ProfileForm fullName={profile?.full_name ?? ""} institution={profile?.institution ?? ""} />
        <OrcidSection orcid={(profile as { orcid_id?: string | null } | null)?.orcid_id ?? null} configured={orcidConfigured()} status={orcidStatus} />
        <CloudSection connections={cloud} configured={cloudOn} status={cloudStatus} statusProvider={cloudProvider} />
        {isPlaceholderEmail(email) ? (
          <section aria-labelledby="email-title" className="rounded-card border border-line bg-surface p-5">
            <h2 id="email-title" className="text-base font-semibold text-ink">Email</h2>
            <p className="mt-1 text-sm text-ink-soft">You made this account with ORCID and have not added an email yet. Receipts, invitations and password resets need one.</p>
            <a href="/account/orcid/email?next=/account" className={`${buttonClass("secondary")} mt-4`}>Add your email</a>
          </section>
        ) : <EmailForm email={email} />}
        <PasswordForm hasPassword={hasPassword} />
        <section aria-labelledby="data-title" className="rounded-card border border-line bg-surface p-5">
          <h2 id="data-title" className="text-base font-semibold text-ink">Your data</h2>
          <p className="mt-1 text-sm text-ink-soft">
            One file with your account details and everything in the projects you own: protocols, references, data set details, analyses,
            manuscripts and reviews, plus your library list, assistant conversations and payments. Uploaded files are listed, not included.
          </p>
          <a href="/account/export" download className={`${buttonClass("secondary")} mt-4`}>
            <Download className="h-4 w-4" aria-hidden="true" /> Download my data
          </a>
        </section>
        <DeleteForm email={email} hasPassword={hasPassword} blockers={blockers} projects={projects} />
      </div>
    </Container>
  );
}

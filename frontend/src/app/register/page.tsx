import type { Metadata } from "next";
import { RegisterForm } from "./register-form";
import { AuthLayout } from "@/components/auth/auth-layout";
import { safeNext } from "@/lib/collab/next-path";
import { carriesQuestion } from "@/lib/assistant/free-question";
import { carriesTitle } from "@/lib/protocol/start-title";
import { orcidConfigured } from "@/lib/orcid/orcid";
import { COMPLETE_PATH } from "@/lib/orcid/pending";
import { microsoftSignInEnabled } from "@/lib/auth/providers";

export const metadata: Metadata = { title: "Create your account", robots: { index: false } };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  // Back from "Sign in with ORCID" with an iD no account has: they link it once the account exists.
  const fromOrcid = !!next?.startsWith(COMPLETE_PATH);
  const microsoft = await microsoftSignInEnabled();
  return (
    <AuthLayout
      title="Create your account"
      subtitle={fromOrcid ? "Create your account, then link the ORCID iD you just signed in with." : carriesQuestion(next) ? "Your question will be waiting for you. The first one is free." : carriesTitle(next) ? "Your study title will be waiting for you. Free to start." : "Free to start."}
      switchLink={{ prompt: "Already have an account?", label: "Log in", href: next ? `/login?next=${encodeURIComponent(next)}` : "/login" }}
    >
      <RegisterForm next={next} orcid={orcidConfigured() && !fromOrcid} microsoft={microsoft} />
    </AuthLayout>
  );
}

import type { Metadata } from "next";
import { LoginForm } from "./login-form";
import { GoogleSignInButton } from "@/components/google-signin-button";
import { AuthLayout } from "@/components/auth/auth-layout";
import { FormError, OrDivider } from "@/components/auth/fields";
import { callbackError } from "@/lib/auth-errors";
import { safeNext } from "@/lib/collab/next-path";
import { orcidConfigured } from "@/lib/orcid/orcid";
import { COMPLETE_PATH } from "@/lib/orcid/pending";
import { buttonClass, Hint } from "@/components/ds";

export const metadata: Metadata = { title: "Log in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next: rawNext } = await searchParams;
  const next = safeNext(rawNext);
  return (
    <AuthLayout
      title="Log in"
      subtitle={next?.startsWith("/literature") ? "Log in to save your selected papers to a project. Your selection is kept." : "Welcome back to ToProt."}
      switchLink={{ prompt: "New to ToProt?", label: "Create an account", href: next ? `/register?next=${encodeURIComponent(next)}` : "/register" }}
    >
      <div className="flex flex-col gap-4">
        <FormError>{callbackError(error)}</FormError>
        <GoogleSignInButton next={next} />
        {orcidConfigured() && !next?.startsWith(COMPLETE_PATH) && (
          <div className="flex flex-col gap-1">
            <a href={next ? `/auth/orcid/start?next=${encodeURIComponent(next)}` : "/auth/orcid/start"} className={`${buttonClass("secondary")} w-full justify-center`}>
              Sign in with ORCID
            </a>
            <Hint label="Already have an account?"><p>If you made your ToProt account another way and have not linked ORCID yet, log in that way first, then link ORCID in Account settings. Otherwise ORCID makes a second, new account.</p></Hint>
          </div>
        )}
        <OrDivider />
        <LoginForm next={next} />
      </div>
    </AuthLayout>
  );
}

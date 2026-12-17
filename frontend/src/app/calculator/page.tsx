import type { Metadata } from "next";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { CalculatorClient } from "./calculator-client";
import { listMyStudies } from "./actions";
import { PageShell } from "@/components/marketing/ui";
import { SignedInFrame } from "@/components/app/signed-in-frame";

// The search landing page for "sample size calculator" is /tools/sample-size-calculator. This page offers the same calculations
// tied to a study protocol, so it stays out of the index to keep the two pages from competing; links on it are still followed.
export const metadata: Metadata = {
  title: "Study-Linked Sample Size Calculator",
  description:
    "Sample size for nine designs with a dropout and effect size stress test. Signed in, save the result straight into your study protocol.",
  alternates: { canonical: "/calculator" },
  robots: { index: false, follow: true },
};

export default async function CalculatorPage() {
  const profile = await getCurrentProfile();
  const studies = profile ? await listMyStudies() : [];

  return (
    <SignedInFrame>
    <PageShell>
      <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold text-navy">Sample size calculator</h1>
            <p className="mt-1 text-sm text-navy/65">
              The same engine ToProt uses inside a study protocol. No account needed to calculate.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-white p-6">
          <CalculatorClient isSignedIn={!!profile} studies={studies} />
        </div>
      </div>
    </PageShell>
    </SignedInFrame>
  );
}

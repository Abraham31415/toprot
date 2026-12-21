import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { questionsOf } from "@/lib/data-collection/entry";
import { PUBLIC_ERRORS, isPublicToken } from "@/lib/data-collection/public-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { PublicSurvey } from "./public-survey";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Survey", robots: { index: false, follow: false } };

// A self-completed survey by public link (reorganisation plan, PR 22). No account: a consent screen, then the questions.
export default async function PublicSurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isPublicToken(token)) notFound();
  const { data } = await createAdminClient().rpc("dc_public_form", { p_token: token });
  if (!data) notFound();
  const form = data as { title: string; consent: string | null; definition: unknown; closed: string | null };
  const qs = questionsOf(form.definition);
  const language = (form.definition as { language?: string } | null)?.language ?? "";

  return (
    <main className="min-h-screen bg-paper">
      <div className="mx-auto max-w-xl px-4 py-8 sm:py-12">
        <h1 className="text-xl font-semibold text-navy">{form.title}</h1>
        {form.closed || !qs ? (
          <p className="mt-6 rounded-lg border border-line bg-white p-4 text-sm text-navy/75">{form.closed ? PUBLIC_ERRORS[`form_${form.closed}`] : PUBLIC_ERRORS.form_not_found}</p>
        ) : (
          <PublicSurvey token={token} consent={form.consent ?? ""} questions={qs} language={language} />
        )}
        <p className="mt-10 text-center text-xs text-navy/45">Made with ToProt</p>
      </div>
    </main>
  );
}

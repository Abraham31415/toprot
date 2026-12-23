import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/profile";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Container, PageHeader } from "@/components/ds";
import { Hint } from "@/components/ds/hint";
import { isUuid } from "@/lib/collab/roles";
import { collectorError, progressText, type CollectorForm } from "@/lib/data-collection/collectors";
import { questionsOf } from "@/lib/data-collection/entry";
import { createClient } from "@/lib/supabase/server";
import { CollectorEntry } from "./collector-entry";

export const metadata: Metadata = { title: "Enter data", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function CollectorFormPage({ params }: { params: Promise<{ formId: string }> }) {
  const { formId } = await params;
  if (!isUuid(formId)) notFound();
  const supabase = await createClient();
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/collect/${formId}`)}`);
  const [{ data, error }, queueRes] = await Promise.all([
    supabase.rpc("dc_collector_form", { p_form: formId }),
    supabase.rpc("dc_second_entry_queue", { p_form: formId }),
  ]);
  if (error || !data) {
    return (
      <Container width="narrow">
        <PageHeader title="Enter data" eyebrow="Collector" />
        <p className="pb-16 text-sm text-ink-soft">{collectorError(error?.message, "This form is not available.")} <Link href="/collect" className="font-medium text-primary underline">Your forms</Link></p>
      </Container>
    );
  }
  const f = data as CollectorForm;
  const qs = questionsOf(f.definition);
  const language = (f.definition as { language?: string } | null)?.language ?? "";
  const queue = (queueRes.error ? [] : (queueRes.data ?? [])) as { response_id: string; record_number: number }[];
  const entered = f.mine.filter((m) => m.status !== "void").length;
  return (
    <Container width="narrow">
      <PageHeader title={f.title} eyebrow={f.project} lead={`Version ${f.version_number} · ${progressText(entered, f.target)}`} />
      <div className="pb-16">
        <p className="text-xs text-ink-soft"><Link href="/collect" className="underline">Your forms</Link></p>
        <Hint className="mt-1">
          <p>Enter one response at a time. Each one gets the next record number. You can see the records you entered, but not their answers or anyone else&apos;s.</p>
          {f.double_entry && <p>This form uses double entry: records someone else entered are listed below for you to enter again from the paper form, without seeing the first entry.</p>}
        </Hint>
        {f.status !== "open" ? (
          <p className="mt-4 text-sm text-ink-soft">This form is closed, so it takes no new responses.</p>
        ) : !qs ? (
          <p className="mt-4 text-sm text-red-700">This form&apos;s questionnaire could not be read.</p>
        ) : (
          <CollectorEntry formId={formId} questions={qs} language={language} />
        )}
        {queue.length > 0 && (
          <section aria-labelledby="second-h" className="mt-8">
            <h2 id="second-h" className="text-sm font-semibold text-ink">Enter a second time</h2>
            <ul className="mt-2 flex flex-wrap gap-2">
              {queue.slice(0, 40).map((q) => (
                <li key={q.response_id}><Link href={`/collect/second/${q.response_id}`} className="rounded-md border border-line px-2.5 py-1 text-xs font-medium text-ink hover:border-primary hover:text-primary">Record {q.record_number}</Link></li>
              ))}
            </ul>
          </section>
        )}
        {f.mine.length > 0 && (
          <section aria-labelledby="mine-h" className="mt-8">
            <h2 id="mine-h" className="text-sm font-semibold text-ink">Your records</h2>
            <ul className="mt-2 divide-y divide-line rounded-card border border-line bg-surface text-sm">
              {f.mine.slice(0, 50).map((m) => (
                <li key={m.record_number} className="flex justify-between gap-2 px-3 py-2">
                  <span>Record {m.record_number}</span>
                  <span className="text-ink-soft">{m.status === "void" ? "Voided" : m.verified ? "Verified" : new Date(m.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Container>
  );
}

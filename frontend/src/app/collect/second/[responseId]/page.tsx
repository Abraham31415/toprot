import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/profile";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Container, PageHeader } from "@/components/ds";
import { isUuid } from "@/lib/collab/roles";
import { collectorError } from "@/lib/data-collection/collectors";
import { questionsOf } from "@/lib/data-collection/entry";
import { createClient } from "@/lib/supabase/server";
import { SecondEntry } from "./second-entry";

export const metadata: Metadata = { title: "Second entry", robots: { index: false } };
export const dynamic = "force-dynamic";

// Double entry: the record is entered again from the paper form, without seeing the first entry.
export default async function SecondEntryPage({ params }: { params: Promise<{ responseId: string }> }) {
  const { responseId } = await params;
  if (!isUuid(responseId)) notFound();
  const supabase = await createClient();
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/collect/second/${responseId}`)}`);
  const { data, error } = await supabase.rpc("dc_second_entry_form", { p_response: responseId });
  const info = data as { form_id: string; title: string; record_number: number; definition: unknown; waiting: boolean } | null;
  const qs = info ? questionsOf(info.definition) : null;
  return (
    <Container width="narrow">
      <PageHeader title={info ? `${info.title}: record ${info.record_number}` : "Second entry"} eyebrow="Second entry" lead={info ? "Enter this record again from the paper form. You do not see the first entry; the two are compared when you send." : undefined} />
      <div className="pb-16">
        {error || !info ? (
          <p className="text-sm text-ink-soft">{collectorError(error?.message, "This record is not available.")} <Link href="/collect" className="font-medium text-primary underline">Your forms</Link></p>
        ) : !info.waiting ? (
          <p className="text-sm text-ink-soft">{collectorError("not_waiting", "")}</p>
        ) : !qs ? (
          <p className="text-sm text-red-700">This form&apos;s questionnaire could not be read.</p>
        ) : (
          <SecondEntry responseId={responseId} questions={qs} language={(info.definition as { language?: string } | null)?.language ?? ""} />
        )}
      </div>
    </Container>
  );
}

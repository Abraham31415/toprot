import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { Hint } from "@/components/ds/hint";
import { roleOf } from "@/lib/collab/access";
import { can, isUuid } from "@/lib/collab/roles";
import type { CrossCheck, FormCollector } from "@/lib/data-collection/collectors";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { CollectorList, InviteCollector, DoubleEntrySwitch, MismatchList } from "./collectors-panel";

// Collectors, assignments and double entry for one form (Advanced and Team plans).
export default async function CollectorsPage({ params }: { params: Promise<{ id: string; formId: string }> }) {
  const { id: studyId, formId } = await params;
  if (!isUuid(formId)) notFound();
  const profile = await getCurrentProfile();
  if (!profile) redirect(`/login?next=${encodeURIComponent(`/studies/${studyId}/questionnaires/${formId}/collectors`)}`);
  const supabase = await createClient();
  const { data: form } = await supabase.from("dc_forms").select("id, title, status").eq("id", formId).eq("study_id", studyId).maybeSingle();
  if (!form) notFound();
  const canWrite = can(await roleOf(supabase, studyId), "write");
  if (!canWrite) {
    return (
      <div className="min-h-screen bg-paper"><main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <StudyNav studyId={studyId} active="questionnaires" />
        <p className="text-sm text-navy/70">Only the project&apos;s owner and editors manage collectors.</p>
      </main></div>
    );
  }
  const [tools, people, check, queue] = await Promise.all([
    supabase.rpc("dc_team_tools", { p_study: studyId }),
    supabase.rpc("dc_form_collectors", { p_form: formId }),
    supabase.rpc("dc_cross_check", { p_form: formId }),
    supabase.rpc("dc_second_entry_queue", { p_form: formId }),
  ]);
  const teamTools = tools.data === true;
  const collectors = (people.data ?? []) as FormCollector[];
  const cc = (check.error ? null : check.data) as CrossCheck | null;
  const mine = (queue.error ? [] : (queue.data ?? [])) as { response_id: string; record_number: number }[];

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        <StudyNav studyId={studyId} active="questionnaires" />
        <p className="text-xs text-navy/60"><Link href={`/studies/${studyId}/questionnaires`} className="underline">Questionnaires</Link></p>
        <h1 className="mt-1 text-xl font-semibold text-navy">Collectors for {form.title as string}</h1>
        <Hint className="mt-1">
          <p>A collector is someone you invite only to enter data. They see the forms you assign to them and the records they entered, and nothing else of the project. They need a free ToProt account with the email you invite.</p>
          <p>A target is how many responses you expect from them; it does not stop them at that number.</p>
          <p>With double entry on, every record is entered a second time, blind, by someone else. Matching records are verified at once; records that differ wait below for you to pick the right value. Each choice is kept in the response&apos;s history.</p>
        </Hint>

        {!teamTools && (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Collectors and double entry are on the Advanced and Team plans. <Link href="/pricing#compare" className="font-medium underline">Compare plans</Link>
            {collectors.length > 0 ? " Collectors you already invited are paused until the plan includes them again." : ""}
          </p>
        )}

        <section aria-labelledby="col-h" className="mt-6">
          <h2 id="col-h" className="text-sm font-semibold text-navy">Collectors</h2>
          {teamTools && <InviteCollector studyId={studyId} formId={formId} />}
          <CollectorList studyId={studyId} formId={formId} collectors={collectors} canAssign={teamTools} />
        </section>

        <section aria-labelledby="de-h" className="mt-8">
          <h2 id="de-h" className="text-sm font-semibold text-navy">Double entry</h2>
          <DoubleEntrySwitch studyId={studyId} formId={formId} on={!!cc?.double_entry} disabled={!teamTools && !cc?.double_entry} />
          {cc?.double_entry && (
            <>
              <p className="mt-2 text-xs text-navy/70">{cc.verified} of {cc.complete} records verified · {cc.waiting} waiting for a second entry · {cc.mismatches.length} to check</p>
              {mine.length > 0 && (
                <div className="mt-3 rounded-lg border border-line bg-white p-3">
                  <p className="text-xs font-medium text-navy">Records you can enter a second time</p>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {mine.slice(0, 24).map((q) => (
                      <li key={q.response_id}><Link href={`/collect/second/${q.response_id}`} className="rounded-md border border-navy/25 px-2.5 py-1 text-xs font-medium text-navy hover:border-cobalt hover:text-cobalt">Record {q.record_number}</Link></li>
                    ))}
                  </ul>
                </div>
              )}
              <MismatchList studyId={studyId} formId={formId} mismatches={cc.mismatches} />
            </>
          )}
        </section>
      </main>
    </div>
  );
}

import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { AlertTriangle, Info, SearchCheck } from "lucide-react";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { consistencyReport, type Finding, type Severity } from "@/lib/consistency/report";
import { loadConsistencyInput } from "@/lib/consistency/load";
import { loadTraceInput } from "@/lib/consistency/load-trace";
import { buildTrace, unlinkedVariables } from "@/lib/consistency/trace";
import { TraceView } from "./trace-view";
import { Hint } from "@/components/ds/hint";

export const metadata = { title: "Consistency report" };
export const dynamic = "force-dynamic";

const HEADING: Record<Severity, string> = { issue: "Needs fixing", check: "Worth checking", info: "For information" };
const AREA: Record<Finding["area"], string> = { protocol: "Protocol", data: "Data", analysis: "Analysis", manuscript: "Manuscript", references: "References", checklist: "Reporting checklist" };

export default async function ConsistencyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: studyId } = await params;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();
  const [input, traceInput] = await Promise.all([loadConsistencyInput(supabase, studyId), loadTraceInput(supabase, studyId)]);
  const findings = consistencyReport(input);
  const trace = traceInput ? buildTrace(traceInput) : [];
  const unlinked = traceInput ? unlinkedVariables(traceInput) : [];
  const groups = (["issue", "check", "info"] as Severity[]).map((s) => ({ s, items: findings.filter((f) => f.severity === s) })).filter((g) => g.items.length);

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
        <StudyNav studyId={study.id} active="consistency" />
        <h1 className="flex items-center gap-2 text-xl font-semibold text-navy"><SearchCheck className="h-5 w-5 text-cobalt" aria-hidden="true" />Consistency report</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <Hint className="mt-2" label="What the findings mean">
          <p>A finding is a prompt to check something. An empty list does not mean the study is approved or complete.</p>
        </Hint>
        <section className="mt-6" aria-labelledby="h-trace">
          <h2 id="h-trace" className="text-sm font-semibold text-navy">From objectives to analyses</h2>
          <TraceView studyId={study.id} trace={trace} unlinked={unlinked} />
        </section>
        {!groups.length ? (
          <p className="mt-6 rounded-md border border-line bg-white p-4 text-sm text-navy/75" role="status">No findings. The saved protocol, data, analyses, manuscripts and checklist agree on every rule this report checks.</p>
        ) : groups.map((g) => (
          <section key={g.s} className="mt-6" aria-labelledby={`h-${g.s}`}>
            <h2 id={`h-${g.s}`} className="text-sm font-semibold text-navy">{HEADING[g.s]} ({g.items.length})</h2>
            <ul className="mt-2 divide-y divide-line rounded-md border border-line bg-white">
              {g.items.map((f) => (
                <li key={f.id} className="flex gap-3 p-4">
                  {f.severity === "info" ? <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy/50" aria-hidden="true" /> : <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${f.severity === "issue" ? "text-red-700" : "text-amber-700"}`} aria-hidden="true" />}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-navy">{f.title}</p>
                    <p className="mt-0.5 text-sm text-navy/70">{f.detail}</p>
                    <p className="mt-1 text-xs text-navy/55">{AREA[f.area]}{f.href && <> · <Link href={f.href} className="text-cobalt underline">Open</Link></>}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <details className="mt-8 text-sm text-navy/70">
          <summary className="cursor-pointer font-medium text-navy">What this report checks</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>The protocol names an outcome variable, a calculated sample size and an analysis plan; a draft protocol while manuscripts are being written.</li>
            <li>Each protocol variable (except identifiers) has a dataset column, matched by name or by your mapping, of a compatible type.</li>
            <li>The largest dataset has at least the planned number of records.</li>
            <li>Methods named in the analysis plan have a saved Data Studio analysis, at the protocol&apos;s confidence level.</li>
            <li>Manuscripts cite only references that are still saved; saved references that no manuscript cites.</li>
            <li>Reporting checklist items not yet marked as reported or not applicable.</li>
            <li>For each objective: its research question, the variables linked to it, the questionnaire questions that collect them, their dataset columns, and the planned and saved analyses.</li>
          </ul>
        </details>
      </main>
    </div>
  );
}

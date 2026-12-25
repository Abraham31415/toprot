import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { TEMPLATES, getTemplate, isReportTemplate, templateForStudy, type TemplateId } from "@/lib/writing/templates";
import { protocolFillPlan, type FillPlanItem } from "@/lib/writing/protocol-template";
import { loadProtocolSnapshot, loadReportProtocol } from "@/lib/writing/protocol-snapshot";
import { STAGE_LABEL, effectiveStage, resolvePathway } from "@/lib/protocol/pathways";
import { shownStage, stageHref } from "@/lib/protocol/stage-tabs";
import { NewManuscriptForm } from "./new-manuscript-form";
import { CaseConsent, CutFromReport } from "./manuscript-builder";
import { DeleteManuscriptButton } from "./delete-button";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";

export const metadata = { title: "Writing" };

export default async function WritingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ stage?: string | string[] }> }) {
  const { id: studyId } = await params;
  const { stage: stageParam } = await searchParams;
  const requested = typeof stageParam === "string" ? stageParam : null;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("*").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();
  const [{ data: manuscripts }, { data: protocol }] = await Promise.all([
    supabase
      .from("manuscripts").select("id, title, template, word_count, updated_at").eq("study_id", studyId).order("updated_at", { ascending: false }),
    // The latest protocol decides which template a new manuscript starts on, and supplies its title.
    supabase
      .from("protocol_versions").select("study_title, study_design, status").eq("study_id", studyId).in("status", ["draft", "registered"])
      .order("version_number", { ascending: false }).limit(1).maybeSingle(),
  ]);
  // In the Dissertation builder (or later) the suggestion is the pathway's report: dissertation, review report or study report.
  const st = study as { stage?: string | null; pathway?: string | null; stage_settings?: unknown };
  const view = resolvePathway({ studyDesign: protocol?.study_design ?? null, pathway: st.pathway, stageSettings: st.stage_settings });
  const resolved = st.stage ? view : null;
  // Writing sits in both the Dissertation builder and the Manuscript builder; the address names which one (?stage=manuscript).
  const shown = shownStage("writing", requested, view.stages, view.pathway?.id ?? null).stage;
  const stageNow = requested === shown ? shown : resolved ? effectiveStage(st.stage!, resolved.stages) : null;
  const reportTemplate = view.report;
  // In the Manuscript builder the suggestion is the journal article for the design, written up as finished work.
  const suggestedTemplate: TemplateId = reportTemplate && stageNow === "dissertation" ? reportTemplate
    : stageNow === "manuscript" ? templateForStudy(protocol?.study_design, "registered") : templateForStudy(protocol?.study_design, protocol?.status);
  const reports = (manuscripts ?? []).filter((m) => isReportTemplate(m.template as TemplateId)).map((m) => ({ id: m.id as string, title: m.title as string }));
  // The Manuscript builder lists the project's articles; its dissertation or report stays in the Dissertation builder.
  const hideReports = shown === "manuscript" && view.stages.includes("dissertation");
  const listed = (manuscripts ?? []).filter((m) => !hideReports || !isReportTemplate(m.template as TemplateId));
  const reportsElsewhere = hideReports && listed.length < (manuscripts ?? []).length;
  const suggestedTitle = (protocol?.study_title as string | null)?.trim() || study.title;
  const isOwner = can(await roleOf(supabase, study.id), "write"); // may edit: owner or editor
  // Which headings of each template the protocol can fill, so the form can list them. Only the headings and block names go to
  // the browser; createManuscript reads the protocol text again on the server.
  const snapshot = isOwner && protocol ? await loadProtocolSnapshot(supabase, study.id) : null;
  const reportBasis = isOwner && protocol ? await loadReportProtocol(supabase, study.id).then((r) => r && { version: r.snapshot.version, basis: r.basis }).catch(() => null) : null;
  const protocolFill = snapshot
    ? Object.fromEntries(TEMPLATES.map((t) => [t.id, protocolFillPlan(t.id, t.sections.map((x) => x.title), snapshot)])) as Record<TemplateId, FillPlanItem[]>
    : null;

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-4xl px-6 py-10">
        <StudyNav studyId={study.id} active="writing" stage={requested} />
        <h1 className="text-xl font-semibold text-navy">Writing</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>

        {isOwner && <div className="mt-6"><NewManuscriptForm
          key={`${suggestedTemplate}:${protocol?.study_design ?? ""}:${suggestedTitle}`}
          studyId={study.id}
          defaultTemplate={suggestedTemplate}
          defaultTitle={suggestedTitle}
          studyDesign={(protocol?.study_design as string | null) ?? null}
          protocolStatus={(protocol?.status as string | null) ?? null}
          protocolFill={protocolFill}
          protocolVersion={snapshot?.version ?? null}
          reportBasis={reportBasis}
        /></div>}

        {resolved?.consentCheckbox && <div className="mt-6"><CaseConsent studyId={study.id} confirmedAt={(study as { case_consent_confirmed_at?: string | null }).case_consent_confirmed_at ?? null} canWrite={isOwner} /></div>}
        {isOwner && reports.length > 0 && (stageNow === "manuscript" || stageNow === "dissertation" || !stageNow) && (
          <div className="mt-6"><CutFromReport studyId={study.id} reports={reports} defaultTemplate={templateForStudy(protocol?.study_design, "registered")} defaultTitle={suggestedTitle} /></div>
        )}

        <h2 className="mt-8 text-sm font-semibold text-navy">Your manuscripts</h2>
        {reportsElsewhere && (
          <p className="mt-1 text-xs text-navy/60">
            Your report is in the <Link href={stageHref(study.id, "dissertation", view.pathway?.id ?? null)} className="font-medium text-cobalt underline">{STAGE_LABEL.dissertation}</Link>.
          </p>
        )}
        {listed.length === 0 ? (
          <p className="mt-2 rounded-md border border-line bg-white p-4 text-sm text-navy/65">{isOwner ? "Nothing here yet. Choose a template above to start." : "No manuscripts have been shared on this study yet."}</p>
        ) : (
          <ul className="mt-2 divide-y divide-line rounded-md border border-line bg-white">
            {listed.map((m) => (
              <li key={m.id} className="flex items-center hover:bg-soft/40">
                <Link href={`/studies/${study.id}/writing/${m.id}`} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3">
                  <FileText className="h-4 w-4 shrink-0 text-cobalt" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-navy">{m.title}</span>
                    <span className="block text-xs text-navy/60">{getTemplate(m.template as TemplateId).name} · {m.word_count.toLocaleString()} words · edited {new Date(m.updated_at).toLocaleDateString()}</span>
                  </span>
                </Link>
                {isOwner && <DeleteManuscriptButton studyId={study.id} id={m.id} title={m.title} />}
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

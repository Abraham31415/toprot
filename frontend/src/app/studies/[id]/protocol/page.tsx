import { redirect, notFound } from "next/navigation";
import { rememberedChoices } from "@/lib/protocol/sites";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { StudyNav } from "@/components/study-nav";
import { ProtocolForm } from "./protocol-form";
import { LockPanel } from "./lock-panel";
import { HistoryPanel, type SnapshotRow } from "./history-panel";

export default async function ProtocolPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ design?: string | string[]; step?: string | string[] }> }) {
  const { id: studyId } = await params;
  // A design the Study Design Assistant sent back. The identity section offers it; nothing changes until the person accepts it.
  const { design: designParam, step: stepParam } = await searchParams;
  const supabase = await createClient();
  // Everything below is started at once; each lookup waits only for what it really needs (the protocol version, or the profile),
  // so the page costs about three database round trips instead of nine.
  const profileP = getCurrentProfile();
  // Promise.resolve runs the query once; a Supabase query object would run again each time it is awaited.
  const versionP = Promise.resolve(supabase
    .from("protocol_versions")
    .select("*")
    .eq("study_id", studyId)
    .in("status", ["draft", "registered"])
    .order("version_number", { ascending: false })
    .limit(1)
    .single());
  const byVersion = versionP.then(async ({ data: v }) => {
    if (!v) return null;
    const reviewId = (v as { literature_review_id?: string | null }).literature_review_id;
    const protocolDocId = (v as { protocol_document_id?: string | null }).protocol_document_id;
    const [{ data: objectives }, { data: variables }, { data: amendment }, { data: reviewDoc }, { data: protocolDoc }, snapshots] = await Promise.all([
      supabase.from("protocol_objectives").select("*").eq("protocol_version_id", v.id).order("display_order"),
      supabase.from("protocol_variables").select("*").eq("protocol_version_id", v.id).order("display_order"),
      supabase.from("amendments").select("status, reason").eq("new_version_id", v.id).maybeSingle(),
      // Chapter two, the literature review, when this version has one that still exists (reorganisation plan, PR 12).
      reviewId ? supabase.from("manuscripts").select("id, title, word_count").eq("id", reviewId).maybeSingle() : Promise.resolve({ data: null }),
      // The full protocol document in Writing (PR 14).
      protocolDocId ? supabase.from("manuscripts").select("id, title, word_count").eq("id", protocolDocId).maybeSingle() : Promise.resolve({ data: null }),
      loadSnapshots(supabase, v.id),
    ]);
    return { objectives, variables, amendment, reviewDoc, protocolDoc, snapshots };
  });
  // Sites and ethics committees from the person's own other projects, suggested again (reorganisation plan, PR 9).
  const rememberedP = profileP.then(async (pr) => {
    if (!pr) return rememberedChoices([]);
    const { data: ownStudies } = await supabase.from("studies").select("id").eq("owner_id", pr.id).neq("id", studyId).order("updated_at", { ascending: false }).limit(100);
    const ownIds = (ownStudies ?? []).map((s) => s.id as string);
    const earlier = (fields: string) => supabase.from("protocol_versions").select(fields).in("study_id", ownIds).order("created_at", { ascending: false }).limit(300);
    const withSites = ownIds.length ? await earlier("site, sites, ethical_approval_body") : { data: [], error: null };
    // Before the study sites migration the sites column is missing; read the single site field instead.
    const { data: earlierRows } = withSites.error ? await earlier("site, ethical_approval_body") : withSites;
    return rememberedChoices((earlierRows ?? []) as { site?: string | null; sites?: unknown; ethical_approval_body?: string | null }[]);
  });

  const [profile, { data: study }, { data: version }, loaded, role, { data: refRows }, { data: studySupervisor }, { data: pendingInvitation }, remembered] = await Promise.all([
    profileP,
    supabase.from("studies").select("id, title, owner_id, current_enrollment").eq("id", studyId).single(),
    versionP,
    byVersion,
    roleOf(supabase, studyId),
    supabase.from("study_references").select("id, authors, title, year").eq("study_id", studyId).order("display_order"),
    supabase
      .from("project_memberships")
      .select("user_id, profiles!user_id(id, full_name)")
      .eq("study_id", studyId)
      .eq("role", "reviewer")
      .order("created_at")
      .limit(1)
      .maybeSingle(),
    pendingReviewerInvitation(supabase, studyId),
    rememberedP,
  ]);
  if (!profile) redirect("/login");
  if (!study) notFound();
  if (!version || !loaded) notFound();

  const { objectives, variables, amendment, reviewDoc, protocolDoc, snapshots } = loaded;
  const references = (refRows ?? []).map((r) => ({ id: r.id as string, label: referenceLabel(r) }));
  const literatureReview = reviewDoc ? { id: reviewDoc.id as string, title: reviewDoc.title as string, words: (reviewDoc.word_count as number) ?? 0 } : null;
  const protocolDocument = protocolDoc ? { id: protocolDoc.id as string, title: protocolDoc.title as string, words: (protocolDoc.word_count as number) ?? 0 } : null;
  const isOwner = role === "owner";
  const supervisorProfile = studySupervisor?.profiles as unknown as { id: string; full_name: string } | null;
  const isAttachedSupervisor = role === "reviewer";
  const readOnly = version.status !== "draft" || !can(role, "write");

  return (
    <div className="min-h-screen bg-paper">
      <div className="mx-auto max-w-6xl px-6 pt-10">
        <StudyNav studyId={study.id} active="protocol" />
        <LockPanel
          studyId={study.id}
          version={version}
          isOwner={isOwner}
          isAttachedSupervisor={isAttachedSupervisor}
          supervisor={supervisorProfile}
          pendingInvitation={pendingInvitation ?? null}
          amendmentReview={amendment ?? null}
        />
        {version.status === "draft" && <HistoryPanel studyId={study.id} versionId={version.id} snapshots={snapshots} canEdit={can(role, "write")} />}
      </div>
      <ProtocolForm
        studyId={study.id}
        studyTitle={study.title}
        version={version}
        objectives={objectives ?? []}
        variables={variables ?? []}
        currentEnrollment={study.current_enrollment}
        readOnly={readOnly}
        references={references}
        literatureReview={literatureReview}
        protocolDocument={protocolDocument}
        rememberedSites={remembered.sites}
        rememberedEthics={remembered.ethics}
        suggestedDesign={typeof designParam === "string" ? designParam : undefined}
        initialStep={typeof stepParam === "string" ? stepParam : undefined}
      />
    </div>
  );
}

/** The version's saved snapshots with their authors' names: two round trips, run alongside the rest of the page. */
async function loadSnapshots(supabase: Awaited<ReturnType<typeof createClient>>, versionId: string): Promise<SnapshotRow[]> {
  const { data: snaps } = await supabase.from("protocol_snapshots").select("id, kind, label, created_at, created_by").eq("version_id", versionId).order("created_at", { ascending: false }).limit(40);
  const authorIds = [...new Set((snaps ?? []).map((s) => s.created_by).filter(Boolean))] as string[];
  const { data: authors } = authorIds.length ? await supabase.from("profiles").select("id, full_name").in("id", authorIds) : { data: [] };
  const nameOf = new Map((authors ?? []).map((a) => [a.id, a.full_name]));
  return (snaps ?? []).map((s) => ({ id: s.id, kind: s.kind, label: s.label, created_at: s.created_at, author: s.created_by ? nameOf.get(s.created_by) ?? null : null }));
}

/** "Mwangi et al. (2021) Prevalence of ..." for the cite picker. */
function referenceLabel(r: { authors?: string[] | null; title?: string | null; year?: number | null }): string {
  const first = r.authors?.[0]?.split(",")[0]?.trim();
  const who = first ? `${first}${(r.authors?.length ?? 0) > 1 ? " et al." : ""}` : "";
  const when = r.year ? ` (${r.year})` : "";
  return `${who}${when}${who || when ? " " : ""}${r.title ?? "Untitled"}`.slice(0, 240);
}

/**
 * The newest pending reviewer invitation. Since the invite-by-ORCID migration the owner reads email_shown (empty for an invitation
 * sent by ORCID iD, whose address stays private) and the iD; before it, the email column.
 */
async function pendingReviewerInvitation(supabase: Awaited<ReturnType<typeof createClient>>, studyId: string): Promise<{ data: { id: string; invited_email: string } | null }> {
  const q = (cols: string) => supabase.from("project_invitations").select(cols).eq("study_id", studyId).eq("role", "reviewer").eq("status", "pending")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const now = await q("id, email_shown, invited_orcid");
  if (!now.error) {
    const r = now.data as { id: string; email_shown: string | null; invited_orcid: string | null } | null;
    return { data: r ? { id: r.id, invited_email: r.email_shown ?? `the account with ORCID iD ${r.invited_orcid}` } : null };
  }
  const old = await q("id, invited_email:email");
  return { data: (old.data as { id: string; invited_email: string } | null) ?? null };
}

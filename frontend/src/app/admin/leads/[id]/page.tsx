import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Notice, PageTitle, Section } from "@/components/admin/ui";
import { OpenAlexPanel } from "@/components/admin/lead-check-forms";
import { DecideDraftForm, EditDraftForm, WriteDraftForm } from "@/components/admin/lead-draft-forms";
import { AddFactForm, DeleteFactButton, LeadEditForm, StatusForm, SuppressForm, type LeadEdit } from "@/components/admin/lead-forms";
import { ContactBadge, PriorityBadge } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { BASES, FACT_CATEGORIES, FACT_KINDS, POSITIONS, SOURCE_KINDS, VERIFICATION, type FactCategory, type FactKind, type Priority, type SourceKind, type Verification } from "@/lib/leads/types";

export const metadata = { title: "Lead" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PARTS = [["activity", "Research activity", 25], ["role", "Role relevance", 20], ["need", "Need for ToProt", 25], ["institution", "Institution", 15], ["contact", "Contact and source", 15]] as const;

type DraftRow = { id: string; subject: string; body: string; follow_up_subject: string; follow_up_body: string; status: "draft" | "approved"; edited: boolean;
  facts_used: { id: string; text: string; source_url: string }[]; warnings: string[]; model: string | null; created_at: string; decided_at: string | null; decided_by_email: string | null };
const DRAFT_BLOCKS: Record<string, string> = {
  not_contactable: "Claude writes drafts only for leads that can be contacted now.",
  score_too_low: "The score is below the minimum for a draft.",
  too_few_facts: "Add a verified fact (or link OpenAlex) first, so the draft can be personal without guessing.",
};

type Detail = {
  lead: LeadEdit & { email: string; score: number; score_breakdown: Record<string, number>; priority: Priority; status: "active" | "excluded"; exclude_reason: string | null;
    block_reason: string | null; basis_allowed: boolean; verification_status: Verification; verified_at: string | null; source_ref: string | null;
    verification_detail: string | null; domain_ok: boolean | null; domain_checked_at: string | null; openalex_id: string | null; openalex_works: number | null; openalex_checked_at: string | null;
    created_at: string; created_by_email: string | null };
  source: { name: string; kind: SourceKind; terms_note: string } | null;
  facts: { id: string; kind: FactKind; category: FactCategory; text: string; source_url: string | null; created_at: string }[];
  suppression: { reason: string; created_at: string } | null;
};

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [r, dr, dc] = await Promise.all([
    loadReport<Detail | null>(s, "admin_lead", { p_id: id }),
    loadReport<DraftRow | null>(s, "admin_lead_draft", { p_lead: id }),
    loadReport<{ block: string | null } | null>(s, "admin_lead_draft_context", { p_lead: id }),
  ]);
  if (r.error) return <><PageTitle title="Lead" /><Notice tone="danger">{r.error}</Notice></>;
  if (!r.data) notFound();
  const { lead, source, facts, suppression } = r.data;
  const tz = adminTimeZone();
  const write = s.role !== "viewer";

  return (
    <>
      <p className="mb-2 text-sm"><Link href="/admin/leads" className="text-primary hover:underline">Leads</Link></p>
      <PageTitle title={lead.full_name || lead.email} lead={<span className="break-all">{lead.email}</span>}
        actions={<span className="flex flex-wrap gap-2"><PriorityBadge priority={lead.priority} score={lead.score} /><ContactBadge reason={lead.block_reason} /></span>} />

      <Section title="Profile">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="type-caption">Position</dt><dd>{POSITIONS[lead.position]}</dd></div>
          <div><dt className="type-caption">Institution</dt><dd>{lead.institution ?? "-"}{lead.country ? `, ${lead.country}` : ""}</dd></div>
          <div><dt className="type-caption">Discipline</dt><dd>{lead.discipline ?? "-"}</dd></div>
          <div><dt className="type-caption">Email verification</dt><dd>{VERIFICATION[lead.verification_status]}{lead.verified_at ? `, ${dateTime(lead.verified_at, tz)}` : ""}{lead.verification_detail && <span className="block text-xs text-ink-muted">{lead.verification_detail}</span>}{lead.domain_checked_at && lead.domain_ok && <span className="block text-xs text-ink-muted">Domain accepts email (checked {dateTime(lead.domain_checked_at, tz)})</span>}</dd></div>
          <div><dt className="type-caption">Legal basis</dt><dd>{BASES[lead.lawful_basis]}{!lead.basis_allowed && <span className="text-warning-ink"> (not allowed in {lead.country ?? "an unknown country"})</span>}{lead.consent_at ? `, consent ${dateTime(lead.consent_at, tz)}` : ""}</dd></div>
          <div><dt className="type-caption">Basis evidence</dt><dd>{lead.basis_evidence ?? "-"}</dd></div>
          <div><dt className="type-caption">Source</dt><dd>{source ? `${source.name} (${SOURCE_KINDS[source.kind]})` : "-"}{source?.terms_note && <span className="block text-xs text-ink-muted">{source.terms_note}</span>}</dd></div>
          <div><dt className="type-caption">Source record</dt><dd className="break-all">{lead.source_ref ? (/^https?:\/\//.test(lead.source_ref) ? <a href={lead.source_ref} rel="noopener noreferrer nofollow" target="_blank" className="text-primary hover:underline">{lead.source_ref}</a> : lead.source_ref) : "-"}</dd></div>
          <div><dt className="type-caption">Profile</dt><dd className="break-all">{lead.profile_url ? <a href={lead.profile_url} rel="noopener noreferrer nofollow" target="_blank" className="text-primary hover:underline">{lead.profile_url}</a> : "-"}</dd></div>
          <div><dt className="type-caption">Discovered</dt><dd>{dateTime(lead.created_at, tz)}{lead.created_by_email ? `, by ${lead.created_by_email}` : ""}</dd></div>
        </dl>
        {lead.research_interests && <p className="mt-3 text-sm"><span className="type-caption block">Research interests (reported by the source)</span>{lead.research_interests}</p>}
        {lead.status === "excluded" && <Notice tone="warning">Excluded: {lead.exclude_reason}</Notice>}
        {suppression && <Notice tone="danger">This address is on the suppression list and will never get outreach.</Notice>}
      </Section>

      <Section title={`Score ${lead.score} of 100`}>
        <ul className="grid gap-2 text-sm sm:grid-cols-5">
          {PARTS.map(([k, label, max]) => <li key={k} className="rounded-control border border-line bg-surface px-3 py-2"><span className="type-caption block">{label}</span>{lead.score_breakdown?.[k] ?? 0} of {max}</li>)}
        </ul>
      </Section>

      <Section title="Facts">
        <Hint className="mb-3"><p>Verified facts have a link you checked. Reported facts came with the source and count half. Inferred facts come from software, count nothing and are never stated as fact in an email.</p></Hint>
        {facts.length === 0 ? <p className="text-sm text-ink-muted">No facts recorded.</p> : (
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {facts.map((f) => (
              <li key={f.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="mr-2"><Badge tone={f.kind === "verified" ? "success" : f.kind === "reported" ? "neutral" : "warning"}>{FACT_KINDS[f.kind]}</Badge></span>
                  <span className="text-xs text-ink-muted">{FACT_CATEGORIES[f.category]}</span>
                  <span className="block">{f.text}</span>
                  {f.source_url && <a href={f.source_url} rel="noopener noreferrer nofollow" target="_blank" className="block break-all text-xs text-primary hover:underline">{f.source_url}</a>}
                </span>
                {write && <DeleteFactButton factId={f.id} />}
              </li>
            ))}
          </ul>
        )}
        {write && <details className="mt-3 rounded-card border border-line bg-surface p-3"><summary className="cursor-pointer text-sm font-medium">Add a fact</summary><div className="mt-3"><AddFactForm leadId={lead.id} /></div></details>}
      </Section>

      <Section title="OpenAlex">
        {lead.openalex_id
          ? <p className="text-sm">Linked to <a href={`https://openalex.org/${lead.openalex_id}`} target="_blank" rel="noopener noreferrer nofollow" className="text-primary hover:underline">OpenAlex record {lead.openalex_id}</a>{lead.openalex_works !== null ? `, ${lead.openalex_works.toLocaleString("en-GB")} works` : ""}.</p>
          : <>
              {lead.openalex_checked_at && <p className="mb-2 text-sm text-ink-muted">Looked up {dateTime(lead.openalex_checked_at, tz)}; nothing was linked.</p>}
              {write ? <OpenAlexPanel leadId={lead.id} /> : <p className="text-sm text-ink-muted">Not linked.</p>}
            </>}
      </Section>

      <Section title="Outreach draft" id="draft">
        {dr.data ? (
          <div className="space-y-3">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              {dr.data.status === "approved" ? <Badge tone="success">Approved</Badge> : <Badge tone="warning">Waiting for review</Badge>}
              {dr.data.edited && <Badge>Edited</Badge>}
              <span className="text-ink-muted">Written {dateTime(dr.data.created_at, tz)}{dr.data.model ? ` by ${dr.data.model}` : ""}{dr.data.decided_at && dr.data.status === "approved" ? `, approved ${dateTime(dr.data.decided_at, tz)}${dr.data.decided_by_email ? ` by ${dr.data.decided_by_email}` : ""}` : ""}</span>
            </p>
            {dr.data.warnings.length > 0 && <Notice tone="warning">{dr.data.warnings.join(" ")}</Notice>}
            <div className="rounded-card border border-line bg-surface p-3 text-sm">
              <p className="font-medium">{dr.data.subject}</p>
              <p className="mt-2 whitespace-pre-line">{dr.data.body}</p>
              <p className="mt-4 type-caption">Follow-up about a week later</p>
              <p className="font-medium">{dr.data.follow_up_subject}</p>
              <p className="mt-2 whitespace-pre-line">{dr.data.follow_up_body}</p>
            </div>
            <div className="text-sm">
              <p className="type-caption">Facts the draft relies on</p>
              <ul className="mt-1 list-disc pl-5">{dr.data.facts_used.map((f) => <li key={f.id}>{f.text} <a href={f.source_url} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-xs text-primary hover:underline">{f.source_url}</a></li>)}</ul>
            </div>
            <Hint><p>{"{link}"} becomes the person&rsquo;s own ToProt link when the email is sent; the sender&rsquo;s name, ToProt&rsquo;s details and an unsubscribe link are added then too.</p></Hint>
            {write && (
              <>
                <details className="rounded-card border border-line bg-surface p-3"><summary className="cursor-pointer text-sm font-medium">Edit the draft</summary><div className="mt-3"><EditDraftForm leadId={lead.id} draft={dr.data} /></div></details>
                <DecideDraftForm leadId={lead.id} draftId={dr.data.id} approved={dr.data.status === "approved"} />
              </>
            )}
          </div>
        ) : dc.data?.block && DRAFT_BLOCKS[dc.data.block] ? <p className="text-sm text-ink-muted">{DRAFT_BLOCKS[dc.data.block]}</p>
          : write ? <WriteDraftForm leadId={lead.id} /> : <p className="text-sm text-ink-muted">No draft yet.</p>}
      </Section>

      {write && (
        <>
          <Section title="Edit"><details className="rounded-card border border-line bg-surface p-3"><summary className="cursor-pointer text-sm font-medium">Edit profile</summary><div className="mt-3"><LeadEditForm lead={lead} /></div></details></Section>
          <Section title="Exclude or suppress">
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-card border border-line bg-surface p-3"><p className="mb-2 text-sm font-medium">{lead.status === "excluded" ? "Include again" : "Exclude from outreach"}</p><StatusForm leadId={lead.id} excluded={lead.status === "excluded"} /></div>
              {!suppression && <div className="rounded-card border border-line bg-surface p-3"><p className="mb-2 text-sm font-medium">Suppress this address for good</p><SuppressForm email={lead.email} leadId={lead.id} /></div>}
            </div>
          </Section>
        </>
      )}
    </>
  );
}

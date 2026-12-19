import { Kpi, KpiGrid, Notice, PageTitle, Section } from "@/components/admin/ui";
import { DomainCheckForm, MailboxCheckForm, OrcidMatchForm } from "@/components/admin/lead-check-forms";
import { LeadTabs } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { num } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { zeroBounceCredits } from "@/lib/leads/checks";
import { VERIFICATION, type Verification } from "@/lib/leads/types";

export const metadata = { title: "Lead checks" };
export const dynamic = "force-dynamic";

type Summary = {
  domain_waiting: number; domain_failed: number; mailbox_waiting: number; zerobounce_this_month: number; zerobounce_monthly_max: number; batch: number; min_score: number;
  by_status: Record<string, number>; orcid_waiting: number; openalex_matched: number;
};

export default async function LeadChecksPage() {
  const s = await requireAdmin();
  const [r, credits] = await Promise.all([loadReport<Summary>(s, "admin_leads_check_summary"), zeroBounceCredits()]);
  const write = s.role !== "viewer";
  const zbSet = !!process.env.ZEROBOUNCE_API_KEY?.trim();
  return (
    <>
      <PageTitle title="Checks" lead="Confirm that addresses can receive email, and that leads are active researchers." />
      <LeadTabs current="/admin/leads/checks" />
      {r.error && <Notice tone={r.setup ? "setup" : "danger"}>{r.setup ? "The check functions are not installed. Apply the migration 20270103090000_lead_verification.sql, then reload." : r.error}</Notice>}
      {r.data && (
        <>
          <div className="mt-4">
            <KpiGrid cols={4}>
              <Kpi label="Valid addresses" value={num(r.data.by_status.valid ?? 0)} note={(Object.keys(VERIFICATION) as Verification[]).filter((k) => k !== "valid" && r.data!.by_status[k]).map((k) => `${num(r.data!.by_status[k])} ${VERIFICATION[k].toLowerCase()}`).join(", ") || undefined} />
              <Kpi label="ZeroBounce this month" value={`${num(r.data.zerobounce_this_month)} of ${num(r.data.zerobounce_monthly_max)}`} note={credits !== null ? `${num(credits)} credits left` : undefined} />
              <Kpi label="Linked to OpenAlex" value={num(r.data.openalex_matched)} />
              <Kpi label="Domains that cannot receive mail" value={num(r.data.domain_failed)} />
            </KpiGrid>
          </div>

          <Section title="1. Domain check (free)" lead={`${num(r.data.domain_waiting)} leads waiting.`}>
            <Hint className="mb-3"><p>Looks up each address&rsquo;s mail servers. Addresses whose domain cannot receive email are marked invalid. Up to 200 per run.</p></Hint>
            {write && <DomainCheckForm waiting={r.data.domain_waiting} />}
          </Section>

          <Section title="2. Mailbox check (ZeroBounce)" lead={`${num(r.data.mailbox_waiting)} leads waiting.`}>
            <Hint className="mb-3">
              <p>Only leads that passed the domain check, score {r.data.min_score} or more and could lawfully be contacted are sent, so no credit is spent on a lead you could not email anyway. An address is not checked again for six months.</p>
              <p>Valid addresses can be contacted. Catch-all domains show as risky; spam traps, known complainers and &ldquo;do not mail&rdquo; addresses as invalid.</p>
            </Hint>
            {!zbSet && <Notice tone="setup">Not set up: add ZEROBOUNCE_API_KEY in Vercel and redeploy.</Notice>}
            {write && zbSet && <MailboxCheckForm waiting={r.data.mailbox_waiting} perRun={r.data.batch} left={Math.max(0, r.data.zerobounce_monthly_max - r.data.zerobounce_this_month)} credits={credits} />}
          </Section>

          <Section title="3. Research activity (OpenAlex)" lead={`${num(r.data.orcid_waiting)} leads with an ORCID link waiting.`}>
            <Hint className="mb-3">
              <p>OpenAlex is a free, open index of research. A lead whose ORCID matches an OpenAlex record is linked automatically and gets its three most recent works as verified facts.</p>
              <p>For a lead without an ORCID, open the lead and use Find in OpenAlex: you choose whether a record is the same person, because names are shared.</p>
            </Hint>
            {write && <OrcidMatchForm waiting={r.data.orcid_waiting} />}
          </Section>
        </>
      )}
    </>
  );
}

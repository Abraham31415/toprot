import Link from "next/link";
import { Notice, PageTitle, Section } from "@/components/admin/ui";
import { ImportForm, type SourceOption } from "@/components/admin/lead-forms";
import { LeadTabs } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { loadReport } from "@/lib/admin/load";

export const metadata = { title: "Import leads" };

export default async function ImportLeadsPage() {
  const s = await requireAdmin();
  const r = await loadReport<SourceOption[]>(s, "admin_lead_sources");
  return (
    <>
      <PageTitle title="Import leads" lead="Add professional contacts you obtained lawfully, from a CSV file." />
      <LeadTabs current="/admin/leads/import" />
      <Hint className="mt-3" label="What the file needs">
        <p>The first row names the columns. Only <strong>email</strong> is required. Also read: full_name, institution, country (name or two-letter code), position, discipline, research_interests, profile_url, source_url, lawful_basis, basis_evidence, consent_date (YYYY-MM-DD), publications and projects (separated by semicolons), evidence_url.</p>
        <p>Publications and projects count as verified only when the row gives an evidence_url; otherwise they count as reported by the source, at half weight.</p>
        <p>Office and role addresses (info@, registrar@ and the like), repeated rows, suppressed addresses and people who already have a ToProt account are skipped and counted. Nothing is collected from websites.</p>
      </Hint>
      {r.error && <Notice tone={r.setup ? "setup" : "danger"}>{r.setup ? "The lead tables are not installed. Apply the migration 20270102090000_lead_engine.sql, then reload." : r.error}</Notice>}
      {r.data && r.data.length === 0 && <Notice tone="setup">Add a source first, so every contact records where it came from. <Link href="/admin/leads/settings" className="font-medium text-primary hover:underline">Add a source</Link></Notice>}
      {r.data && r.data.length > 0 && (s.role === "viewer"
        ? <Notice>Your administrator role is read-only, so you cannot import.</Notice>
        : <Section title="Upload"><ImportForm sources={r.data} /></Section>)}
    </>
  );
}

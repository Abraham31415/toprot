import Link from "next/link";
import { Notice, PageTitle, Section } from "@/components/admin/ui";
import { FindLeadsForm } from "@/components/admin/lead-find-form";
import { LeadTabs } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { loadReport } from "@/lib/admin/load";
import { countryNames } from "@/lib/leads/find";

export const metadata = { title: "Find leads" };
export const dynamic = "force-dynamic";

type Rule = { country: string; allowed_bases: string[] };

export default async function FindLeadsPage() {
  const s = await requireAdmin();
  const [rules, limits] = await Promise.all([
    loadReport<Rule[]>(s, "admin_lead_country_rules"),
    s.db.from("billing_settings").select("value_num").eq("key", "lead_find_max_papers").maybeSingle(),
  ]);
  const countries = (rules.data ?? []).filter((r) => r.allowed_bases.includes("legitimate_interest"))
    .map((r) => ({ code: r.country, name: countryNames(r.country)[0] ?? r.country })).sort((a, b) => a.name.localeCompare(b.name));
  const maxPapers = Number(limits.data?.value_num ?? 0);

  return (
    <>
      <PageTitle title="Find leads" lead="Researchers who published recently, from Europe PMC." />
      <LeadTabs current="/admin/leads/find" />
      <Hint className="mt-3">
        <p>The search reads papers on your topic from authors in the chosen country. An author is kept only when the paper&rsquo;s own record gives their email address, so most papers give one author or none.</p>
        <p>Each lead gets the papers as verified facts, legitimate interest as its legal basis, and a dated note of where the address was published. Their addresses still need the mailbox check, and drafts and campaigns still need your approval.</p>
        <p>Only countries whose rule allows legitimate interest can be searched. Set those under Sources and rules.</p>
      </Hint>
      {(rules.error || !maxPapers) && <Notice tone="setup">The Find leads step is not installed. Apply the migration 20270107090000_lead_find.sql, then reload.</Notice>}
      {rules.data && countries.length === 0 && (
        <Notice tone="setup">No country allows outreach without consent yet. <Link href="/admin/leads/settings" className="font-medium text-primary hover:underline">Add a country rule</Link></Notice>
      )}
      {countries.length > 0 && maxPapers > 0 && (s.role === "viewer"
        ? <Notice>Your administrator role is read-only, so you cannot search.</Notice>
        : <Section title="Search"><FindLeadsForm countries={countries} maxPapers={maxPapers} /></Section>)}
    </>
  );
}

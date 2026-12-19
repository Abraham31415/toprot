import Link from "next/link";
import { Badge, Notice, PageTitle, Pager, Section } from "@/components/admin/ui";
import { WriteDraftsForm } from "@/components/admin/lead-draft-forms";
import { LeadTabs } from "@/components/admin/lead-ui";
import { Hint } from "@/components/ds/hint";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime, num } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";

export const metadata = { title: "Lead drafts" };
const PAGE = 25;
const TABS = [["draft", "To review"], ["approved", "Approved"], ["rejected", "Rejected"]] as const;
type Row = { id: string; lead_id: string; subject: string; preview: string; status: string; edited: boolean; warnings: number; created_at: string; full_name: string | null; email: string; institution: string | null; block_reason: string | null };
type Data = { counts: Record<string, number>; ready: number; total: number; rows: Row[] };

export default async function DraftsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const status = TABS.some(([k]) => k === sp.status) ? sp.status! : "draft";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const tz = adminTimeZone();
  const r = await loadReport<Data>(s, "admin_lead_drafts", { p_status: status, p_limit: PAGE, p_offset: (page - 1) * PAGE });
  return (
    <>
      <PageTitle title="Drafts" lead="Personal emails Claude wrote from verified facts, for you to check and approve. Nothing is sent from here." />
      <LeadTabs current="/admin/leads/drafts" />
      <Hint className="mt-3">
        <p>Claude writes only for leads that can be contacted, score 60 or more and have at least one verified fact, and sees only their name, role, institution, discipline and verified facts. A draft that cites anything else is not saved.</p>
        <p>Each lead keeps one draft until you reject it, so it is never paid for twice. Drafts are charged to your AI credits. Approve only after checking every statement against the linked facts.</p>
      </Hint>
      {r.error && <Notice tone={r.setup ? "setup" : "danger"}>{r.setup ? "The draft functions are not installed. Apply the migration 20270104090000_lead_drafts.sql, then reload." : r.error}</Notice>}
      {r.data && (
        <>
          {s.role !== "viewer" && <Section title="Write drafts" lead={`${num(r.data.ready)} leads are ready for a draft.`}><WriteDraftsForm ready={r.data.ready} /></Section>}
          <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Show">
            {TABS.map(([k, v]) => <Link key={k} href={`/admin/leads/drafts?status=${k}`} aria-current={status === k ? "true" : undefined} className={`rounded-full border px-3 py-1 text-xs font-medium ${status === k ? "border-primary bg-primary text-white" : "border-line-strong bg-surface text-ink hover:border-primary"}`}>{v} ({num(r.data!.counts[k] ?? 0)})</Link>)}
          </div>
          <ul className="mt-3 space-y-2">
            {r.data.rows.length === 0 && <li className="text-sm text-ink-muted">Nothing here.</li>}
            {r.data.rows.map((d) => (
              <li key={d.id} className="rounded-card border border-line bg-surface p-3 text-sm">
                <Link href={`/admin/leads/${d.lead_id}#draft`} className="font-medium text-primary hover:underline">{d.full_name || d.email}</Link>
                <span className="text-ink-muted">{d.institution ? ` · ${d.institution}` : ""}</span>
                <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">{d.edited && <Badge>Edited</Badge>}{d.warnings > 0 && <Badge tone="warning">{d.warnings} to check</Badge>}{d.block_reason && <Badge tone="danger">No longer contactable</Badge>}</span>
                <p className="mt-1 font-medium">{d.subject}</p>
                <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-ink-soft">{d.preview}</p>
                <p className="type-caption mt-1">{dateTime(d.created_at, tz)}</p>
              </li>
            ))}
          </ul>
          <Pager total={r.data.total} page={page} pageSize={PAGE} hrefFor={(p) => `/admin/leads/drafts?status=${status}&page=${p}`} />
        </>
      )}
    </>
  );
}

import Link from "next/link";
import { Plus } from "lucide-react";
import { kindLabel, quotaLine, statusBadge, type BroadcastStatus, type Counts, type Quota } from "@/components/admin/broadcast-ui";
import { Notice, PageTitle, Pager, Table } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";

export const metadata = { title: "Group email" };
const PAGE = 25;

type Row = { id: string; subject: string; kind: string; status: BroadcastStatus; audience_label: string; created_at: string; started_at: string | null; finished_at: string | null; created_by_email: string | null; counts: Counts };

export default async function GroupEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const tz = adminTimeZone();
  const r = await loadReport<{ total: number; rows: Row[]; quota: Quota }>(s, "admin_broadcasts", { p_limit: PAGE, p_offset: (page - 1) * PAGE });

  return (
    <>
      <PageTitle title="Group email" lead="Write once to everyone, everyone on a plan, or people you choose. Each person gets their own email. Starting and stopping a send is recorded in the audit log."
        actions={s.role !== "viewer" && <Link href="/admin/email/new" className="inline-flex h-9 items-center gap-1.5 rounded-control bg-primary px-3 text-sm font-semibold text-white hover:bg-primary-hover"><Plus className="h-4 w-4" aria-hidden="true" />New group email</Link>} />
      {r.error && <Notice tone="danger">{r.error}</Notice>}
      {r.data && (
        <>
          <p className="type-caption mt-3">{quotaLine(r.data.quota)}</p>
          <div className="mt-4">
            <Table caption="Group emails, newest first" numeric={[4]}
              head={["Subject", "Status", "Who", "Kind", "Sent", "Created"]}
              empty="No group email yet."
              rows={r.data.rows.map((b) => [
                <Link key="s" href={`/admin/email/${b.id}`} className="font-medium text-primary hover:underline">{b.subject}</Link>,
                statusBadge(b.status),
                b.audience_label,
                kindLabel(b.kind),
                b.status === "draft" ? "-" : `${b.counts.sent.toLocaleString("en-GB")} of ${(b.counts.total - b.counts.skipped + b.counts.cancelled).toLocaleString("en-GB")}`,
                <span key="c">{dateTime(b.created_at, tz)}<span className="block text-xs text-ink-muted">{b.created_by_email ?? ""}</span></span>,
              ])} />
            <Pager total={r.data.total} page={page} pageSize={PAGE} hrefFor={(p) => `/admin/email?page=${p}`} />
          </div>
        </>
      )}
    </>
  );
}

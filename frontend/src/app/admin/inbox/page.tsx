import Link from "next/link";
import { Paperclip, PenLine } from "lucide-react";
import { deliveryBadge, type ThreadList } from "@/components/admin/inbox-ui";
import { Badge, Notice, PageTitle, Pager, Table, inputCls } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime, num } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { supportSender } from "@/lib/support/outbound";

export const metadata = { title: "Inbox" };
const PAGE = 30;
const TABS = [["open", "Open"], ["closed", "Closed"], ["spam", "Spam"], ["all", "All"]] as const;

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const status = TABS.some(([k]) => k === sp.status) ? sp.status! : "open";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const q = (sp.q ?? "").slice(0, 100);
  const tz = adminTimeZone();
  const r = await loadReport<ThreadList>(s, "admin_support_threads", { p_status: status, p_search: q || null, p_limit: PAGE, p_offset: (page - 1) * PAGE });
  const href = (over: Record<string, string>) => { const p = new URLSearchParams({ ...(q ? { q } : {}), ...(status !== "open" ? { status } : {}), ...over }); return `/admin/inbox?${p.toString()}`; };
  const sender = supportSender();
  const readOnly = s.role === "viewer";

  return (
    <>
      <PageTitle title="Inbox" lead="Email sent to the support address, and the emails you send to users from here. Messages are shown as plain text; attachments that arrive are listed but kept only in the forwarding mailbox."
        actions={<span className="flex flex-wrap gap-2">
          <Link href="/admin/inbox/files" className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary"><Paperclip className="h-4 w-4" aria-hidden="true" />Files for emails</Link>
          {!readOnly && <Link href="/admin/inbox/new" className="inline-flex h-9 items-center gap-1.5 rounded-control bg-primary px-3 text-sm font-semibold text-white hover:bg-primary-hover"><PenLine className="h-4 w-4" aria-hidden="true" />New email</Link>}
        </span>} />
      {!sender && <Notice tone="setup" title="Sending is not set up">Set <code>SUPPORT_FROM_EMAIL</code> in Vercel (for example <code>ToProt Support &lt;support@toprot.org&gt;</code>) and redeploy. Reading works without it.</Notice>}
      {!process.env.SUPPORT_INBOUND_SECRET && <Notice tone="setup" title="Incoming email is not connected">Set <code>SUPPORT_INBOUND_SECRET</code> and deploy the Cloudflare Email Worker described in docs/ADMIN.md, under Support inbox. Until then, nothing arrives here.</Notice>}
      <form action="/admin/inbox" method="get" role="search" className="mt-4 flex flex-wrap items-center gap-2">
        <label htmlFor="inbox-q" className="sr-only">Search by sender, subject or text</label>
        <input id="inbox-q" name="q" defaultValue={q} placeholder="Search by sender, subject or text" className={`${inputCls} max-w-sm`} />
        {status !== "open" && <input type="hidden" name="status" value={status} />}
        <button type="submit" className="h-9 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium hover:border-primary">Search</button>
      </form>
      {r.error && <Notice tone="danger">{r.error}</Notice>}
      {r.data && (
        <>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter conversations">
            {TABS.map(([k, label]) => {
              const n = k === "all" ? null : r.data.counts[k];
              return <Link key={k} href={href({ status: k })} aria-current={status === k ? "true" : undefined} className={`rounded-full border px-3 py-1 text-xs font-medium ${status === k ? "border-primary bg-primary text-white" : "border-line-strong bg-surface text-ink hover:border-primary"}`}>{label}{n !== null ? ` (${num(n)})` : ""}{k === "open" && r.data.counts.unread > 0 ? `, ${num(r.data.counts.unread)} unread` : ""}</Link>;
            })}
          </div>
          <div className="mt-4">
            <Table caption="Conversations" numeric={[3]} head={["From or to", "Subject", "Last message", "Messages"]} empty={q ? "No conversations match." : "No conversations here."}
              rows={r.data.rows.map((t) => [
                <Link key="c" href={`/admin/inbox/${t.id}`} className={`block min-w-0 text-primary hover:underline ${t.unread ? "font-semibold" : "font-medium"}`}>
                  {t.unread && <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-primary align-middle" aria-label="Unread" />}{t.contact_name || t.contact_email}
                  {t.contact_name && <span className="block truncate text-xs font-normal text-ink-muted">{t.contact_email}</span>}
                </Link>,
                <span key="s" className="block max-w-md"><span className={t.unread ? "font-semibold text-ink" : "text-ink"}>{t.subject}</span>{t.snippet && <span className="block truncate text-xs text-ink-muted">{t.snippet}</span>}</span>,
                <span key="w" className="flex flex-col gap-1"><span>{dateTime(t.last_message_at, tz)}</span><span className="flex flex-wrap gap-1">{t.last_direction === "out" ? <Badge tone="info">You replied</Badge> : <Badge tone="neutral">Received</Badge>}{t.last_direction === "out" && t.last_delivery !== "provider_accepted" && deliveryBadge(t.last_delivery)}{!!t.user_id && <Badge tone="neutral">Has an account</Badge>}</span></span>,
                num(t.message_count),
              ])} />
            <Pager total={r.data.total} page={page} pageSize={PAGE} hrefFor={(p) => href({ page: String(p) })} />
          </div>
        </>
      )}
    </>
  );
}

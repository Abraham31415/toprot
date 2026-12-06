import Link from "next/link";
import { notFound } from "next/navigation";
import { CancelButton, DeleteDraftButton, SendMoreButton, StartForm, TestButton } from "@/components/admin/broadcast-forms";
import { kindLabel, quotaLeft, quotaLine, statusBadge, type BroadcastStatus, type Counts, type Quota } from "@/components/admin/broadcast-ui";
import { Badge, Kpi, KpiGrid, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { broadcastSender, broadcastText } from "@/lib/broadcast/compose";

export const metadata = { title: "Group email" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILTERS = [["", "Everyone"], ["queued", "Waiting"], ["sent", "Sent"], ["failed", "Failed"], ["skipped", "Left out"]] as const;
const SKIP: Record<string, string> = { unsubscribed: "Turned off product news", suspended: "Account suspended", unconfirmed: "Email never confirmed", cancelled: "Stopped before sending" };
const RECIPIENT_TONE = { queued: "neutral", sending: "info", sent: "success", failed: "danger", skipped: "warning" } as const;
const RECIPIENT_LABEL = { queued: "Waiting", sending: "Sending", sent: "Sent", failed: "Failed", skipped: "Left out" } as const;

type Detail = {
  broadcast: { id: string; subject: string; body: string; kind: "news" | "service"; audience_label: string; status: BroadcastStatus; created_at: string; updated_at: string; started_at: string | null; finished_at: string | null; test_sent_at: string | null; test_sent_to: string | null; created_by_email: string | null; started_by_email: string | null };
  counts: Counts;
  quota: Quota;
  recipients: { user_id: string | null; email: string; name: string | null; status: keyof typeof RECIPIENT_LABEL; skip_reason: string | null; sent_at: string | null; error: string | null; unsubscribed_at: string | null }[];
};

export default async function GroupEmailDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const sp = await searchParams;
  const filter = FILTERS.some(([k]) => k === sp.show) ? sp.show! : "";
  const tz = adminTimeZone();
  const r = await loadReport<Detail | null>(s, "admin_broadcast", { p_id: id, p_status: filter || null, p_limit: 500 });
  if (r.error) return <><PageTitle title="Group email" /><Notice tone="danger">{r.error}</Notice></>;
  if (!r.data) notFound();
  const { broadcast: b, counts: c, quota: q, recipients } = r.data;
  const sender = broadcastSender();
  const write = s.role !== "viewer";
  const toSend = c.queued + c.sending;
  const left = quotaLeft(q);
  const f = (x: number) => x.toLocaleString("en-GB");

  return (
    <>
      <p className="type-support"><Link href="/admin/email" className="text-primary hover:underline">Group email</Link> / {b.subject}</p>
      <PageTitle title={b.subject} lead={<>{kindLabel(b.kind)} · {b.audience_label} · created {dateTime(b.created_at, tz)}{b.created_by_email ? ` by ${b.created_by_email}` : ""}{b.started_at ? ` · sending started ${dateTime(b.started_at, tz)}${b.started_by_email ? ` by ${b.started_by_email}` : ""}` : ""}{b.finished_at ? ` · finished ${dateTime(b.finished_at, tz)}` : ""}</>}
        actions={statusBadge(b.status)} />

      <div className="mt-4">
        <KpiGrid cols={5}>
          {b.status === "draft" ? <Kpi label="Will get it" value={f(c.queued)} note="if sent now" /> : <Kpi label="Sent" value={f(c.sent)} note={`of ${f(c.total - c.skipped + c.cancelled)}`} />}
          {b.status !== "draft" && <Kpi label="Waiting" value={f(toSend)} note={b.status === "sending" ? "go out as the allowance allows" : undefined} />}
          {b.status !== "draft" && <Kpi label="Failed" value={f(c.failed)} />}
          <Kpi label="Left out" value={f(c.skipped - c.cancelled)} note={[c.unsubscribed && `${f(c.unsubscribed)} no product news`, c.suspended && `${f(c.suspended)} suspended`, c.unconfirmed && `${f(c.unconfirmed)} unconfirmed`].filter(Boolean).join(", ") || undefined} />
          {b.status !== "draft" && b.kind === "news" && <Kpi label="Unsubscribed after" value={f(c.unsubscribed_after)} />}
          {c.cancelled > 0 && <Kpi label="Stopped" value={f(c.cancelled)} note="never sent" />}
        </KpiGrid>
      </div>
      <p className="type-caption mt-3">{quotaLine(q)}</p>

      {b.status === "draft" && write && (
        <Section title="Check and send" lead="Send yourself a test first: it is the same email each person gets, with your name filled in.">
          <div className="max-w-3xl space-y-5">
            {!sender && <Notice tone="setup" title="Sending is not set up">Set <code>BROADCAST_FROM_EMAIL</code> (for example <code>ToProt &lt;hello@toprot.org&gt;</code>) or <code>SUPPORT_FROM_EMAIL</code> in Vercel and redeploy.</Notice>}
            <div className="flex flex-wrap items-start gap-3">
              <TestButton id={b.id} to={s.email} />
              <Link href={`/admin/email/new?edit=${b.id}`} className="inline-flex h-9 items-center rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink hover:border-primary">Change</Link>
              <DeleteDraftButton id={b.id} />
            </div>
            {b.test_sent_at && <p className="type-caption">Last test sent to {b.test_sent_to} at {dateTime(b.test_sent_at, tz)}.</p>}
            {c.queued === 0 ? <Notice tone="warning">Nobody in this audience can be emailed. Change the audience.</Notice> : (
              <>
                {c.queued > left && <Notice tone="info">{f(c.queued)} people is more than the {f(left)} emails left in today&apos;s or this month&apos;s allowance. The first {f(left)} go out now and the rest automatically on the following days (once a day, after midnight UTC). A paid Resend plan, with its limits raised in Settings, sends them all at once.</Notice>}
                <StartForm id={b.id} count={c.queued} />
              </>
            )}
          </div>
        </Section>
      )}

      {b.status === "sending" && write && (
        <Section title="Sending" lead={toSend > 0 ? `${f(toSend)} still waiting. They go out automatically once a day as the email allowance allows; "Send more now" uses what is left of today's allowance.` : "Everyone has been handed to the email provider."}>
          <div className="flex flex-wrap items-start gap-3">
            {toSend > 0 && <SendMoreButton id={b.id} />}
            <CancelButton id={b.id} />
          </div>
        </Section>
      )}

      <Section title="The email" lead={`From ${sender?.from ?? "(not set up)"}${sender?.replyTo ? `, replies to ${sender.replyTo}` : ""}. Shown with "{first_name}" filled in for a person called Ann.`}>
        <div className="max-w-3xl rounded-card border border-line bg-surface p-4">
          <p className="text-sm"><span className="text-ink-muted">Subject:</span> <span className="font-medium text-ink">{b.subject}</span></p>
          <div className="mt-3 whitespace-pre-wrap break-words border-t border-line pt-3 text-sm leading-relaxed text-ink">{broadcastText({ body: b.body, kind: b.kind, name: "Ann", token: null })}</div>
        </div>
      </Section>

      <Section title="Recipients" lead={b.status === "draft" ? "The list as it is now. It is taken again when you send, and the send stops if the number changed." : undefined}>
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Show recipients">
          {FILTERS.map(([k, label]) => <Link key={k} href={`/admin/email/${b.id}${k ? `?show=${k}` : ""}`} aria-current={filter === k ? "true" : undefined} className={`rounded-full border px-3 py-1 text-xs font-medium ${filter === k ? "border-primary bg-primary text-white" : "border-line-strong bg-surface text-ink hover:border-primary"}`}>{label}</Link>)}
        </div>
        <Table caption="Recipients" head={["Person", "Status", "Detail"]} empty="Nobody here."
          rows={recipients.map((p) => [
            p.user_id ? <Link key="p" href={`/admin/users/${p.user_id}`} className="block min-w-0 font-medium text-primary hover:underline">{p.name ?? p.email}{p.name && <span className="block truncate text-xs font-normal text-ink-muted">{p.email}</span>}</Link> : p.email,
            <Badge key="s" tone={RECIPIENT_TONE[p.status]}>{RECIPIENT_LABEL[p.status]}</Badge>,
            p.status === "skipped" ? SKIP[p.skip_reason ?? ""] ?? "" : p.status === "failed" ? p.error ?? "" : p.sent_at ? `${dateTime(p.sent_at, tz)}${p.unsubscribed_at ? " · unsubscribed afterwards" : ""}` : "",
          ])} />
        {recipients.length >= 500 && <p className="type-caption mt-2">Showing the first 500. Use the buttons above to see one group.</p>}
      </Section>
    </>
  );
}

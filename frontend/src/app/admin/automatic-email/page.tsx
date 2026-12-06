import Link from "next/link";
import { quotaLine, type Quota } from "@/components/admin/broadcast-ui";
import { RunNowForm } from "@/components/admin/lifecycle-forms";
import { Badge, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { broadcastSender } from "@/lib/broadcast/compose";

export const metadata = { title: "Automatic email" };

type Row = { key: string; name: string; trigger_text: string; kind: "news" | "service"; grp: "start" | "billing" | "upgrade"; subject: string; enabled: boolean; sent_30d: number; failed_30d: number; unsubscribed: number; last_sent_at: string | null };
type List = { rows: Row[]; quota: Quota; daily_max: number; sent_today: number };

const GROUPS = [
  ["start", "Signing up and getting started"],
  ["billing", "Plans and AI credits"],
  ["upgrade", "Encouraging free users to subscribe"],
] as const;
const GROUP_LEAD: Record<string, string> = {
  upgrade: "At most one of these every 14 days per person and five in all. They stop when the person subscribes, and never go to someone in a paid team.",
};

export default async function AutomaticEmailPage() {
  const s = await requireAdmin();
  const tz = adminTimeZone();
  const r = await loadReport<List>(s, "admin_lifecycle_list");
  const f = (x: number) => x.toLocaleString("en-GB");
  const on = r.data?.rows.filter((x) => x.enabled).length ?? 0;

  return (
    <>
      <PageTitle title="Automatic email"
        lead="Emails ToProt sends by itself when something happens to an account. Each person gets each email once (credit and plan notices once per period), and never more than one automatic email a day. Service emails always go out; product news respects the person's choice and carries an unsubscribe link."
        actions={s.role !== "viewer" && on > 0 && <RunNowForm />} />
      {r.error && <Notice tone="danger">{r.error}</Notice>}
      {r.data && (
        <>
          {!broadcastSender() && <Notice tone="setup" title="Sending is not set up">Set <code>BROADCAST_FROM_EMAIL</code> (for example <code>ToProt &lt;hello@toprot.org&gt;</code>) or <code>SUPPORT_FROM_EMAIL</code> in Vercel and redeploy.</Notice>}
          {on === 0 && <Notice tone="info" title="All automatic emails are switched off">Open an email, read it, send yourself a test, then switch it on. Nothing is sent until you do.</Notice>}
          <p className="type-caption mt-3">
            {f(on)} of {f(r.data.rows.length)} switched on. {f(r.data.sent_today)} sent today, at most {f(r.data.daily_max)} a day (change it in <Link href="/admin/settings" className="text-primary hover:underline">Settings</Link>). They go out once a day at 07:13 UTC, and the welcomes right after onboarding or payment.
          </p>
          <p className="type-caption mt-1">{quotaLine(r.data.quota)}</p>
          {GROUPS.map(([g, title]) => (
            <Section key={g} title={title} lead={GROUP_LEAD[g]}>
              <Table caption={title} numeric={[3]}
                head={["Email", "Kind", "Status", "Sent (30 days)", "Last sent"]}
                rows={r.data!.rows.filter((x) => x.grp === g).map((x) => [
                  <span key="n" className="block min-w-0"><Link href={`/admin/automatic-email/${x.key}`} className="font-medium text-primary hover:underline">{x.name}</Link><span className="block text-xs text-ink-muted">{x.trigger_text}</span></span>,
                  x.kind === "news" ? "Product news" : "Service",
                  x.enabled ? <Badge key="s" tone="success">On</Badge> : <Badge key="s" tone="neutral">Off</Badge>,
                  <span key="c">{f(x.sent_30d)}{x.failed_30d > 0 && <span className="block text-xs text-danger-ink">{f(x.failed_30d)} failed</span>}</span>,
                  x.last_sent_at ? dateTime(x.last_sent_at, tz) : "-",
                ])} />
            </Section>
          ))}
        </>
      )}
    </>
  );
}

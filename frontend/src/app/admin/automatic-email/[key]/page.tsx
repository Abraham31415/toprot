import Link from "next/link";
import { notFound } from "next/navigation";
import { SwitchForm, TemplateForm, TestForm } from "@/components/admin/lifecycle-forms";
import { Badge, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { ALWAYS, PLACEHOLDERS, renderLifecycle, sampleVars } from "@/lib/lifecycle/render";
import { lifecycleSender } from "@/lib/lifecycle/sender";

export const metadata = { title: "Automatic email" };

type Detail = {
  template: { key: string; name: string; trigger_text: string; kind: "news" | "service"; grp: string; subject: string; body: string; enabled: boolean; updated_at: string; updated_by_email: string | null };
  globals: Record<string, unknown>;
  sends: { user_id: string; email: string; name: string | null; status: "sending" | "sent" | "failed"; created_at: string; sent_at: string | null; error: string | null; unsubscribed_at: string | null }[];
};
const TONE = { sending: "info", sent: "success", failed: "danger" } as const;
const LABEL = { sending: "Sending", sent: "Sent", failed: "Failed" } as const;

export default async function AutomaticEmailDetailPage({ params }: { params: Promise<{ key: string }> }) {
  const s = await requireAdmin();
  const { key } = await params;
  if (!(key in PLACEHOLDERS)) notFound();
  const tz = adminTimeZone();
  const r = await loadReport<Detail | null>(s, "admin_lifecycle", { p_key: key });
  if (r.error) return <><PageTitle title="Automatic email" /><Notice tone="danger">{r.error}</Notice></>;
  if (!r.data) notFound();
  const { template: t, globals, sends } = r.data;
  const write = s.role !== "viewer";
  const sender = lifecycleSender(t.key);
  const preview = renderLifecycle({ subject: t.subject, body: t.body, kind: t.kind, name: "Ann Lee", token: null, vars: sampleVars(), globals });

  return (
    <>
      <p className="type-support"><Link href="/admin/automatic-email" className="text-primary hover:underline">Automatic email</Link> / {t.name}</p>
      <PageTitle title={t.name} lead={<>{t.kind === "news" ? "Product news" : "Service email"} · {t.trigger_text}</>}
        actions={t.enabled ? <Badge tone="success">On</Badge> : <Badge tone="neutral">Off</Badge>} />

      {write && (
        <Section title={t.enabled ? "Sending" : "Check and switch on"} lead={t.enabled ? "This email goes out automatically to everyone who qualifies." : "Send yourself a test first: it is the real email, with made-up numbers and your name."}>
          <div className="flex flex-wrap items-start gap-3">
            <TestForm emailKey={t.key} to={s.email} />
            <SwitchForm emailKey={t.key} enabled={t.enabled} name={t.name} />
          </div>
          {!sender && <div className="mt-3"><Notice tone="setup" title="Sending is not set up">Set <code>BROADCAST_FROM_EMAIL</code> or <code>SUPPORT_FROM_EMAIL</code> in Vercel and redeploy.</Notice></div>}
        </Section>
      )}

      <Section title="The email" lead={`From ${sender?.from ?? "(not set up)"}${sender?.replyTo ? `, replies to ${sender.replyTo}` : ""}. Shown with made-up numbers for a person called Ann; prices and plan numbers are today's.`}>
        <div className="max-w-3xl rounded-card border border-line bg-surface p-4">
          <p className="text-sm"><span className="text-ink-muted">Subject:</span> <span className="font-medium text-ink">{preview.subject}</span></p>
          <div className="mt-3 whitespace-pre-wrap break-words border-t border-line pt-3 text-sm leading-relaxed text-ink">{preview.text}</div>
        </div>
      </Section>

      {write && (
        <Section title="Wording" lead={`Last changed ${dateTime(t.updated_at, tz)}${t.updated_by_email ? ` by ${t.updated_by_email}` : ""}. Changes are recorded in the audit log.`}>
          <TemplateForm emailKey={t.key} subject={t.subject} body={t.body} placeholders={[...ALWAYS, ...PLACEHOLDERS[t.key]]} />
        </Section>
      )}

      <Section title="Recently sent" lead="The latest 100.">
        <Table caption="Recently sent" head={["Person", "Status", "When"]} empty="Not sent to anyone yet."
          rows={sends.map((p) => [
            <Link key="p" href={`/admin/users/${p.user_id}`} className="block min-w-0 font-medium text-primary hover:underline">{p.name ?? p.email}{p.name && <span className="block truncate text-xs font-normal text-ink-muted">{p.email}</span>}</Link>,
            <Badge key="s" tone={TONE[p.status]}>{LABEL[p.status]}</Badge>,
            p.status === "failed" ? p.error ?? "" : `${dateTime(p.sent_at ?? p.created_at, tz)}${p.unsubscribed_at ? " · unsubscribed afterwards" : ""}`,
          ])} />
      </Section>
    </>
  );
}

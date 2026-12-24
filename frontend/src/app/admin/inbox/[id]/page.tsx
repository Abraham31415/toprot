import Link from "next/link";
import { notFound } from "next/navigation";
import { Paperclip } from "lucide-react";
import { deliveryBadge, fileSize, type ThreadDetail } from "@/components/admin/inbox-ui";
import { ReplyForm, StatusButtons } from "@/components/admin/inbox-forms";
import { Badge, Notice, PageTitle, Section } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { senderFor, supportSender } from "@/lib/support/outbound";
import { attachable, type StoredFile } from "@/lib/support/files";

export const metadata = { title: "Conversation" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS_TONE = { open: "info", closed: "neutral", spam: "warning" } as const;

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireAdmin();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const tz = adminTimeZone();
  const r = await loadReport<ThreadDetail | null>(s, "admin_support_thread", { p_thread: id });
  if (r.error) return <><PageTitle title="Conversation" /><Notice tone="danger">{r.error}</Notice></>;
  if (!r.data) notFound();
  const { thread: t, user, messages } = r.data;
  // Replies go out from the address the person wrote to (support@, hello@, billing@) when the server may send from it.
  const sender = senderFor(t.mailbox) ?? supportSender();
  const readOnly = s.role === "viewer";
  const files = readOnly ? [] : attachable((await loadReport<StoredFile[] | null>(s, "admin_support_files", { p_limit: 100 })).data);

  return (
    <>
      <p className="type-support"><Link href="/admin/inbox" className="text-primary hover:underline">Inbox</Link> / {t.contact_email}</p>
      <PageTitle title={t.subject} lead={<>{t.contact_name ? `${t.contact_name} · ` : ""}{t.contact_email}{t.mailbox ? ` · to ${t.mailbox}` : ""} · started {dateTime(t.created_at, tz)}</>}
        actions={<span className="flex gap-2"><Badge tone={STATUS_TONE[t.status]}>{t.status === "open" ? "Open" : t.status === "closed" ? "Closed" : "Spam"}</Badge>{user ? <Link href={`/admin/users/${user.id}`} className="text-sm font-medium text-primary hover:underline">View account</Link> : <Badge tone="neutral">No ToProt account</Badge>}</span>} />
      {!readOnly && <div className="mt-3"><StatusButtons threadId={t.id} status={t.status} /></div>}

      <ol className="mt-6 space-y-4" aria-label="Messages, oldest first">
        {messages.map((m) => (
          <li key={m.id} className={`rounded-card border p-4 ${m.direction === "out" ? "ml-0 border-info-line bg-info-bg/40 sm:ml-12" : "mr-0 border-line bg-surface sm:mr-12"}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm">
                {m.direction === "in"
                  ? <><span className="font-semibold text-ink">{m.from_name || m.from_email}</span>{m.from_name && <span className="text-ink-muted"> &lt;{m.from_email}&gt;</span>}</>
                  : <><span className="font-semibold text-ink">You</span><span className="text-ink-muted"> ({m.sent_by_email ?? "an administrator"}, from {m.from_email}) to {m.to_email}</span></>}
              </p>
              <span className="flex items-center gap-2 text-xs text-ink-muted">{m.direction === "out" && deliveryBadge(m.delivery_status)}<time dateTime={m.created_at}>{dateTime(m.created_at, tz)}</time></span>
            </div>
            {m.subject && m.subject !== t.subject && <p className="mt-1 text-xs text-ink-muted">Subject: {m.subject}</p>}
            <div className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{m.body || <span className="text-ink-muted">(No text in this message.)</span>}</div>
            {m.attachments.length > 0 && (
              <div className="mt-3 border-t border-line pt-2">
                <p className="type-caption">{m.direction === "out" ? "Files sent with this email." : "Attachments are not kept here. Open the copy in the forwarding mailbox to see them."}</p>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {m.attachments.map((a, i) => <li key={i} className="inline-flex items-center gap-1 rounded-control border border-line bg-canvas px-2 py-1 text-xs"><Paperclip className="h-3 w-3" aria-hidden="true" />{a.name} <span className="text-ink-muted">({a.type}, {fileSize(a.size)})</span></li>)}
                </ul>
              </div>
            )}
            {m.direction === "out" && m.delivery_status !== "provider_accepted" && m.delivery_error && <p className="mt-2 text-xs text-danger-ink">{m.delivery_error}</p>}
          </li>
        ))}
      </ol>

      {readOnly ? <Notice tone="setup">Your administrator role is read-only, so you cannot reply.</Notice>
        : !sender ? <Notice tone="setup" title="Replying is not set up">Set <code>SUPPORT_FROM_EMAIL</code> in Vercel and redeploy.</Notice>
        : t.status === "spam" ? <Notice tone="info">This conversation is marked as spam. Choose Not spam to reply.</Notice>
        : (
          <Section title="Reply">
            <div className="max-w-3xl"><ReplyForm threadId={t.id} to={t.contact_email} from={sender.from} files={files} /></div>
          </Section>
        )}
    </>
  );
}

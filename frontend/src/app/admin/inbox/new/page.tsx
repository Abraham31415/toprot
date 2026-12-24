import Link from "next/link";
import { ComposeForm } from "@/components/admin/inbox-forms";
import { Notice, PageTitle } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { loadReport } from "@/lib/admin/load";
import { attachable, type StoredFile } from "@/lib/support/files";
import { senderFor, supportMailboxes, supportSender } from "@/lib/support/outbound";

export const metadata = { title: "New email" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Writing to someone. Opened from an account page the address is filled in from the account (the link carries the account id, never
// the address).
export default async function NewEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  let to = "";
  if (sp.user && UUID.test(sp.user)) {
    const { data } = await s.db.auth.admin.getUserById(sp.user);
    to = data.user?.email ?? "";
  }
  const sender = supportSender();
  const files = attachable((await loadReport<StoredFile[] | null>(s, "admin_support_files", { p_limit: 100 })).data);
  const froms = supportMailboxes().map((a) => senderFor(a)).filter((x) => x !== null).map((x) => ({ address: x.address, label: x.from }));

  return (
    <>
      <p className="type-support"><Link href="/admin/inbox" className="text-primary hover:underline">Inbox</Link> / New email</p>
      <PageTitle title="New email" lead="Write to one person. The email starts a conversation in the inbox, and their reply joins it. Sending is recorded in the audit log (recipient and subject, not the text)." />
      {s.role === "viewer" ? <Notice tone="setup">Your administrator role is read-only, so you cannot send email.</Notice>
        : !sender ? <Notice tone="setup" title="Sending is not set up">Set <code>SUPPORT_FROM_EMAIL</code> in Vercel (for example <code>ToProt Support &lt;support@toprot.org&gt;</code>) and redeploy.</Notice>
        : <div className="mt-6 max-w-3xl"><ComposeForm to={to} froms={froms} files={files} /></div>}
    </>
  );
}

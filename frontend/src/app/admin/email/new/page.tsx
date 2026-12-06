import Link from "next/link";
import { notFound } from "next/navigation";
import { ComposeBroadcastForm, type Draft, type Person } from "@/components/admin/broadcast-forms";
import { Notice, PageTitle } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { loadReport } from "@/lib/admin/load";
import { broadcastSender } from "@/lib/broadcast/compose";

export const metadata = { title: "New group email" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Writing (or changing) a group email. ?edit=<id> opens a draft; ?plan=pro or ?user=<id> pre-select the audience.
export default async function NewGroupEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireAdmin();
  const sp = await searchParams;
  const editId = sp.edit && UUID.test(sp.edit) ? sp.edit : null;
  const [people, existing] = await Promise.all([
    loadReport<Person[]>(s, "admin_broadcast_people"),
    editId ? loadReport<{ broadcast: Draft & { status: string } } | null>(s, "admin_broadcast", { p_id: editId, p_limit: 1 }) : null,
  ]);
  if (existing && !existing.error && !existing.data) notFound();
  const draft = existing?.data?.broadcast ?? null;
  const sender = broadcastSender();
  const plan = ["free", "pro", "team"].includes(sp.plan ?? "") ? sp.plan! : null;
  const user = sp.user && UUID.test(sp.user) ? [sp.user] : [];

  return (
    <>
      <p className="type-support"><Link href="/admin/email" className="text-primary hover:underline">Group email</Link> / {draft ? "Change draft" : "New"}</p>
      <PageTitle title={draft ? "Change draft" : "New group email"} lead={`Saving takes you to a review page with the exact list of recipients and a test button. Nothing is sent until you confirm there.${sender ? ` It will come from ${sender.from}; replies arrive in the admin inbox.` : ""}`} />
      {s.role === "viewer" ? <Notice tone="setup">Your administrator role is read-only, so you cannot write group email.</Notice>
        : draft && draft.status !== "draft" ? <Notice tone="info">This group email has already been sent, so it cannot be changed. <Link href={`/admin/email/${draft.id}`} className="font-medium text-primary underline">Open it</Link>.</Notice>
        : people.error ? <Notice tone="danger">{people.error}</Notice>
        : (
          <>
            {!sender && <Notice tone="setup" title="Sending is not set up">You can write a draft now. To send, set <code>BROADCAST_FROM_EMAIL</code> (for example <code>ToProt &lt;hello@toprot.org&gt;</code>) or <code>SUPPORT_FROM_EMAIL</code> in Vercel and redeploy.</Notice>}
            <div className="mt-6 max-w-3xl"><ComposeBroadcastForm people={people.data ?? []} draft={draft} initialPlan={plan} initialUsers={user} /></div>
          </>
        )}
    </>
  );
}

import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/profile";
import { Container, ButtonLink, PageHeader } from "@/components/ds";
import { createClient } from "@/lib/supabase/server";
import { AcceptCollector } from "./accept-collector";

export const metadata: Metadata = { title: "Data collector invitation", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Preview = { state: "signed_out" | "invalid" | "wrong_account" | "pending"; email?: string; study_title?: string; invited_by?: string | null };

export default async function JoinAsCollectorPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const valid = /^[0-9a-f]{64}$/.test(token);
  const supabase = await createClient();
  const user = await getSessionUser();
  if (!user) {
    const next = valid ? `?next=${encodeURIComponent(`/collect/join/${token}`)}` : "";
    return (
      <Container width="narrow">
        <PageHeader title="You are invited to collect data" lead="Sign in with the email address the invitation was sent to. If you do not have a ToProt account yet, create a free one with that address, confirm it, then open this link again." />
        <div className="flex flex-wrap gap-3 pb-16">
          <ButtonLink href={`/login${next}`}>Log in</ButtonLink>
          <ButtonLink href="/register" variant="secondary">Create an account</ButtonLink>
        </div>
      </Container>
    );
  }
  const { data } = valid ? await supabase.rpc("dc_collector_preview", { p_token: token }) : { data: null };
  const p = (data ?? { state: "invalid" }) as Preview;
  return (
    <Container width="narrow">
      <PageHeader title="Collect data" eyebrow="Invitation" />
      <div className="pb-16">
        {p.state === "pending" ? (
          <div className="rounded-card border border-line bg-surface p-6 shadow-card">
            <h2 className="text-lg font-semibold text-ink">{p.study_title}</h2>
            <p className="mt-1 text-sm text-ink-soft">{p.invited_by ? `${p.invited_by} asked you` : "You are asked"} to collect data for this project. You will see only the forms assigned to you and the records you enter.</p>
            <AcceptCollector token={token} />
          </div>
        ) : p.state === "wrong_account" ? (
          <p className="text-sm text-ink-soft">This invitation was sent to another email address. Sign out, then sign in with the address it was sent to.</p>
        ) : (
          <p className="text-sm text-ink-soft">This invitation link is not valid any more. Ask the research team for a new one.</p>
        )}
      </div>
    </Container>
  );
}

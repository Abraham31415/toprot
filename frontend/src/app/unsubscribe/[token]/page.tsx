import type { Metadata } from "next";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { UnsubscribeButton } from "./unsubscribe-button";

export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const TOKEN = /^[0-9a-f]{64}$/;

/** "ann@example.org" is shown as "a••@example.org": enough to recognise, not enough to learn an address from a forwarded link. */
function masked(email: string): string {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}${"•".repeat(Math.min(Math.max(local.length - 1, 2), 6))}@${domain}`;
}

// The page behind the unsubscribe link in each product news email. Opening it changes nothing (mail scanners open links); the button
// does. Signing in is not needed: the link itself is the person's own.
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data } = TOKEN.test(token) ? await createAdminClient().rpc("email_unsubscribe_info", { p_token: token }) : { data: null };
  const info = data as { email: string; unsubscribed: boolean; kind?: "news" | "outreach" } | null;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
      <h1 className="type-page">{info?.kind === "outreach" ? "Emails from ToProt" : "Product news emails"}</h1>
      {info?.kind === "outreach" ? (
        info.unsubscribed
          ? <p className="type-body mt-3 !text-base">{masked(info.email)} will not get any more emails from ToProt.</p>
          : <>
              <p className="type-body mt-3 !text-base">Stop all emails from ToProt to {masked(info.email)}? We will not write to this address again.</p>
              <UnsubscribeButton token={token} outreach />
            </>
      ) : !info ? (
        <p className="type-body mt-3 !text-base">This unsubscribe link is not valid. Use the link in the email itself, or turn off product news under <Link href="/notifications" className="font-medium text-primary underline">Notifications</Link> after signing in.</p>
      ) : info.unsubscribed ? (
        <p className="type-body mt-3 !text-base">{masked(info.email)} does not get product news emails. You can turn them back on under <Link href="/notifications" className="font-medium text-primary underline">Notifications</Link>.</p>
      ) : (
        <>
          <p className="type-body mt-3 !text-base">Stop product news emails to {masked(info.email)}? Emails about your account, security and billing still arrive.</p>
          <UnsubscribeButton token={token} />
        </>
      )}
    </main>
  );
}

"use client";

import { useActionState } from "react";
import { unsubscribeAction } from "./actions";

export function UnsubscribeButton({ token, outreach = false }: { token: string; outreach?: boolean }) {
  const [state, action, pending] = useActionState(unsubscribeAction, undefined);
  if (state?.ok) return <p role="status" className="type-body mt-6 !text-base font-medium text-success-ink">{outreach ? "Done. You will not get any more emails from ToProt." : "Done. You will not get product news emails any more."}</p>;
  return (
    <form action={action} className="mt-6">
      <input type="hidden" name="token" value={token} />
      <button type="submit" disabled={pending} className="h-10 rounded-control bg-primary px-4 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-60">{pending ? "Unsubscribing..." : "Unsubscribe"}</button>
      {state && !state.ok && <p role="alert" className="mt-3 text-sm text-danger-ink">{state.error}</p>}
    </form>
  );
}

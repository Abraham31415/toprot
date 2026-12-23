"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { acceptCollector } from "../../actions";

export function AcceptCollector({ token }: { token: string }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="mt-4">
      <button type="button" disabled={pending} onClick={() => start(async () => { const r = await acceptCollector(token); if (r.error) setErr(r.error); else router.push(r.formPath ?? "/collect"); })}
        className="rounded-md bg-cobalt px-5 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Joining..." : "Accept and start"}</button>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { saveLibraryAccess } from "@/app/library/actions";
import { Hint } from "@/components/ds/hint";

/** The user's library link: a prefix that opens a paper through their institution's library, for "Open via my library". */
export function LibraryAccessForm({ initial }: { initial: string | null }) {
  const [value, setValue] = useState(initial ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = (v: string) => start(async () => {
    const r = await saveLibraryAccess(v);
    setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: v.trim() ? "Saved. Papers with a DOI now show “Open via my library”." : "Cleared." });
    if (!r.error && !v.trim()) setValue("");
  });
  return (
    <section aria-labelledby="lib-access-h" className="mt-8">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="lib-access-h" className="text-base font-semibold text-navy">Library access</h2>
        <Hint label="What to enter">
          Your university or hospital library&apos;s link prefix, so papers open through your library&apos;s subscriptions. For EZproxy it looks like https://proxy.example.edu/login?url= and the paper&apos;s DOI link is added after it. If your library uses another form, put {"{url}"} (the DOI link) or {"{doi}"} (the bare DOI) where the paper goes. Ask your library for the address. Only you can see it.
        </Hint>
      </div>
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); save(value); }}>
        <div className="min-w-0 flex-1 basis-72">
          <label htmlFor="lib-proxy" className="block text-xs font-medium text-navy/70">Library link prefix</label>
          <input id="lib-proxy" type="url" inputMode="url" spellCheck={false} maxLength={500} value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://proxy.example.edu/login?url="
            className="w-full min-w-0 rounded-md border border-navy/25 bg-white px-3 py-2 text-sm text-navy outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/20" />
        </div>
        <button type="submit" disabled={pending} className="rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50">{pending ? "Saving..." : "Save"}</button>
        {initial && <button type="button" disabled={pending} onClick={() => save("")} className="rounded-md border border-navy/25 px-3 py-2 text-sm text-navy hover:border-cobalt disabled:opacity-50">Clear</button>}
      </form>
      {msg && <p role="status" className={`mt-1 text-xs ${msg.ok ? "text-teal-ink" : "text-red-700"}`}>{msg.text}</p>}
    </section>
  );
}

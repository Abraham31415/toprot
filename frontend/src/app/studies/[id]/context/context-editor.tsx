"use client";

import { useState } from "react";
import { CONTEXT_MAX_CHARS } from "@/lib/assistant/project-context";
import { saveProjectContext } from "./actions";

export function ContextEditor({ studyId, body, revision, canWrite }: { studyId: string; body: string; revision: number; canWrite: boolean }) {
  const [text, setText] = useState(body);
  const [rev, setRev] = useState(revision);
  const [saved, setSaved] = useState(body);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  if (!canWrite) {
    return body
      ? <div className="mt-6 whitespace-pre-wrap rounded-md border border-line bg-white p-5 text-sm text-ink">{body}</div>
      : <p className="mt-6 text-sm text-navy/65">The project&apos;s owners and editors have not written a context yet.</p>;
  }

  async function save() {
    setBusy(true); setMsg(null);
    const r = await saveProjectContext(studyId, text, rev);
    setBusy(false);
    if (!r.ok) { setMsg({ kind: "error", text: r.error }); return; }
    setRev(r.revision); setSaved(text); setMsg({ kind: "ok", text: "Saved." });
  }

  return (
    <div className="mt-6">
      <label htmlFor="ctx" className="text-sm font-medium text-navy">Project context</label>
      <textarea id="ctx" value={text} onChange={(e) => setText(e.target.value)} maxLength={CONTEXT_MAX_CHARS} rows={18}
        className="mt-1 w-full rounded-md border border-navy/25 bg-white p-3 font-mono text-sm"
        placeholder={"Aims and setting\nKey definitions (for example, what counts as a case)\nDecisions the team has made, with dates\nAbbreviations used in this project"} />
      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={busy || text === saved} className="rounded bg-cobalt px-4 py-1.5 text-sm text-white disabled:opacity-50">{busy ? "Saving" : "Save"}</button>
        <span className="type-caption">{text.length.toLocaleString("en-GB")} of {CONTEXT_MAX_CHARS.toLocaleString("en-GB")} characters{text !== saved ? " · unsaved changes" : ""}</span>
        {msg && <span role={msg.kind === "error" ? "alert" : "status"} className={`text-sm ${msg.kind === "error" ? "text-red-700" : "text-green-800"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}

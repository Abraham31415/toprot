"use client";

import { useState, useTransition } from "react";
import { moveProjectToTeam } from "./team-actions";

/** "Move to a team": shown only to the owner of a personal project who has a paid seat on an active team. Nothing moves until they confirm. */
export function MoveToTeam({ studyId, teams }: { studyId: string; teams: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [team, setTeam] = useState(teams[0]?.id ?? "");
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const [pending, start] = useTransition();
  if (done) return <p role="status" className="mt-2 text-sm text-teal-ink">Moved to {done}. The team&apos;s plan and shared credits now apply to this project.</p>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 text-sm font-medium text-cobalt underline">Move to a team</button>;
  const name = teams.find((t) => t.id === team)?.name ?? "the team";
  return (
    <div className="mt-2 rounded-lg border border-line bg-white p-3 text-sm">
      <label className="flex flex-col gap-1 text-xs font-medium text-navy/80">
        Team
        <select value={team} onChange={(e) => setTeam(e.target.value)} className="h-10 rounded-md border border-navy/25 px-2 text-sm text-navy">
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <p className="mt-2 text-xs text-navy/70">The team&apos;s plan limits and shared AI credits will apply to this project. Who can open it stays the same, and it can&apos;t be moved back out of the team.</p>
      {err && <p role="alert" className="mt-2 text-xs text-red-700">{err}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={pending || !team} onClick={() => start(async () => { const r = await moveProjectToTeam(studyId, team); if (r.error) setErr(r.error); else setDone(name); })}
          className="rounded-md bg-cobalt px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Moving..." : `Move to ${name}`}</button>
        <button type="button" disabled={pending} onClick={() => { setOpen(false); setErr(""); }} className="rounded-md border border-navy/25 px-4 py-2 text-sm font-medium text-navy">Cancel</button>
      </div>
    </div>
  );
}

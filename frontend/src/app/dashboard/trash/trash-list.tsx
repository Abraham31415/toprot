"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ds";
import { Notice, PermanentDeleteForm } from "@/components/collab/delete-project";
import { restoreProject, type TrashResult } from "@/app/studies/trash-actions";

export type TrashedProject = { id: string; title: string; deleted_at: string; purge_after: string; team_name: string | null };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export function TrashList({ projects }: { projects: TrashedProject[] }) {
  const router = useRouter();
  const [result, setResult] = useState<TrashResult | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<TrashResult>) => start(async () => {
    const r = await fn();
    setResult(r);
    if (!r.error) { setDeleting(null); router.refresh(); }
  });

  return (
    <>
      <Notice result={result} />
      <ul className="divide-y divide-line rounded-card border border-line bg-surface">
        {projects.map((p) => (
          <li key={p.id} className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words font-medium text-ink">{p.title}</p>
                <p className="text-xs text-ink-soft">{p.team_name ? `${p.team_name} · ` : ""}Deleted {day(p.deleted_at)}. Deleted for good on {day(p.purge_after)}.</p>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={pending} onClick={() => run(() => restoreProject(p.id))}><RotateCcw className="h-4 w-4" aria-hidden="true" />Restore</Button>
                <Button variant="text" size="sm" disabled={pending} aria-expanded={deleting === p.id} onClick={() => setDeleting(deleting === p.id ? null : p.id)} className="!text-danger-ink">Delete now</Button>
              </div>
            </div>
            {deleting === p.id && (
              <div className="rounded-control border border-danger-line bg-danger-bg/40 p-3">
                <p className="mb-2 text-sm text-danger-ink">This cannot be undone.</p>
                <PermanentDeleteForm studyId={p.id} title={p.title} pending={pending} onSubmit={run} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

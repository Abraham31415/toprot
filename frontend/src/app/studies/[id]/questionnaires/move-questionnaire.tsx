"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { moveQuestionnaire } from "@/app/collections/actions";

/** Moves a questionnaire from a data collection project into a research project (PR 25). */
export function MoveQuestionnaire({ studyId, questionnaireId, targets }: { studyId: string; questionnaireId: string; targets: { id: string; title: string }[] }) {
  const router = useRouter();
  const [target, setTarget] = useState(targets[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!targets.length) return null;
  const move = () => {
    const name = targets.find((t) => t.id === target)?.title ?? "the project";
    if (!window.confirm(`Move this questionnaire, its form, responses and dataset into "${name}"? That project's members will then see them.`)) return;
    start(async () => {
      const r = await moveQuestionnaire(studyId, questionnaireId, target);
      if (r.error) setError(r.error); else router.push(`/studies/${target}/questionnaires`);
    });
  };
  return (
    <details className="w-full text-xs text-navy">
      <summary className="cursor-pointer font-medium text-navy/70">Move into a research project</summary>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Research project" className="min-w-0 max-w-full rounded-md border border-navy/25 bg-white px-2 py-1.5">
          {targets.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
        <button type="button" onClick={move} disabled={pending} className="rounded-md border border-navy/25 px-3 py-1.5 font-medium disabled:opacity-50">{pending ? "Moving..." : "Move"}</button>
      </div>
      {error && <p role="alert" className="mt-1 text-red-600">{error}</p>}
    </details>
  );
}

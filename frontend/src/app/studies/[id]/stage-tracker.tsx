"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ds/button";
import { STAGE_LABEL, type StageId } from "@/lib/protocol/pathways";
import { setStudyStage } from "./stage-actions";

/** The two stage controls on the overview page: move on to the next stage, or pick another stage. */
export function StageControls({ studyId, stage, stages, next }: { studyId: string; stage: StageId; stages: StageId[]; next: StageId | null }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const move = (to: string) => {
    setError(null);
    start(async () => {
      const r = await setStudyStage(studyId, to);
      if (r.error) setError(r.error);
    });
  };
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      {next && (
        <Button size="sm" loading={pending} onClick={() => move(next)}>
          Move to {STAGE_LABEL[next]}
        </Button>
      )}
      <label className="flex items-center gap-2 text-sm text-navy/70">
        <span>Stage</span>
        <select
          className="rounded-control border border-line bg-white px-2 py-1 text-sm text-ink"
          value={stage}
          disabled={pending}
          onChange={(e) => move(e.target.value)}
        >
          {stages.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </select>
      </label>
      {error && <p role="alert" className="w-full text-sm text-red-700">{error}</p>}
    </div>
  );
}

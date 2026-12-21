"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ds/button";
import { STAGE_LABEL, type StageId } from "@/lib/protocol/pathways";
import { setStudyStage, setStudyStageSettings } from "./stage-actions";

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

/** The pathway's stage switches on the overview page: the optional protocol stage and the REC reminder. */
export function StageSwitches({ studyId, protocol, recWarning }: {
  studyId: string;
  /** Shown only when the pathway has the switch: its label and whether it is on. */
  protocol: { label: string; on: boolean } | null;
  recWarning: { label: string; on: boolean } | null;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (key: "protocol" | "recWarning", on: boolean) => {
    setError(null);
    start(async () => {
      const r = await setStudyStageSettings(studyId, { [key]: on });
      if (r.error) setError(r.error);
    });
  };
  if (!protocol && !recWarning) return null;
  return (
    <fieldset className="mt-4 space-y-1" disabled={pending}>
      <legend className="sr-only">Stage options</legend>
      {protocol && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={protocol.on} onChange={(e) => save("protocol", e.target.checked)} />
          {protocol.label}
        </label>
      )}
      {recWarning && (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" checked={recWarning.on} onChange={(e) => save("recWarning", e.target.checked)} />
          {recWarning.label}
        </label>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </fieldset>
  );
}

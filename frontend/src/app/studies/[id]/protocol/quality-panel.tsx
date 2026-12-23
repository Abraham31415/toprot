"use client";

import { useParams } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  sectionLabelFor,
  visibleSections,
  runTier1Checks,
  runTier2Checks,
  sectionStatus,
  type QualityIssue,
  type QualitySnapshot,
  type SectionKey,
  type SectionStatus,
} from "@/lib/protocol/quality";
import { runTier3Review } from "@/lib/protocol/tier3";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";

export function QualityPanel({
  snapshot,
  onNavigate,
}: {
  snapshot: QualitySnapshot;
  onNavigate: (section: SectionKey) => void;
}) {
  // Only the sections this design uses: a case report is not warned about a missing statistical plan.
  const shown = useMemo(() => visibleSections(snapshot.study_design), [snapshot.study_design]);
  const issues = useMemo(
    () => [...runTier1Checks(snapshot), ...runTier2Checks(snapshot)].filter((i) => shown.includes(i.section)),
    [snapshot, shown],
  );
  const warningCount = issues.length;

  const [considerations, setConsiderations] = useState<QualityIssue[] | null>(null);
  const [tier3Error, setTier3Error] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const routeStudyId = useParams<{ id: string }>()?.id ?? null;
  const [mode, setMode] = useState<AiMode>("standard");

  function requestReview() {
    setTier3Error(null);
    startTransition(async () => {
      const res = await runTier3Review(snapshot, crypto.randomUUID(), mode, routeStudyId);
      if (res.error) setTier3Error(res.error);
      else setConsiderations(res.issues ?? []);
    });
  }

  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-navy">Protocol quality</h3>
        {warningCount > 0 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
            {warningCount} to review
          </span>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-1">
        {shown.map((key) => {
          const status = sectionStatus(key, snapshot, issues);
          const sectionIssues = issues.filter((i) => i.section === key);
          return (
            <div key={key} className="border-b border-line pb-2 last:border-b-0">
              <button
                type="button"
                onClick={() => onNavigate(key)}
                className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper"
              >
                <span className="font-medium text-navy/85">{sectionLabelFor(key, snapshot.study_design)}</span>
                <StatusBadge status={status} />
              </button>
              {sectionIssues.length > 0 && (
                <ul className="mt-1 flex flex-col gap-1 pl-2">
                  {sectionIssues.map((issue) => (
                    <li key={issue.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate(issue.section)}
                        className="text-left text-xs text-amber-700 hover:underline"
                        title={issue.detail}
                      >
                        {issue.message}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 border-t border-line pt-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-navy/85">Reviewer questions (AI)</p>
          <AiButton onClick={requestReview} busy={pending} busyLabel="Reviewing..." label={considerations ? "Ask again" : "Ask"} />
        </div>
        <p className="mt-1 text-xs text-navy/65">Questions a reviewer might raise, for your own judgement.</p>
        <AiModeSwitch value={mode} onChange={setMode} disabled={pending} className="mt-2" />

        <AiError message={tier3Error} className="mt-2" />
        {considerations && considerations.length > 0 && <AiLabel className="mt-2" note="These questions come from AI reading your protocol. They are prompts for your own judgement, not a verdict." />}

        {considerations && considerations.length === 0 && !tier3Error && (
          <p className="mt-2 text-xs text-navy/65">
            No specific considerations raised for what&apos;s filled in so far.
          </p>
        )}

        {considerations && considerations.length > 0 && (
          <ul className="mt-2 flex flex-col gap-2">
            {considerations.map((c) => (
              <li
                key={c.id}
                className="rounded-lg border border-cobalt/15 bg-soft/50 p-2"
              >
                <button
                  type="button"
                  onClick={() => onNavigate(c.section)}
                  className="text-left text-xs text-navy hover:underline"
                >
                  <span className="mr-1 font-medium">{sectionLabelFor(c.section, snapshot.study_design)}:</span>
                  {c.message}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: SectionStatus }) {
  if (status === "incomplete") {
    return (
      <span className="rounded-full bg-navy/5 px-2 py-0.5 text-xs font-medium text-navy/65">
        Not yet complete
      </span>
    );
  }
  if (status === "warnings") {
    return (
      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
        Warnings
      </span>
    );
  }
  return (
    <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
      Consistent
    </span>
  );
}

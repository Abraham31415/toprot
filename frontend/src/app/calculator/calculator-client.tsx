"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { SampleSizeInput, SampleSizeResult } from "@/lib/protocol/sample-size";
import { SampleSizeForm } from "@/components/sample-size-form";
import { calculateStandalone, saveSampleSizeToStudy } from "./actions";

type Study = { id: string; title: string };

export function CalculatorClient({
  isSignedIn,
  studies,
}: {
  isSignedIn: boolean;
  studies: Study[];
}) {
  return (
    <SampleSizeForm
      runCalculation={calculateStandalone}
      footer={(result, input) => (
        <SaveToStudyPanel isSignedIn={isSignedIn} studies={studies} result={result} input={input} />
      )}
    />
  );
}

function SaveToStudyPanel({
  isSignedIn,
  studies,
  result,
  input,
}: {
  isSignedIn: boolean;
  studies: Study[];
  result: SampleSizeResult;
  input: SampleSizeInput;
}) {
  const [selectedStudy, setSelectedStudy] = useState(studies[0]?.id ?? "");
  const [pending, startTransition] = useTransition();
  const [savedTo, setSavedTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isSignedIn) {
    return (
      <div className="rounded-lg border border-line p-3 text-sm text-navy/75">
        Want to keep this? <Link href="/register" className="font-medium text-navy underline">Create a free account</Link>{" "}
        to save it to a study, or{" "}
        <Link href="/login" className="font-medium text-navy underline">log in</Link> if you already have one.
      </div>
    );
  }

  if (!studies.length) {
    return (
      <div className="rounded-lg border border-line p-3 text-sm text-navy/75">
        You don&apos;t have a study to save this into yet.{" "}
        <Link href="/dashboard" className="font-medium text-navy underline">Start one</Link>, then come back.
      </div>
    );
  }

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const res = await saveSampleSizeToStudy(selectedStudy, input, result);
      if ("error" in res) setError(res.error);
      else setSavedTo(res.section);
    });
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3">
      <p className="text-sm font-medium text-navy/85">Save to a study</p>
      <div className="flex gap-2">
        <select
          value={selectedStudy}
          onChange={(e) => setSelectedStudy(e.target.value)}
          className="flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm text-navy outline-none focus:border-navy/35"
        >
          {studies.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleSave}
          disabled={pending}
          className="rounded-lg bg-cobalt px-4 py-2 text-sm font-medium text-white hover:bg-cobalt-dark disabled:opacity-50"
        >
          {pending ? "Saving..." : "Save"}
        </button>
      </div>
      {savedTo && <p className="text-sm text-green-600">Saved to the {savedTo} section of that study&apos;s protocol.</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

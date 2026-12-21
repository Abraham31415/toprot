"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Hint } from "@/components/ds/hint";
import { startLiteratureReview } from "../literature-review-actions";

export type LiteratureReviewLink = { id: string; title: string; words: number };

const control = "w-full min-w-0 rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-navy outline-none focus:border-navy/35";

/**
 * Chapter two, the literature review (reorganisation plan, PR 12): a Writing document tied to this protocol version, with headings by
 * specific objective or by theme, written with Writing's editor, citations and AI help.
 */
export function LiteratureReviewCard({ studyId, versionId, readOnly, review }: { studyId: string; versionId: string; readOnly: boolean; review: LiteratureReviewLink | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<"objective" | "theme">("objective");
  const [themes, setThemes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true); setError(null);
    const r = await startLiteratureReview(studyId, versionId, mode, themes.split("\n"));
    if (r.error || !r.id) { setBusy(false); setError(r.error ?? "Could not start the literature review."); return; }
    router.push(`/studies/${studyId}/writing/${r.id}`);
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <span className="font-medium text-navy">Literature review (chapter two)</span>
      <Hint label="How this works">
        <p>Chapter two is written in Writing, with its citations, styles, version history and AI help. It cites only papers in this project&apos;s References.</p>
        <p>Drafting a heading uses that heading, and for an objective heading the objective with its research question and variables, with the papers filed to this project.</p>
      </Hint>
      {review ? (
        <p className="text-navy/80">
          <Link href={`/studies/${studyId}/writing/${review.id}`} className="font-medium text-cobalt underline">Open {review.title}</Link>
          {review.words > 0 ? ` (${review.words.toLocaleString("en-GB")} words)` : ""}
        </p>
      ) : readOnly ? (
        <p className="text-navy/65">This version has no literature review.</p>
      ) : (
        <>
          <fieldset className="flex flex-wrap gap-4 text-navy/85">
            <legend className="sr-only">Organise the review</legend>
            <label className="flex items-center gap-1.5"><input type="radio" name="review-mode" checked={mode === "objective"} onChange={() => setMode("objective")} />A heading per specific objective</label>
            <label className="flex items-center gap-1.5"><input type="radio" name="review-mode" checked={mode === "theme"} onChange={() => setMode("theme")} />Headings by theme</label>
          </fieldset>
          {mode === "theme" && (
            <textarea value={themes} onChange={(e) => setThemes(e.target.value)} rows={3} className={control}
              aria-label="Themes, one per line" placeholder="One theme per line. You can add more headings later." />
          )}
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
          <button type="button" onClick={() => void start()} disabled={busy} className="self-start rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            {busy ? "Starting..." : "Start chapter two"}
          </button>
        </>
      )}
    </div>
  );
}

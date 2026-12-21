import Link from "next/link";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { TraceObjective } from "@/lib/consistency/trace";

/** Each objective's chain from research question to analysis, one card per objective, gaps in amber (PR 24). */
export function TraceView({ studyId, trace, unlinked }: { studyId: string; trace: TraceObjective[]; unlinked: string[] }) {
  if (!trace.length) return <p className="mt-2 text-sm text-navy/65">Add objectives to the protocol to see how each is carried through.</p>;
  return (
    <div className="mt-2 flex flex-col gap-3">
      {trace.map((o) => (
        <article key={o.ref} className="rounded-md border border-line bg-white p-3 text-sm">
          <header className="flex items-start gap-2">
            {o.gaps.length || o.variables.some((v) => v.gaps.length) ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />}
            <div className="min-w-0">
              <p className="font-medium text-navy">{o.label}: {o.description}</p>
              {o.question && <p className="text-xs text-navy/65">Question: {o.question}</p>}
              {o.gaps.length > 0 && <p className="text-xs text-amber-800">Missing: {o.gaps.join("; ")}</p>}
            </div>
          </header>
          {o.variables.length > 0 && (
            <ul className="mt-2 divide-y divide-line rounded border border-line">
              {o.variables.map((v) => (
                <li key={v.slug} className="px-2 py-1.5 text-xs">
                  <span className="font-medium text-navy">{v.name}</span>
                  <span className="text-navy/65">
                    {v.questions.length > 0 && <> · asked in {v.questions.join(", ")}</>}
                    {v.column && <> · column <Link href={`/studies/${studyId}/data/${v.column.datasetId}`} className="font-mono text-cobalt underline">{v.column.column}</Link> in {v.column.dataset}</>}
                  </span>
                  {v.gaps.length > 0 && <span className="block text-amber-800">{v.gaps.join("; ")}</span>}
                </li>
              ))}
            </ul>
          )}
          {(o.planned.length > 0 || o.analyses.length > 0) && (
            <p className="mt-2 text-xs text-navy/70">
              {o.planned.length > 0 && <>Planned: {o.planned.join("; ")}. </>}
              {o.analyses.length > 0 && <>Saved: {o.analyses.map((a, i) => <span key={a.id}>{i > 0 && ", "}<Link href={`/studies/${studyId}/data/${a.datasetId}`} className="text-cobalt underline">{a.title}</Link></span>)}.</>}
            </p>
          )}
        </article>
      ))}
      {unlinked.length > 0 && <p className="text-xs text-navy/65">Not linked to any objective: {unlinked.slice(0, 12).join(", ")}{unlinked.length > 12 ? ` and ${unlinked.length - 12} more` : ""}. Link them in the protocol&apos;s variables.</p>}
    </div>
  );
}

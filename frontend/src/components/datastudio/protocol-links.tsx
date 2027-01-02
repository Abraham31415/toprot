"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import type { Definition } from "@/lib/protocol/front-matter";
import { Hint } from "@/components/ds/hint";
import { saveVariableMapping } from "@/app/studies/[id]/data/actions";
import type { ProtocolVar } from "@/lib/datastudio/protocol-vars";

const ROLE_ORDER = ["outcome", "exposure", "covariate", "identifier", "other"];
const ROLE_LABEL: Record<string, string> = { outcome: "Outcome", exposure: "Exposure", covariate: "Covariate", identifier: "Identifier", other: "Other" };

export type ProtocolVarsProp = { vars: ProtocolVar[]; links: { slug: string; column: string }[]; elsewhere: Record<string, string>; /** The protocol's operational definitions. */ definitions?: Definition[] };

/**
 * The protocol's variables beside this dataset's columns: what each column measures (its protocol name, role and definition) and
 * which are not linked yet. Editors link or unlink here; a variable linked to another dataset moves to this one when picked.
 */
export function ProtocolLinks({ studyId, datasetId, columns, protocol, canWrite, onChange }: {
  studyId: string; datasetId: string; columns: string[]; protocol: ProtocolVarsProp; canWrite: boolean;
  onChange: (links: { slug: string; column: string }[]) => void;
}) {
  const [links, setLinks] = useState(protocol.links);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!protocol.vars.length) return null;
  const cols = new Set(columns);
  const colOf = new Map(links.map((l) => [l.slug, l.column]));
  const linkedHere = protocol.vars.filter((v) => cols.has(colOf.get(v.slug) ?? "")).length;
  const unlinkedCols = columns.filter((c) => !links.some((l) => l.column === c));
  const sorted = [...protocol.vars].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));

  async function set(slug: string, column: string) {
    setBusy(slug); setError(null);
    const r = await saveVariableMapping(studyId, slug, column ? datasetId : null, column || null);
    setBusy(null);
    if (!r.ok) { setError(r.error); return; }
    const next = [...links.filter((l) => l.slug !== slug), ...(column ? [{ slug, column }] : [])];
    setLinks(next); onChange(next);
  }

  return (
    <details className="rounded-control border border-line bg-canvas p-3" open={linkedHere < protocol.vars.length}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-semibold text-ink">
        <Link2 className="h-4 w-4 text-primary" aria-hidden="true" />Protocol variables
        <span className="type-caption font-normal">{linkedHere} of {protocol.vars.length} linked to this dataset</span>
      </summary>
      <Hint className="mt-2">
        <p>Each protocol variable can be linked to one column. Analyses fill in the outcome, exposures and covariates from these links, and renaming a column keeps its link.</p>
        {unlinkedCols.length > 0 && <p>Columns with no protocol variable: {unlinkedCols.slice(0, 20).join(", ")}{unlinkedCols.length > 20 ? ` and ${unlinkedCols.length - 20} more` : ""}.</p>}
      </Hint>
      {error && <p role="alert" className="mt-2 text-sm text-danger-ink">{error}</p>}
      <ul className="mt-2 divide-y divide-line rounded-control border border-line bg-surface">
        {sorted.map((v) => {
          const col = colOf.get(v.slug);
          const here = !!col && cols.has(col);
          const other = !here && protocol.elsewhere[v.slug] && !links.some((l) => l.slug === v.slug) ? protocol.elsewhere[v.slug] : null;
          return (
            <li key={v.slug} className="flex flex-wrap items-start gap-2 px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="text-ink">{v.name}{v.unit ? <span className="text-ink-muted"> ({v.unit})</span> : null}
                  <span className="ml-2 rounded-full bg-surface-soft px-2 py-0.5 text-xs text-ink-soft">{ROLE_LABEL[v.role] ?? v.role}</span></p>
                {v.description && <p className="type-caption line-clamp-2">{v.description}</p>}
                {other && <p className="type-caption">Linked to a column in {other}</p>}
                {col && !here && !other && <p className="type-caption text-danger-ink">Its column {col} is not in this version.</p>}
              </div>
              <select aria-label={`Column for ${v.name}`} value={here ? col : ""} disabled={!canWrite || busy === v.slug} onChange={(e) => void set(v.slug, e.target.value)}
                className="w-full rounded-control border border-line-strong bg-surface px-2 py-1.5 text-sm sm:w-48">
                <option value="">{other ? "Not in this dataset" : "Not linked"}</option>
                {columns.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

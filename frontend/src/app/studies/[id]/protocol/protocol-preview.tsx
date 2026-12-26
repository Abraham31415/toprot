"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import type { Doc, DocNode, Mark } from "@/lib/writing/doc";
import { citedOrder, previewParts, protocolGaps, type BuilderStep } from "@/lib/protocol/preview";
import type { ProtocolCompletion } from "@/lib/protocol/completion";
import { sectionLabelFor } from "@/lib/protocol/quality";
import { Hint } from "@/components/ds/hint";
import { frameworkSvg, type Framework } from "@/lib/protocol/framework";
import { previewProtocolDocument } from "./document-actions";
import { useBuildProtocol, type ProtocolDocumentLink } from "./sections/protocol-document-card";

/** How long after the last change the preview asks again: after the section's own autosave (1.5 seconds) has had time to finish. */
const REFRESH_AFTER_MS = 3000;

/**
 * The live protocol preview beside the builder: the document Build would make from what is saved now, filling in as sections are
 * written, with empty parts marked "To fill". Each heading opens the step where its text is written, and the build button works at
 * any point, with what is still missing listed above it.
 */
export function ProtocolPreview({
  studyId,
  versionId,
  readOnly,
  protocolDocument,
  completion,
  studyDesign,
  steps,
  references,
  showBuild = true,
  changeKey,
  onNavigate,
}: {
  studyId: string;
  versionId: string;
  readOnly: boolean;
  protocolDocument: ProtocolDocumentLink | null;
  completion: ProtocolCompletion;
  studyDesign: string;
  /** The steps this design shows; a heading whose step is hidden is shown but does not open anything. */
  steps: BuilderStep[];
  references: { id: string; label: string }[];
  /** Off on the protocol document step, whose own card has the build button. */
  showBuild?: boolean;
  /** Changes whenever something in the builder changes, so the preview asks again a little later. */
  changeKey: unknown;
  onNavigate: (step: BuilderStep) => void;
}) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [framework, setFramework] = useState<Framework | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const asked = useRef(0);

  const load = async () => {
    const n = ++asked.current;
    setLoading(true);
    const r = await previewProtocolDocument(studyId, versionId).catch(() => ({ doc: undefined, error: "The preview could not be loaded." }));
    // A slower earlier answer never replaces a newer one.
    if (n !== asked.current) return;
    setLoading(false);
    if (r.doc) { setDoc(r.doc); setFramework("framework" in r ? r.framework ?? null : null); setError(null); } else setError(r.error ?? "The preview could not be loaded.");
  };

  // First load at once; after that, a little after the last change.
  const first = useRef(true);
  useEffect(() => {
    const t = setTimeout(() => void load(), first.current ? 0 : REFRESH_AFTER_MS);
    first.current = false;
    return () => clearTimeout(t);
    // load only reads the ids, which do not change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeKey]);

  const parts = useMemo(() => (doc ? previewParts(doc) : []), [doc]);
  // The framework as a picture: a data address of the SVG, so nothing in it can run.
  const frameworkSrc = useMemo(() => (framework ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(frameworkSvg(framework))}` : null), [framework]);
  const cited = useMemo(() => (doc ? citedOrder(doc) : []), [doc]);
  const gaps = protocolGaps(completion);
  const toFill = parts.filter((p) => p.toFill).length;
  const labelOf = new Map(references.map((r) => [r.id, r.label]));
  const stepOk = new Set(steps);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Your protocol</h3>
        <button
          type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh the preview"
          className="rounded-md p-1 text-navy/55 hover:bg-navy/5 hover:text-cobalt disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      </div>

      {showBuild && <BuildBox studyId={studyId} versionId={versionId} readOnly={readOnly} protocolDocument={protocolDocument} />}

      {gaps.length > 0 && (
        <details className="text-xs text-navy/75">
          <summary className="cursor-pointer font-medium text-navy/80">
            Still to fill in {gaps.length} {gaps.length === 1 ? "section" : "sections"}
          </summary>
          <ul className="mt-1 flex flex-col gap-1">
            {gaps.map((g) => (
              <li key={g.key}>
                <button type="button" onClick={() => onNavigate(g.key)} className="text-left text-cobalt hover:underline">
                  {sectionLabelFor(g.key, studyDesign)}
                </button>
                <span className="text-navy/65">: {g.missing.join(", ")}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      {!doc && !error && <p className="text-xs text-navy/60">Loading the preview...</p>}
      {doc && (
        <>
          <p className="text-xs text-navy/65">{toFill === 0 ? "Every part has text." : `${toFill} ${toFill === 1 ? "part" : "parts"} to fill`}</p>
          <article
            aria-label="Protocol preview"
            className="max-h-[65vh] overflow-y-auto break-words rounded-lg border border-line bg-paper/60 px-3 py-2 text-[13px] leading-relaxed text-navy/90"
          >
            {parts.map((p) => {
              const Tag = p.level <= 1 ? "h4" : "h5";
              const canOpen = stepOk.has(p.step);
              return (
                <section key={p.index} className={p.level <= 1 ? "mt-3 first:mt-0" : "mt-2"}>
                  <Tag className={p.level <= 1 ? "text-sm font-semibold text-navy" : "text-[13px] font-semibold text-navy/90"}>
                    {canOpen ? (
                      <button type="button" onClick={() => onNavigate(p.step)} className="text-left hover:text-cobalt hover:underline">
                        {p.title}
                      </button>
                    ) : p.title}
                  </Tag>
                  {p.toFill && <p className="text-xs italic text-navy/50">To fill</p>}
                  {p.title.toLowerCase() === "references" && cited.length > 0 && (
                    <ol className="list-decimal pl-5">
                      {cited.map((id) => <li key={id}>{labelOf.get(id) ?? "A reference no longer in the project"}</li>)}
                    </ol>
                  )}
                  {p.body.map((n, i) => <Node key={i} node={n} cited={cited} />)}
                  {frameworkSrc && p.title.toLowerCase() === "conceptual framework" && (
                    // eslint-disable-next-line @next/next/no-img-element -- a data address drawn here, not a file to optimise
                    <img src={frameworkSrc} alt="Conceptual framework diagram" className="mt-2 w-full rounded border border-line bg-white" />
                  )}
                </section>
              );
            })}
          </article>
          <Hint compact label="About the preview">
            <p>This is the document Build makes from what is saved now. It fills in as you write each section.</p>
            <p>Tap a heading to open the section where its text is written.</p>
          </Hint>
        </>
      )}
    </div>
  );
}

/** Build my protocol document, from any step; or the link to the one already built. */
function BuildBox({ studyId, versionId, readOnly, protocolDocument }: { studyId: string; versionId: string; readOnly: boolean; protocolDocument: ProtocolDocumentLink | null }) {
  const { build, busy, error } = useBuildProtocol(studyId, versionId);
  if (protocolDocument) {
    return (
      <Link href={`/studies/${studyId}/writing/${protocolDocument.id}`} className="self-start text-sm font-medium text-cobalt underline">
        Open protocol document
      </Link>
    );
  }
  if (readOnly) return null;
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button" onClick={() => void build()} disabled={busy}
        className="self-start rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
      >
        {busy ? "Building..." : "Build my protocol document"}
      </button>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

function Node({ node, cited }: { node: DocNode; cited: string[] }): ReactNode {
  const kids = (node.content ?? []).map((c, i) => <Node key={i} node={c} cited={cited} />);
  switch (node.type) {
    case "protocolBlock":
    case "blockquote":
      return <>{kids}</>;
    case "paragraph":
      return <p className="mt-1">{kids}</p>;
    case "heading":
      return <p className="mt-2 font-semibold">{kids}</p>;
    case "bulletList":
      return <ul className="mt-1 list-disc pl-5">{kids}</ul>;
    case "orderedList":
      return <ol className="mt-1 list-decimal pl-5">{kids}</ol>;
    case "listItem":
      return <li>{kids}</li>;
    case "table":
      return (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full border-collapse text-xs"><tbody>{kids}</tbody></table>
        </div>
      );
    case "tableRow":
      return <tr>{kids}</tr>;
    case "tableHeader":
      return <th className="border border-line px-1 py-0.5 text-left font-semibold">{kids}</th>;
    case "tableCell":
      return <td className="border border-line px-1 py-0.5 align-top">{kids}</td>;
    case "hardBreak":
      return <br />;
    case "figure": {
      const caption = String(node.attrs?.caption ?? "").trim();
      return <p className="mt-1 italic text-navy/60">[Figure{caption ? `: ${caption}` : ""}]</p>;
    }
    case "citation": {
      const nums = ((node.attrs?.items as { id?: string }[] | undefined) ?? []).map((it) => cited.indexOf(it.id ?? "") + 1).filter((n) => n > 0);
      return nums.length ? <span className="text-navy/70">[{nums.join(", ")}]</span> : null;
    }
    case "text":
      return <Marked text={node.text ?? ""} marks={node.marks} />;
    default:
      return kids.length ? <Fragment>{kids}</Fragment> : null;
  }
}

function Marked({ text, marks }: { text: string; marks?: Mark[] }) {
  let out: ReactNode = text;
  for (const m of marks ?? []) {
    if (m.type === "bold") out = <strong>{out}</strong>;
    else if (m.type === "italic") out = <em>{out}</em>;
    else if (m.type === "underline") out = <u>{out}</u>;
    else if (m.type === "superscript") out = <sup>{out}</sup>;
    else if (m.type === "subscript") out = <sub>{out}</sub>;
  }
  return <>{out}</>;
}

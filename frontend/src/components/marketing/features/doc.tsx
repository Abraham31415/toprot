import type { ReactNode } from "react";
import type { DocNode } from "@/lib/writing/doc";
import { MARGINS, titleLines, type Layout, type TitlePage } from "@/lib/writing/layout";
import { blockLabel } from "@/lib/writing/protocol-blocks";

// Draws a document of the app (lib/writing/doc.ts) on the feature pages, set as the app sets it when it is exported. Every size is in em,
// so the same text serves as a page to read and as a small whole page.

const MARKS: Record<string, string> = { bold: "font-bold", italic: "italic", underline: "underline", insertion: "tc-ins", deletion: "tc-del", comment: "border-b-2 border-[#f59e0b] bg-[#fef3c7]" };
const HEADING = ["", "text-[1.32em] font-bold leading-[1.3] mt-[1em]", "text-[1.12em] font-bold leading-[1.35] mt-[0.95em]", "font-bold italic mt-[0.85em]", "italic mt-[0.85em]"];
const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");

function inline(nodes: DocNode[] | undefined): ReactNode {
  return (nodes ?? []).map((n, i) => {
    if (n.type === "citation") return <span key={i} data-cite="" className="text-primary" dangerouslySetInnerHTML={{ __html: String(n.attrs?.label ?? "") }} />;
    if (n.type === "hardBreak") return <br key={i} />;
    const look = (n.marks ?? []).map((m) => MARKS[m.type]).filter(Boolean).join(" ");
    return look ? <span key={i} className={look}>{n.text}</span> : n.text;
  });
}

function Block({ node, linked }: { node: DocNode; linked: boolean }) {
  const kids = (cls: string) => <div className={cls}>{(node.content ?? []).map((n, i) => <Block key={i} node={n} linked={linked} />)}</div>;
  switch (node.type) {
    case "heading": return <p className={`first:mt-0 ${HEADING[Number(node.attrs?.level ?? 2)]}`}>{inline(node.content)}</p>;
    case "paragraph": return plain(node) || node.content?.length ? <p className="mt-[0.5em] first:mt-0">{inline(node.content)}</p> : null;
    case "bulletList": return <ul className="mt-[0.4em] list-disc pl-[1.5em]">{(node.content ?? []).map((n, i) => <li key={i} className="mt-[0.15em]">{(n.content ?? []).map((c) => inline(c.content))}</li>)}</ul>;
    case "orderedList": return <ol className="mt-[0.4em] list-decimal pl-[1.5em]">{(node.content ?? []).map((n, i) => <li key={i} className="mt-[0.15em]">{(n.content ?? []).map((c) => inline(c.content))}</li>)}</ol>;
    case "table": return (
      <table className="mt-[0.5em] w-full border-collapse text-left text-[0.88em] leading-[1.35]">
        <tbody>
          {(node.content ?? []).map((r, i) => (
            <tr key={i}>{(r.content ?? []).map((c, k) => (
              <td key={k} colSpan={Number(c.attrs?.colspan ?? 1)} className={`border-[length:max(0.5px,0.06em)] border-[#9ca3af] px-[0.45em] py-[0.25em] align-top ${c.type === "tableHeader" ? "bg-[#eef2f7] font-bold" : ""}`}>{(c.content ?? []).map((p) => inline(p.content))}</td>
            ))}</tr>
          ))}
        </tbody>
      </table>
    );
    // Text that came from the protocol. In the editor it carries a line saying so; in the exported file it is ordinary text.
    case "protocolBlock": return linked ? (
      <div className="mt-[0.6em] rounded-[0.3em] bg-soft/60 px-[0.7em] pb-[0.7em] pt-[0.4em] first:mt-0">
        <p className="mb-[0.3em] flex items-center justify-between gap-2 font-sans text-xs leading-5 text-ink-muted"><span>From protocol: <span className="font-medium text-ink-soft">{blockLabel(String(node.attrs?.field))}</span>, version {String(node.attrs?.version)}</span><span className="rounded border border-line-strong bg-surface px-1.5">Unlink</span></p>
        {kids("")}
      </div>
    ) : kids("mt-[0.5em] first:mt-0");
    case "drawing": return <div className="mt-[0.8em]" dangerouslySetInnerHTML={{ __html: String(node.attrs?.svg) }} />;
    default: return null;
  }
}

/** A document's blocks. `linked` keeps the editor's line on text that came from the protocol. */
export const DocText = ({ nodes, linked = false }: { nodes: DocNode[]; linked?: boolean }) => <>{nodes.map((n, i) => <Block key={i} node={n} linked={linked} />)}</>;

/** A reference list as the citation engine wrote it: a hanging indent, or the numbers of a numbered style in front. */
export function References({ entries }: { entries: string[] }) {
  return (
    <div className="mt-[0.5em] space-y-[0.35em]">
      {entries.map((html, i) => <div key={i} className="break-words pl-[1.7em] -indent-[1.7em] [&_.csl-entry]:inline [&_.csl-left-margin]:mr-[0.2em] [&_.csl-left-margin]:inline-block [&_.csl-left-margin]:min-w-[1.5em] [&_.csl-left-margin]:indent-0 [&_.csl-right-inline]:inline" dangerouslySetInnerHTML={{ __html: html }} />)}
    </div>
  );
}

const cm = (x: number) => `${(x / 21) * 100}cqw`;
/** The app's own margins (lib/writing/layout.ts), in centimetres. */
export const marginsOf = (kind: Layout["margins"]) => { const m = MARGINS[kind], to = (twips: number) => Math.round((twips / 567) * 100) / 100; return { top: to(m.top), right: to(m.right), bottom: to(m.bottom), left: to(m.left) }; };

/** A whole A4 page to scale: 12 point type, one and a half lines, on a page 21 cm wide, however small it is drawn. */
export function A4({ margins = "default", className = "", children }: { margins?: Layout["margins"]; className?: string; children: ReactNode }) {
  const m = marginsOf(margins);
  return (
    <div className={`@container aspect-[210/297] min-w-0 overflow-hidden rounded-[3px] bg-surface text-left text-ink ${className}`}>
      <div className="h-full" style={{ fontFamily: '"Times New Roman", Times, serif', fontSize: "2.016cqw", lineHeight: 1.5, padding: `${cm(m.top)} ${cm(m.right)} 0 ${cm(m.left)}` }}>{children}</div>
    </div>
  );
}

/** A title page as the Word file sets it (lib/writing/docx.ts): the title at 18 points, the author at 14, and the same order and spaces. */
export function TitlePageText({ title, page }: { title: string; page: TitlePage }) {
  const line = (t: string, { size = 1, bold = false, before = 0 } = {}) => <p key={t} className={`text-balance text-center leading-[1.4] ${bold ? "font-bold" : ""}`} style={{ fontSize: `${size}em`, marginTop: `${(before + 0.83) / size}em` }}>{t}</p>;
  return (
    <>
      {line(title, { size: 1.5, bold: true, before: 10 })}
      {page.author && line(page.author, { size: 1.17, bold: true, before: 2.5 })}
      {page.statement && line(page.statement, { before: 5 })}
      {titleLines(page.supervisors).map((l, i) => line(l, { bold: i === 0, before: i === 0 ? 2.5 : 0 }))}
      {titleLines(page.institution).map((l, i) => line(l, { bold: true, before: i === 0 ? 5 : 0 }))}
      {page.date && line(page.date, { before: 0.83 })}
    </>
  );
}

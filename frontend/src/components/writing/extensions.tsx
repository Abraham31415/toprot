"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { Extension, InputRule, Node, mergeAttributes, type Editor } from "@tiptap/core";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";
import Superscript from "@tiptap/extension-superscript";
import Subscript from "@tiptap/extension-subscript";
import Placeholder from "@tiptap/extension-placeholder";
import { ImageOff, Link2Off } from "lucide-react";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { CitationRef } from "@/lib/writing/doc";
import { blockLabel, contentText, textHash, type ProtocolBlockId } from "@/lib/writing/protocol-blocks";
import type { DocNode } from "@/lib/writing/doc";
import { AiLabel } from "@/components/ai/ai-label";
import { signedFigureUrl } from "./figure-url";
import { CommentHighlights } from "./comment-highlights";
import { GhostText } from "./ghost-text";
import { Deletion, Insertion, TrackChanges } from "./track-changes";

// What the editor needs to draw a citation: the formatted text, and a plain fallback while a style is loading.
export type CitationContext = {
  labels: string[];
  kind: "in-text" | "note";
  fallback: Record<string, string>;
  onEdit: (pos: number) => void;
};
export const CitationCtx = createContext<CitationContext>({ labels: [], kind: "in-text", fallback: {}, onEdit: () => {} });

/**
 * The place of the citation at `pos` among all citations in the document, counted from 0 in document order, which is the order
 * citeproc formats them in (see collectCitations). -1 if there is no citation at `pos`. Counting stops at the citation itself, so
 * citations after it in the same paragraph are not counted.
 */
export function citationIndexAt(doc: PMNode, pos: number): number {
  let n = 0, found = -1;
  doc.descendants((node, p) => {
    if (found >= 0) return false;
    if (node.type.name === "citation") {
      if (p === pos) { found = n; return false; }
      n++;
    }
    return true;
  });
  return found;
}

function CitationView(props: ReactNodeViewProps) {
  const ctx = useContext(CitationCtx);
  const items = (props.node.attrs.items as CitationRef[]) ?? [];
  const pos = props.getPos();
  const idx = pos === undefined ? -1 : citationIndexAt(props.editor.state.doc, pos);
  const label = idx >= 0 ? ctx.labels[idx] : "";
  const fallback = items.map((i) => ctx.fallback[i.id] ?? "?").join("; ");
  return (
    <NodeViewWrapper as="span" className="inline">
      {/* A span, not a button: a button is drawn as a block that wraps whole and centres its text, so a long citation looked like a
          centred paragraph of its own. A span flows with the sentence it belongs to. */}
      <span
        role="button"
        tabIndex={0}
        data-citation=""
        contentEditable={false}
        onClick={() => { const p = props.getPos(); if (p !== undefined) ctx.onEdit(p); }}
        onKeyDown={(e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); const p = props.getPos(); if (p !== undefined) ctx.onEdit(p); }}
        className={`inline cursor-pointer rounded px-0.5 text-cobalt [box-decoration-break:clone] hover:bg-soft focus:outline-2 focus:outline-cobalt ${props.selected ? "bg-soft" : ""}`}
        title="Edit this citation"
      >
        {ctx.kind === "note" && label ? <sup>{idx + 1}</sup> : label ? <span dangerouslySetInnerHTML={{ __html: label }} /> : <span className="opacity-70">({fallback})</span>}
      </span>
    </NodeViewWrapper>
  );
}

export const Citation = Node.create({
  name: "citation",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      items: {
        default: [] as CitationRef[],
        parseHTML: (el) => { try { return JSON.parse(el.getAttribute("data-items") ?? "[]"); } catch { return []; } },
        renderHTML: (attrs) => ({ "data-items": JSON.stringify(attrs.items) }),
      },
    };
  },
  parseHTML() { return [{ tag: "span[data-citation-node]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", mergeAttributes({ "data-citation-node": "" }, HTMLAttributes), "[citation]"]; },
  addNodeView() { return ReactNodeViewRenderer(CitationView, { as: "span" }); },
});

function FigureView(props: ReactNodeViewProps) {
  const { path, alt, caption, width, height, linkedChart, chartVersion, linkLost, linkedReview } = props.node.attrs as { path: string; alt: string; caption: string; width: number; height: number; linkedChart?: string | null; chartVersion?: number; linkLost?: boolean; linkedReview?: string | null };
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    signedFigureUrl(path).then((u) => { if (!live) return; if (u) setUrl(u); else setFailed(true); });
    return () => { live = false; };
  }, [path]);
  const editable = props.editor.isEditable;
  return (
    <NodeViewWrapper className={`my-4 rounded-md border p-3 ${props.selected ? "border-cobalt" : "border-line"}`} data-figure="">
      <div contentEditable={false} className="flex flex-col items-center gap-2">
        {linkedChart && (
          <p className={`self-start font-sans text-xs ${linkLost ? "text-amber-800" : "text-navy/60"}`}>
            {linkLost ? "Was linked to a Data Studio chart that no longer exists" : `Linked to a Data Studio chart${chartVersion ? `, dataset version ${chartVersion}` : ""}`}
          </p>
        )}
        {linkedReview && <p className="self-start font-sans text-xs text-navy/60">Linked to the review</p>}
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={alt} width={width} height={height} className="max-h-96 w-auto max-w-full object-contain" onError={() => setFailed(true)} />
        ) : (
          <div className="flex h-24 w-full items-center justify-center gap-2 text-sm text-navy/60">{failed ? <><ImageOff className="h-4 w-4" aria-hidden="true" /> Image not available</> : "Loading image..."}</div>
        )}
        {editable ? (
          <>
            <label className="sr-only" htmlFor={`cap-${path}`}>Figure caption</label>
            <input id={`cap-${path}`} className="w-full rounded border border-navy/25 px-2 py-1 text-sm text-navy" placeholder="Figure caption" maxLength={1000} value={caption}
              onChange={(e) => props.updateAttributes({ caption: e.target.value })} />
            <label className="sr-only" htmlFor={`alt-${path}`}>Alternative text</label>
            <input id={`alt-${path}`} className="w-full rounded border border-navy/25 px-2 py-1 text-xs text-navy" placeholder="Alternative text for screen readers (describe the image)" maxLength={300} value={alt}
              onChange={(e) => props.updateAttributes({ alt: e.target.value })} />
          </>
        ) : caption ? <p className="w-full text-sm text-navy">{caption}</p> : null}
      </div>
    </NodeViewWrapper>
  );
}

export const Figure = Node.create({
  name: "figure",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { path: { default: "" }, alt: { default: "" }, caption: { default: "" }, width: { default: 600 }, height: { default: 400 }, linkedChart: { default: null }, chartVersion: { default: 0 }, linkLost: { default: false }, linkedReview: { default: null } };
  },
  parseHTML() { return [{ tag: "figure[data-figure-node]" }]; },
  renderHTML({ HTMLAttributes }) { return ["figure", mergeAttributes({ "data-figure-node": "" }, HTMLAttributes)]; },
  addNodeView() { return ReactNodeViewRenderer(FigureView); },
});

function ProtocolBlockView(props: ReactNodeViewProps) {
  const { field, version, hash } = props.node.attrs as { field: ProtocolBlockId; version: number; hash: string };
  // Edited here since it was placed or last updated: its text no longer matches what the protocol produced.
  const edited = textHash(contentText((props.node.toJSON().content ?? []) as DocNode[])) !== hash;
  const editable = props.editor.isEditable;
  const unlink = () => {
    const pos = props.getPos();
    if (pos === undefined) return;
    props.editor.chain().focus().command(({ tr }) => {
      const node = tr.doc.nodeAt(pos);
      if (!node) return false;
      tr.replaceWith(pos, pos + node.nodeSize, node.content);
      return true;
    }).run();
  };
  return (
    <NodeViewWrapper className={`my-3 rounded-md bg-soft/30 px-3 py-1 ${props.selected ? "ring-1 ring-cobalt/40" : ""}`} data-protocol-block="">
      <div contentEditable={false} className="flex flex-wrap items-center gap-2 font-sans text-xs text-navy/65 select-none">
        <span>From protocol: <span className="font-medium text-navy/80">{blockLabel(field)}</span>, version {version}{edited ? " (edited here)" : ""}</span>
        {editable && <button type="button" onClick={unlink} className="ml-auto inline-flex items-center gap-1 rounded border border-navy/20 bg-white px-1.5 py-0.5 hover:border-cobalt hover:text-cobalt" title="Turn this into ordinary text that Update from protocol will not change"><Link2Off className="h-3 w-3" aria-hidden="true" /> Unlink</button>}
      </div>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

export const ProtocolBlock = Node.create({
  name: "protocolBlock",
  group: "block",
  content: "(paragraph|bulletList|orderedList|table)+",
  defining: true,
  isolating: true,
  addAttributes() {
    return {
      field: { default: "methods_paragraph", parseHTML: (el) => el.getAttribute("data-field"), renderHTML: (a) => ({ "data-field": a.field }) },
      version: { default: 1, parseHTML: (el) => Number(el.getAttribute("data-version") ?? 1), renderHTML: (a) => ({ "data-version": String(a.version) }) },
      hash: { default: "00000000", parseHTML: (el) => el.getAttribute("data-hash") ?? "00000000", renderHTML: (a) => ({ "data-hash": a.hash }) },
    };
  },
  parseHTML() { return [{ tag: "div[data-protocol-block-node]" }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes({ "data-protocol-block-node": "" }, HTMLAttributes), 0]; },
  addNodeView() { return ReactNodeViewRenderer(ProtocolBlockView); },
});

// What an AI draft block needs from the editor around it: who may accept it, and how to fix its numbers.
export type AiDraftContext = { onFixNumbers?: (pos: number) => void; fixing?: number | null };
export const AiDraftCtx = createContext<AiDraftContext>({});

function AiDraftView(props: ReactNodeViewProps) {
  const ctx = useContext(AiDraftCtx);
  const { untraced, outdated } = props.node.attrs as { untraced: string[]; outdated?: boolean };
  const editable = props.editor.isEditable;
  const at = () => props.getPos();
  // Accept: the text becomes ordinary text, yours, which nothing updates. Remove: the draft goes.
  const accept = () => {
    const pos = at();
    if (pos === undefined) return;
    props.editor.chain().focus().command(({ tr }) => { const n = tr.doc.nodeAt(pos); if (!n) return false; tr.replaceWith(pos, pos + n.nodeSize, n.content); return true; }).run();
  };
  const remove = () => {
    const pos = at();
    if (pos === undefined) return;
    props.editor.chain().focus().command(({ tr }) => { const n = tr.doc.nodeAt(pos); if (!n) return false; tr.delete(pos, pos + n.nodeSize); return true; }).run();
  };
  const pos = at();
  return (
    <NodeViewWrapper className={`my-3 rounded-md border-2 border-dashed border-cobalt/30 px-3 py-1.5 ${props.selected ? "ring-1 ring-cobalt/40" : ""}`} data-ai-draft="">
      <div contentEditable={false} className="flex flex-wrap items-center gap-2 font-sans text-xs text-navy/70 select-none">
        <AiLabel />
        {editable && (
          <span className="ml-auto flex gap-1.5">
            <button type="button" onClick={accept} className="rounded border border-cobalt bg-white px-2 py-0.5 font-medium text-cobalt-dark hover:bg-soft">Accept</button>
            <button type="button" onClick={remove} className="rounded border border-navy/20 bg-white px-2 py-0.5 text-navy hover:border-cobalt">Remove</button>
          </span>
        )}
        {untraced?.length > 0 && (
          <p className="basis-full text-amber-800">
            Not found in the results: {untraced.join(", ")}.
            {editable && ctx.onFixNumbers && pos !== undefined && <> <button type="button" disabled={ctx.fixing === pos} onClick={() => ctx.onFixNumbers!(pos)} className="underline disabled:opacity-60">{ctx.fixing === pos ? "Fixing..." : "Fix the numbers"}</button></>}
          </p>
        )}
        {outdated && <p className="basis-full text-amber-800">The results changed in Data Studio after this was drafted.</p>}
      </div>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

export const AiDraft = Node.create({
  name: "aiDraft",
  group: "block",
  content: "paragraph+",
  defining: true,
  isolating: true,
  addAttributes() {
    return {
      objective: { default: null, rendered: false },
      analyses: { default: [] as string[], rendered: false },
      untraced: { default: [] as string[], rendered: false },
      outdated: { default: false, rendered: false },
    };
  },
  parseHTML() { return [{ tag: "div[data-ai-draft-node]" }]; },
  renderHTML({ HTMLAttributes }) { return ["div", mergeAttributes({ "data-ai-draft-node": "" }, HTMLAttributes), 0]; },
  addNodeView() { return ReactNodeViewRenderer(AiDraftView); },
});

/**
 * Opens the citation dialog at the cursor:
 * - "@" typed at the start of a paragraph or after a space or "(": the "@" is typed as usual and `at` is its position, so the chosen
 *   citation replaces it, and closing the dialog without choosing leaves the "@" where it was. An "@" inside a word (an email
 *   address) is left alone.
 * - "[@" (removed at once), or Ctrl/Cmd+Shift+C.
 */
export const CitationTrigger = Extension.create<{ onCite: (at?: number) => void }>({
  name: "citationTrigger",
  addOptions() { return { onCite: () => {} }; },
  addKeyboardShortcuts() { return { "Mod-Shift-c": () => { this.options.onCite(); return true; } }; },
  addInputRules() {
    const open = (at?: number) => this.options.onCite(at);
    return [
      new InputRule({ find: /\[@$/, handler: ({ range, chain }) => { chain().deleteRange(range).run(); setTimeout(() => open(), 0); } }),
      // Changes nothing, so the "@" is still typed; the dialog opens once it is in the text.
      new InputRule({ find: /(?<=^|[\s(])@$/, handler: ({ range }) => { const at = range.from; setTimeout(() => open(at), 0); } }),
    ];
  },
});

/** Inserts a citation at the cursor, or in place of the "@" at `at` that opened the dialog if it is still there. */
export function insertCitationAt(editor: Editor, items: CitationRef[], at?: number | null): void {
  const node = { type: "citation", attrs: { items } };
  const { doc } = editor.state;
  if (at != null && at + 1 <= doc.content.size && doc.textBetween(at, at + 1) === "@") editor.chain().focus().insertContentAt({ from: at, to: at + 1 }, node).run();
  else editor.chain().focus().insertContent(node).run();
}

/** The document's own attributes: which Data Studio results were already placed once (lib/writing/results-fill.ts). */
export const DocResults = Extension.create({
  name: "docResults",
  addGlobalAttributes() {
    return [{ types: ["doc"], attributes: { resultsPlaced: { default: [] as string[], rendered: false } } }];
  },
});

export function buildExtensions(placeholder: string, opts: { onSelectThread?: (threadId: string) => void; onCite?: (at?: number) => void; onSuggest?: () => void } = {}) {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false, autolink: false, HTMLAttributes: { rel: "noopener noreferrer nofollow" } } }),
    Superscript,
    Subscript,
    Table.extend({
      // Linked tables (from a saved Data Studio analysis) keep their source in two attributes.
      addAttributes() {
        return {
          ...this.parent?.(),
          linkedAnalysis: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-linked-analysis"), renderHTML: (a: { linkedAnalysis?: string | null }) => (a.linkedAnalysis ? { "data-linked-analysis": a.linkedAnalysis } : {}) },
          linkedTable: { default: null, parseHTML: (el: HTMLElement) => { const v = el.getAttribute("data-linked-table"); return v == null ? null : Number(v); }, renderHTML: (a: { linkedTable?: number | null }) => (a.linkedTable == null ? {} : { "data-linked-table": String(a.linkedTable) }) },
          // The table's text as placed or last updated (an edit here is kept), and whether the result changed after such an edit.
          linkedHash: { default: null, rendered: false },
          linkChanged: { default: false, parseHTML: (el: HTMLElement) => el.hasAttribute("data-link-changed"), renderHTML: (a: { linkChanged?: boolean }) => (a.linkChanged ? { "data-link-changed": "", title: "Changed in Data Studio after you edited this table. Your edits are kept." } : {}) },
          // A review report table (included studies, excluded reports, Summary of findings), refreshed from the review.
          linkedReview: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute("data-linked-review"), renderHTML: (a: { linkedReview?: string | null }) => (a.linkedReview ? { "data-linked-review": a.linkedReview } : {}) },
        };
      },
    }).configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Placeholder.configure({ placeholder }),
    Citation,
    Figure,
    ProtocolBlock,
    AiDraft,
    DocResults,
    CommentHighlights.configure({ onSelect: (id: string) => opts.onSelectThread?.(id) }),
    CitationTrigger.configure({ onCite: (at?: number) => opts.onCite?.(at) }),
    GhostText.configure({ onRequest: () => opts.onSuggest?.() }),
    Insertion,
    Deletion,
    TrackChanges,
  ];
}

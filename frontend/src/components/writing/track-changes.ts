import { Extension, Mark, mergeAttributes } from "@tiptap/core";
import { Fragment, Slice, type MarkType, type Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { ReplaceStep } from "@tiptap/pm/transform";

// Track changes ("Suggest edits"). While it is on, typing is kept as a suggested insertion and deleting keeps the words, struck through,
// as a suggested deletion, each with who made it and when. Anyone who can edit can then accept or reject each change, or all of them.
// The changes are two marks in the document, so they save, load, and go to Word as tracked changes like any other formatting.

export type ChangeAuthor = { id: string; name: string };
export type ChangeKind = "insertion" | "deletion";
export type Change = { kind: ChangeKind; from: number; to: number; by: string | null; name: string; at: string | null; text: string };

/** Transactions with this meta are not tracked (accepting and rejecting, loading a saved version). */
export const SKIP_TRACKING = "trackChangesSkip";
const key = new PluginKey("trackChanges");
const HISTORY = "history$";

const changeAttrs = {
  by: { default: null },
  name: { default: "Someone" },
  at: { default: null },
};
const titleOf = (kind: ChangeKind, a: { name?: string; at?: string | null }) =>
  `${kind === "insertion" ? "Added" : "Deleted"} by ${a.name ?? "someone"}${a.at ? `, ${new Date(a.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}`;

export const Insertion = Mark.create({
  name: "insertion",
  inclusive: false,
  excludes: "",
  addAttributes: () => changeAttrs,
  parseHTML: () => [{ tag: "ins" }],
  renderHTML: ({ HTMLAttributes, mark }) => ["ins", mergeAttributes({ class: "tc-ins", title: titleOf("insertion", mark.attrs) }, { "data-by": HTMLAttributes.by ?? "" }), 0],
});

export const Deletion = Mark.create({
  name: "deletion",
  inclusive: false,
  excludes: "",
  addAttributes: () => changeAttrs,
  parseHTML: () => [{ tag: "del" }],
  renderHTML: ({ HTMLAttributes, mark }) => ["del", mergeAttributes({ class: "tc-del", title: titleOf("deletion", mark.attrs) }, { "data-by": HTMLAttributes.by ?? "" }), 0],
});

export type TrackChangesStorage = { enabled: boolean; author: ChangeAuthor | null };

declare module "@tiptap/core" {
  interface Storage {
    trackChanges: TrackChangesStorage;
  }
}

/**
 * Whether a node carries suggestion marks of its own: text, and inline atoms such as a citation or a line break. A citation added or
 * removed in Suggest edits is a change like any word, so Accept all never leaves an orphan citation behind.
 */
export function isTracked(node: PMNode): boolean {
  return node.isText || (node.isInline && node.isAtom);
}

/** How a change shows in the list of changes: the text itself, or a short name for an inline atom. */
function changeText(node: PMNode): string {
  if (node.isText) return node.text ?? "";
  if (node.type.name === "citation") return "[citation]";
  if (node.type.name === "hardBreak") return " ";
  return `[${node.type.name}]`;
}

/** Removes the text that this author suggested adding: deleting your own suggestion simply takes it away. */
function withoutOwnInsertions(fragment: Fragment, insertion: MarkType, authorId: string): Fragment {
  const out: PMNode[] = [];
  fragment.forEach((node) => {
    if (isTracked(node)) {
      const own = node.marks.some((m) => m.type === insertion && m.attrs.by === authorId);
      if (!own) out.push(node);
      return;
    }
    out.push(node.copy(withoutOwnInsertions(node.content, insertion, authorId)));
  });
  return Fragment.fromArray(out);
}

/** The size of what a deletion would keep: text and inline atoms (a lone citation is worth keeping as a suggested deletion). */
function trackedSize(fragment: Fragment): number {
  let n = 0;
  fragment.descendants((node) => { if (isTracked(node)) n += node.nodeSize; });
  return n;
}

/** Adds a change mark to the text in a range, leaving text that already carries a mark of that kind as it is (its author stays). */
function markRange(tr: Transaction, from: number, to: number, type: MarkType, attrs: Record<string, unknown>): void {
  if (to <= from) return;
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!isTracked(node)) return;
    if (node.marks.some((m) => m.type === type)) return;
    tr.addMark(Math.max(from, pos), Math.min(to, pos + node.nodeSize), type.create(attrs));
  });
}

/** Turns one user transaction into a suggestion: inserted text is marked, deleted text is put back and marked. */
export function trackTransaction(t: Transaction, oldState: EditorState, newState: EditorState, author: ChangeAuthor): Transaction | null {
  const schema = newState.schema;
  const insertion = schema.marks.insertion, deletion = schema.marks.deletion;
  if (!insertion || !deletion) return null;
  const steps = t.steps;
  if (!steps.length || !steps.every((s) => s instanceof ReplaceStep)) return null;
  const attrs = { by: author.id, name: author.name, at: new Date().toISOString() };
  const tr = newState.tr;
  let restoreCursor: number | null = null;
  steps.forEach((step, i) => {
    const { from, to, slice } = step as unknown as { from: number; to: number; slice: Slice };
    const after = t.mapping.slice(i + 1);
    // Where this step's inserted content sits in the document as it is now (after the user's other steps and our own changes).
    const insFrom = tr.mapping.map(after.map(from, -1), -1);
    if (to > from) {
      const removed = t.docs[i].slice(from, to);
      const kept = withoutOwnInsertions(removed.content, insertion, author.id);
      if (trackedSize(kept) > 0) {
        const back = new Slice(kept, removed.openStart, removed.openEnd);
        const before = tr.doc.content.size;
        tr.replace(insFrom, insFrom, back);
        const added = tr.doc.content.size - before;
        markRange(tr, insFrom, insFrom + added, deletion, attrs);
        // Backspace leaves the cursor before the struck-through text; Delete leaves it after.
        if (slice.size === 0 && i === steps.length - 1) {
          const sel = oldState.selection;
          restoreCursor = sel.empty && sel.head === to ? insFrom : insFrom + added;
        }
      }
    }
    if (slice.size > 0) {
      const start = tr.mapping.map(after.map(from, 1), 1);
      const end = tr.mapping.map(after.map(from + slice.size, -1), -1);
      if (end > start) {
        tr.removeMark(start, end, insertion);
        tr.removeMark(start, end, deletion);
        tr.addMark(start, end, insertion.create(attrs));
      }
    }
  });
  if (!tr.docChanged && restoreCursor === null) return null;
  if (restoreCursor !== null) tr.setSelection(TextSelection.create(tr.doc, Math.max(0, Math.min(restoreCursor, tr.doc.content.size))));
  tr.setMeta(SKIP_TRACKING, true);
  return tr;
}

/** Every suggested change in order, neighbouring pieces by the same person joined into one. */
export function listChanges(doc: PMNode): Change[] {
  const out: Change[] = [];
  doc.descendants((node, pos) => {
    if (!isTracked(node)) return;
    const mark = node.marks.find((m) => m.type.name === "deletion") ?? node.marks.find((m) => m.type.name === "insertion");
    if (!mark) return;
    const kind = mark.type.name as ChangeKind;
    const prev = out[out.length - 1];
    if (prev && prev.kind === kind && prev.by === mark.attrs.by && prev.to === pos) { prev.to = pos + node.nodeSize; prev.text += changeText(node); return; }
    out.push({ kind, from: pos, to: pos + node.nodeSize, by: mark.attrs.by ?? null, name: String(mark.attrs.name ?? "Someone"), at: mark.attrs.at ?? null, text: changeText(node) });
  });
  return out;
}

/** Accepts or rejects changes (one, or all when `only` is left out), as one step that Undo reverses. */
export function resolveChanges(state: EditorState, decision: "accept" | "reject", only?: Change): Transaction {
  const tr = state.tr;
  const changes = only ? [only] : listChanges(state.doc);
  const ins = state.schema.marks.insertion, del = state.schema.marks.deletion;
  // From the end backwards, so earlier positions stay valid.
  for (const c of [...changes].sort((a, b) => b.from - a.from)) {
    const keepText = (c.kind === "insertion") === (decision === "accept");
    if (keepText) tr.removeMark(c.from, c.to, c.kind === "insertion" ? ins : del);
    else tr.delete(c.from, c.to);
  }
  tr.setMeta(SKIP_TRACKING, true);
  return tr;
}

export const TrackChanges = Extension.create<Record<string, never>, TrackChangesStorage>({
  name: "trackChanges",
  addStorage: () => ({ enabled: false, author: null }),
  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      new Plugin({
        key,
        appendTransaction(trs, oldState, newState) {
          if (!storage.enabled || !storage.author || trs.length !== 1) return null;
          const t = trs[0];
          if (!t.docChanged || t.getMeta(SKIP_TRACKING) || t.getMeta(HISTORY) || t.getMeta("preventUpdate")) return null;
          return trackTransaction(t, oldState, newState, storage.author);
        },
      }),
    ];
  },
});


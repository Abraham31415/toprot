import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { buildTextIndex, docRange, findAnchor, type Anchor } from "@/lib/writing/anchors";

// Highlights the passages that comment threads point at. Highlights are decorations: they are drawn over the text and never
// stored in the manuscript. They follow edits as you type, and are found again from their quotes whenever the comments reload
// or the text settles.

export type AnchoredThread = { id: string; anchor: Anchor; resolved: boolean };
type State = { threads: AnchoredThread[]; active: string | null; deco: DecorationSet };
type Meta = { threads?: AnchoredThread[]; active?: string | null; relocate?: boolean };

export const commentKey = new PluginKey<State>("commentHighlights");

/** Where each thread's passage is in the document now, or null if its words are no longer there. */
export function locateThreads(doc: PMNode, threads: { id: string; anchor: Anchor | null }[]): Map<string, [number, number] | null> {
  const index = buildTextIndex(doc as never);
  const out = new Map<string, [number, number] | null>();
  for (const t of threads) {
    if (!t.anchor) { out.set(t.id, null); continue; }
    const chars = findAnchor(index, t.anchor);
    out.set(t.id, chars ? docRange(index, chars) : null);
  }
  return out;
}

function decorate(doc: PMNode, threads: AnchoredThread[], active: string | null): DecorationSet {
  const shown = threads.filter((t) => !t.resolved || t.id === active);
  const where = locateThreads(doc, shown);
  const decos: Decoration[] = [];
  for (const t of shown) {
    const r = where.get(t.id);
    if (!r) continue;
    decos.push(Decoration.inline(r[0], r[1], { class: `comment-anchor${t.id === active ? " comment-anchor-active" : ""}`, "data-thread-id": t.id }));
  }
  return DecorationSet.create(doc, decos);
}

export const CommentHighlights = Extension.create<{ onSelect: (threadId: string) => void }>({
  name: "commentHighlights",
  addOptions() { return { onSelect: () => {} }; },
  addProseMirrorPlugins() {
    const onSelect = (id: string) => this.options.onSelect(id);
    return [
      new Plugin<State>({
        key: commentKey,
        state: {
          init: (_, state) => ({ threads: [], active: null, deco: DecorationSet.create(state.doc, []) }),
          apply: (tr, value, _old, state: EditorState) => {
            const meta = tr.getMeta(commentKey) as Meta | undefined;
            if (meta) {
              const threads = meta.threads ?? value.threads;
              const active = meta.active !== undefined ? meta.active : value.active;
              return { threads, active, deco: decorate(state.doc, threads, active) };
            }
            return tr.docChanged ? { ...value, deco: value.deco.map(tr.mapping, tr.doc) } : value;
          },
        },
        props: {
          decorations: (state) => commentKey.getState(state)?.deco,
          handleClick: (_view, _pos, event) => {
            const el = (event.target as HTMLElement | null)?.closest?.("[data-thread-id]");
            const id = el?.getAttribute("data-thread-id");
            if (id) onSelect(id);
            return false;
          },
        },
      }),
    ];
  },
});

/** Sends new threads, a new active thread, or a request to find every passage again. */
export function setCommentState(view: { state: EditorState; dispatch: (tr: EditorState["tr"]) => void }, meta: Meta) {
  view.dispatch(view.state.tr.setMeta(commentKey, meta).setMeta("addToHistory", false));
}

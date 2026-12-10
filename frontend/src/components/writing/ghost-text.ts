import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { DocNode } from "@/lib/writing/doc";

// A suggested continuation drawn in grey after the cursor. It is a decoration: never part of the manuscript until the author presses
// Tab, which inserts it (with its citation). Esc, typing, or moving the cursor drops it. Asked for with Ctrl+Space only.

export type Ghost = { pos: number; loading: true } | { pos: number; loading: false; text: string; cites: number; nodes: DocNode[] };
type Meta = { set: Ghost | null };

export const ghostKey = new PluginKey<Ghost | null>("ghostText");

function widget(g: Ghost): HTMLElement {
  const el = document.createElement("span");
  el.setAttribute("aria-hidden", "true");
  el.className = "pointer-events-none select-none";
  if (g.loading) {
    el.className += " ml-0.5 animate-pulse text-navy/40";
    el.textContent = "...";
    return el;
  }
  const text = document.createElement("span");
  text.className = "text-navy/45";
  text.textContent = g.text;
  const hint = document.createElement("span");
  hint.className = "ml-1.5 rounded border border-navy/20 px-1 align-middle font-sans text-[10px] not-italic text-navy/50";
  hint.textContent = g.cites ? "Tab: accept with citation · Esc" : "Tab: accept · Esc";
  el.append(text, hint);
  return el;
}

export const GhostText = Extension.create<{ onRequest: () => void }>({
  name: "ghostText",
  // Ahead of list indentation and table navigation, so Tab accepts a suggestion when one is shown (and only then).
  priority: 1000,
  addOptions() { return { onRequest: () => {} }; },

  addProseMirrorPlugins() {
    return [
      new Plugin<Ghost | null>({
        key: ghostKey,
        state: {
          init: () => null,
          apply: (tr, value) => {
            const meta = tr.getMeta(ghostKey) as Meta | undefined;
            if (meta) return meta.set;
            if (!value) return value;
            // Any edit, or the cursor leaving the spot, drops the suggestion (and a pending request's result).
            if (tr.docChanged) return null;
            if (tr.selectionSet && (!tr.selection.empty || tr.selection.from !== value.pos)) return null;
            return value;
          },
        },
        props: {
          decorations(state) {
            const g = ghostKey.getState(state);
            if (!g || g.pos > state.doc.content.size) return null;
            return DecorationSet.create(state.doc, [Decoration.widget(g.pos, () => widget(g), { side: 1, key: g.loading ? "ghost-loading" : `ghost-${g.text}`, ignoreSelection: true })]);
          },
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      "Ctrl-Space": () => { this.options.onRequest(); return true; },
      Tab: () => {
        const g = ghostKey.getState(this.editor.state);
        if (!g) return false;
        if (g.loading) return true;
        const { empty, from } = this.editor.state.selection;
        if (!empty || from !== g.pos) return false;
        return this.editor.chain().insertContentAt(g.pos, g.nodes).run();
      },
      Escape: () => {
        if (!ghostKey.getState(this.editor.state)) return false;
        this.editor.view.dispatch(this.editor.state.tr.setMeta(ghostKey, { set: null } satisfies Meta));
        return true;
      },
    };
  },
});

/** Shows, replaces or clears the suggestion. */
export function setGhost(view: EditorView, g: Ghost | null): void {
  view.dispatch(view.state.tr.setMeta(ghostKey, { set: g } satisfies Meta));
}

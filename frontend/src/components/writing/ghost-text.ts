import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { DocNode } from "@/lib/writing/doc";

// A suggested continuation drawn in grey after the cursor. It is a decoration: never part of the manuscript until the author accepts
// it (Tab, or the Accept button next to it on a touch screen), which inserts it with its citation. Esc or Dismiss, typing, or moving
// the cursor drops it. Asked for with Ctrl+Space or the "Suggest at the cursor" button in the AI panel.

export type Ghost = { pos: number; loading: true } | { pos: number; loading: false; text: string; cites: number; nodes: DocNode[] };
type Meta = { set: Ghost | null };

export const ghostKey = new PluginKey<Ghost | null>("ghostText");

/** Accepts the shown suggestion: inserts its words and citation. */
export type GhostActions = { accept: () => void; dismiss: () => void };

function widget(g: Ghost, actions: GhostActions): HTMLElement {
  const el = document.createElement("span");
  el.className = "select-none";
  if (g.loading) {
    el.setAttribute("aria-hidden", "true");
    el.className += " pointer-events-none ml-0.5 animate-pulse text-navy/40";
    el.textContent = "...";
    return el;
  }
  const text = document.createElement("span");
  text.setAttribute("aria-hidden", "true");
  text.className = "pointer-events-none text-navy/45";
  text.textContent = g.text;
  // Buttons for touch screens, where there is no Tab or Esc. mousedown is cancelled so the cursor (and the suggestion) stay put.
  const button = (label: string, title: string, run: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.title = title;
    b.contentEditable = "false";
    b.className = "ml-1.5 rounded border border-navy/25 bg-white px-1.5 py-0.5 align-middle font-sans text-[11px] not-italic text-navy hover:border-cobalt hover:text-cobalt";
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); run(); });
    return b;
  };
  el.append(
    text,
    button(g.cites ? "Accept with citation" : "Accept", "Accept the suggestion (Tab)", actions.accept),
    button("Dismiss", "Dismiss the suggestion (Esc)", actions.dismiss),
  );
  return el;
}

export const GhostText = Extension.create<{ onRequest: () => void }>({
  name: "ghostText",
  // Ahead of list indentation and table navigation, so Tab accepts a suggestion when one is shown (and only then).
  priority: 1000,
  addOptions() { return { onRequest: () => {} }; },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const actions: GhostActions = {
      accept: () => { acceptGhost(editor); editor.commands.focus(); },
      dismiss: () => { editor.view.dispatch(editor.state.tr.setMeta(ghostKey, { set: null } satisfies Meta)); editor.commands.focus(); },
    };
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
            return DecorationSet.create(state.doc, [Decoration.widget(g.pos, () => widget(g, actions), { side: 1, key: g.loading ? "ghost-loading" : `ghost-${g.text}`, ignoreSelection: true, stopEvent: () => true })]);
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
        return acceptGhost(this.editor);
      },
      Escape: () => {
        if (!ghostKey.getState(this.editor.state)) return false;
        this.editor.view.dispatch(this.editor.state.tr.setMeta(ghostKey, { set: null } satisfies Meta));
        return true;
      },
    };
  },
});

/** Inserts the shown suggestion at its place, if the cursor is still there. Returns false when there is nothing to accept. */
export function acceptGhost(editor: Editor): boolean {
  const g = ghostKey.getState(editor.state);
  if (!g || g.loading) return false;
  const { empty, from } = editor.state.selection;
  if (!empty || from !== g.pos) return false;
  return editor.chain().insertContentAt(g.pos, g.nodes).run();
}

/** Shows, replaces or clears the suggestion. */
export function setGhost(view: EditorView, g: Ghost | null): void {
  view.dispatch(view.state.tr.setMeta(ghostKey, { set: g } satisfies Meta));
}

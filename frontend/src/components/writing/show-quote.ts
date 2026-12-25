import type { Editor } from "@tiptap/react";
import { buildTextIndex, docRange, findAnchor } from "@/lib/writing/anchors";

/** Selects the words of a verified quote in the editor and scrolls to them. Returns false if they are no longer in the text. */
export function showQuote(editor: Editor, quote: string): boolean {
  const index = buildTextIndex(editor.state.doc as never);
  const chars = findAnchor(index, { exact: quote });
  const range = chars ? docRange(index, chars) : null;
  if (!range) return false;
  editor.chain().focus().setTextSelection({ from: range[0], to: range[1] }).scrollIntoView().run();
  return true;
}

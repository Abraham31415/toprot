// Ask the literature is on the paid plans, and an account on the Free plan has one question to try it with. The database decides who has
// one left (assistant_literature_access in 20270401090000_free_literature_question.sql). This file holds what the pages need to say it.

/** Where an account stands. "low": the free question is there, but too few credits are left to answer it. "unknown": could not be read. */
export type LiteratureState = "plan" | "free" | "used" | "low" | "none" | "unknown";

/** What a question usually takes. The free one needs the upper figure still there, or it could stop before its answer. */
export const QUESTION_CREDITS = { from: 40, to: 120 } as const;

export const FREE_QUESTION_USED = "You have used your free question. Ask the literature is part of the paid plans.";
export const FREE_QUESTION_LOW = `Your free question needs ${QUESTION_CREDITS.to} credits, and you have fewer left. Ask the literature is part of the paid plans.`;

/** The longest question the public page takes. The assistant itself takes longer ones. */
export const PUBLIC_QUESTION_CHARS = 300;
/** A return address longer than 2,000 characters is refused (lib/collab/next-path.ts), and some alphabets take nine characters a letter. */
const PATH_CHARS = 1900;

/** One line of plain text, or "". */
export function cleanQuestion(value: unknown, max: number): string {
  return typeof value === "string" ? [...value.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim()].slice(0, max).join("").trim() : "";
}

/** The assistant with a question already in its box. The person still presses the button, so opening a link never spends credits. */
export function assistantPath(question: string): string {
  let letters = [...cleanQuestion(question, PUBLIC_QUESTION_CHARS)];
  const path = () => `/assistant?${new URLSearchParams({ ask: letters.join("") })}`;
  while (path().length > PATH_CHARS) letters = letters.slice(0, -10);
  return letters.length ? path() : "/assistant";
}
export const carriesQuestion = (next: string | null | undefined): boolean => !!next?.startsWith("/assistant?ask=");

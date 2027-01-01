import { cleanQuestion } from "@/lib/assistant/free-question";

// The title box at the top of /features/protocol-builder, and its hand-off to the new project form on the dashboard. Nothing is created
// until the person presses Create project, so opening a link never makes a project.

/** The longest title the public page takes. The dashboard's own form takes longer ones. */
export const PUBLIC_TITLE_CHARS = 300;
/** A return address longer than 2,000 characters is refused (lib/collab/next-path.ts), and some alphabets take nine characters a letter. */
const PATH_CHARS = 1900;

/** One line of plain text, or "". */
export const cleanTitle = (value: unknown): string => cleanQuestion(value, PUBLIC_TITLE_CHARS);

/** The dashboard with the title already in the new project form. */
export function newProjectPath(title: string): string {
  let letters = [...cleanTitle(title)];
  const path = () => `/dashboard?${new URLSearchParams({ title: letters.join("") })}`;
  while (path().length > PATH_CHARS) letters = letters.slice(0, -10);
  return letters.length ? path() : "/dashboard";
}
export const carriesTitle = (next: string | null | undefined): boolean => !!next?.startsWith("/dashboard?title=");

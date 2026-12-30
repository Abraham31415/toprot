import { CLIPS } from "@/lib/clips";
import type { ClipSource } from "./clip";

// The five stages of a research project, and what each hands to the next. Each hand-over is something the app does today.

export type Stage = { title: string; does: string; clip: ClipSource; /** What goes on to the next stage, in a word or two, and in a sentence. */ gives?: string; passes?: string };

export const STAGES: Stage[] = [
  { title: "Research project", clip: CLIPS.project, does: "Name the study and choose its design.", gives: "Title and design",
    passes: "the title and design set up your protocol." },
  { title: "Full protocol builder", clip: CLIPS.protocol, does: "Develop a complete protocol, ready for your ethics submission.", gives: "Variables",
    passes: "each questionnaire is tied to the protocol, and its questions link to your protocol's variables." },
  { title: "Research execution", clip: CLIPS.datastudio, does: "Turn answers into a dataset, then analyse it without switching tools.", gives: "Results",
    passes: "analysed results populate dissertation sections." },
  { title: "Dissertation builder", clip: CLIPS.dissertation, does: "Build your dissertation around your approved protocol and your actual results.", gives: "Chapters",
    passes: "its chapters fill the matching headings of the manuscript." },
  { title: "Manuscript builder", clip: CLIPS.manuscript, does: "Turn your completed research into a journal manuscript draft." },
];

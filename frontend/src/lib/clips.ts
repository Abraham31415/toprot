// Screen recordings of the running product for the homepage, made with a fictional demo account (no real study or person), at phone
// width (412 px) and laptop width (1366 px). Captions are part of the recording. Files live in /public/video; each has a poster image
// taken from its own first frame. Sizes are the pixel sizes of the files, so the page reserves their space while they load.

import type { ClipSource } from "@/components/marketing/home/clip";

const phone = (name: string, label: string): ClipSource => ({ src: `/video/${name}.mp4`, poster: `/video/${name}.webp`, width: 412, height: 838, label });

export const CLIPS = {
  protocol: phone("protocol", "Filling a protocol section, seeing the live preview and building the protocol document."),
  literature: phone("literature", "Searching the literature with an author-country filter, then saving papers to a project."),
  questionnaire: phone("questionnaire", "Publishing a questionnaire and entering a response on a phone."),
  datastudio: phone("datastudio", "Importing a dataset, running a cross-tabulation with chi-square and drawing a box plot."),
  dissertation: phone("dissertation", "Starting a dissertation from the protocol, with chapters laid out."),
  manuscript: phone("manuscript", "Starting a journal article from a reporting template."),
  calculator: phone("calculator", "Working out a sample size with the free calculator, with its formula and reference."),
} satisfies Record<string, ClipSource>;

const laptop = (name: string, label: string): ClipSource => ({ src: `/video/${name}-wide.mp4`, poster: `/video/${name}-wide.webp`, width: 1280, height: 720, label });

/** The same recordings at laptop width, for the research lifecycle. */
export const WIDE_CLIPS = {
  project: laptop("project", "Creating a research project and choosing its study design, on a laptop."),
  protocol: laptop("protocol", "Filling a protocol section, seeing the live preview and building the protocol document, on a laptop."),
  datastudio: laptop("datastudio", "Importing a dataset, running a cross-tabulation with chi-square and drawing a box plot, on a laptop."),
  dissertation: laptop("dissertation", "Starting a dissertation from the protocol, on a laptop."),
  manuscript: laptop("manuscript", "Starting a journal article from a reporting template, on a laptop."),
} satisfies Record<string, ClipSource>;

export const WALKTHROUGH: ClipSource & { duration: string } = {
  src: "/video/walkthrough.mp4", poster: "/video/walkthrough.webp", width: 1280, height: 720, duration: "1 min 29 s",
  label: "A walkthrough of one study in ToProt: creating the project, writing the protocol, building and filling a questionnaire, importing a dataset, running an analysis, and starting the dissertation and the journal article.",
};

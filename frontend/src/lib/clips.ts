// Screen recordings of the running product for the homepage, made at laptop width (1366 px) with a fictional demo account (no real study
// or person). The app's side menu is cropped away so the part in use is larger, which keeps text readable on a phone. Captions are part
// of the recording. Files live in /public/video; each has a poster image taken from early in the clip. Sizes are the pixel sizes of the
// files, so the page reserves their space while they load.

import type { ClipSource } from "@/components/marketing/home/clip";

/** Signed-in screens, with the side menu cropped away. */
const app = (name: string, label: string): ClipSource => ({ src: `/video/${name}-wide.mp4`, poster: `/video/${name}-wide.webp`, width: 1110, height: 768, label });
/** Public pages, cropped to the page's content column. */
const page = (name: string, label: string): ClipSource => ({ src: `/video/${name}-wide.mp4`, poster: `/video/${name}-wide.webp`, width: 1126, height: 768, label });

export const CLIPS = {
  project: app("project", "Creating a research project and choosing its study design."),
  protocol: app("protocol", "Filling a protocol section, seeing the live preview and building the protocol document."),
  questionnaire: app("questionnaire", "Publishing a questionnaire and entering a response."),
  datastudio: app("datastudio", "Importing a dataset, running a cross-tabulation with chi-square and drawing a box plot."),
  dissertation: app("dissertation", "Starting a dissertation from the protocol, with chapters laid out."),
  manuscript: app("manuscript", "Starting a journal article from a reporting template."),
  literature: page("literature", "Searching the literature with an author-country filter, then saving papers to a project."),
  calculator: page("calculator", "Working out a sample size with the free calculator, with its formula and reference."),
} satisfies Record<string, ClipSource>;

export const WALKTHROUGH: ClipSource & { duration: string } = {
  src: "/video/walkthrough.mp4", poster: "/video/walkthrough.webp", width: 1280, height: 720, duration: "1 min 29 s",
  label: "A walkthrough of one study in ToProt: creating the project, writing the protocol, building and filling a questionnaire, importing a dataset, running an analysis, and starting the dissertation and the journal article.",
};

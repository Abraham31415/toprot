// Screen recordings of the running product for the homepage and the feature pages, made with a fictional demo study (no real study or
// person). The picture follows the part in use, which keeps text readable on a phone, and waits are cut out. Captions are part of the
// recording. Files live in /public/video; each has a poster image taken from the clip. Sizes are the pixel sizes of the files, so the
// page reserves their space while they load.

import type { ClipSource } from "@/components/marketing/home/clip";

const app = (name: string, label: string, width = 1200, height = 830): ClipSource => ({ src: `/video/${name}-wide.mp4`, poster: `/video/${name}-wide.webp`, width, height, label });

export const CLIPS = {
  project: app("project", "Creating a research project, choosing its study design and seeing its five stages."),
  protocol: app("protocol", "Filling in a protocol and building the full document, with its conceptual framework drawn."),
  questionnaire: app("questionnaire", "Publishing a questionnaire, entering a response and opening the answers as a dataset."),
  datastudio: app("datastudio", "Importing a dataset, running an analysis planned in the protocol and drawing a bar chart."),
  dissertation: app("dissertation", "A dissertation whose findings chapter takes its tables from Data Studio."),
  manuscript: app("manuscript", "Turning a dissertation into a journal article and checking it against the limits of PLOS ONE."),
  literature: app("literature", "Searching the literature with an author-country filter, then saving papers to a project.", 960, 664),
  calculator: app("calculator", "Working out a sample size with the free calculator, with its formula and reference.", 960, 664),
} satisfies Record<string, ClipSource>;

/** Spoken over, with soft sounds on the clicks and title cards. The subtitles are the voice's own words. */
export const WALKTHROUGH: ClipSource & { duration: string; subtitles: string } = {
  src: "/video/walkthrough.mp4", poster: "/video/walkthrough.webp", width: 1280, height: 720, duration: "2 min 57 s", subtitles: "/video/walkthrough.vtt",
  label: "A walkthrough of one study in ToProt: choosing a study design, searching the literature, filling an evidence table, drafting the protocol with AI, collecting data, running the planned analysis and drawing plots, writing the dissertation, and turning it into a journal article. It ends with a systematic review: screening, the PRISMA diagram and a forest plot.",
};

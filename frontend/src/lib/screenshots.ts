// Real screenshots of the running product, captured at 2x from a demo account with fictional data (the signed-in screens) or from
// the public pages (the calculator and the literature search). The name shown in the app was replaced before capture. The protocol
// builder, its checks and the reference list come from the same app run on our own computer, with a made-up study, person and
// references. The reference picture starts below the page's "Zotero sync" bar: the public pages name that only while it is switched on
// (lib/features/connections.ts). Sizes are the pixel sizes of the files in /public/screenshots, so the images reserve their space and
// do not shift the page while loading.

export type Shot = { src: string; width: number; height: number; alt: string; address: string; caption: string };

export const SHOTS = {
  dashboard: {
    src: "/screenshots/dashboard-hd.webp", width: 1600, height: 927, address: "toprot.org/dashboard", caption: "The dashboard.",
    alt: "The ToProt dashboard: a study title box, summary counts for projects, protocol completion, saved references and generated documents, and a recent project card with protocol progress.",
  },
  protocol: {
    src: "/screenshots/protocol-hd.webp", width: 1600, height: 1468, address: "toprot.org/studies/.../protocol", caption: "The protocol builder.",
    alt: "The protocol builder: the protocol's sections, each with a tick or a count of what is filled in, the study identity form, and a live preview of the protocol document that marks the parts still to fill.",
  },
  checks: {
    src: "/screenshots/checks-hd.webp", width: 1600, height: 1663, address: "toprot.org/studies/.../protocol", caption: "The protocol quality checks.",
    alt: "The protocol quality panel: ten protocol sections marked as consistent, not yet complete or with warnings. The warnings say that the statistical plan leaves out an exposure and the handling of missing data, and that no variable is tagged as the outcome. Below them is a button to ask AI for reviewer questions.",
  },
  references: {
    src: "/screenshots/references-hd.webp", width: 1600, height: 1561, address: "toprot.org/studies/.../references", caption: "The reference manager.",
    alt: "The reference manager: a list of four sample references, each with its authors, journal, source, collection and tag. One has a note and one has its PDF in the library. Above the list are buttons to select all, open the tools and export.",
  },
  editor: {
    src: "/screenshots/editor-hd.webp", width: 1600, height: 1224, address: "toprot.org/studies/.../writing", caption: "The writing editor.",
    alt: "The writing editor: a formatting toolbar, save, history, Word and PDF export buttons, a manuscript with research article headings and an outline panel beside it.",
  },
  calculator: {
    src: "/screenshots/calculator-hd.webp", width: 1460, height: 1450, address: "toprot.org/calculator", caption: "The free sample size calculator, with its formula, reference and sensitivity table.",
    alt: "The sample size calculator for a single proportion, showing a required sample of 385 before dropout and 427 after, the formula, its reference and a table of required sample sizes by dropout rate and margin of error.",
  },
  datastudio: {
    src: "/screenshots/datastudio-hd.webp", width: 1600, height: 755, address: "toprot.org/studies/.../data", caption: "A box plot in Data Studio, from a fictional demo dataset.",
    alt: "Data Studio's Visualization Studio: the dataset and version picker, the Data Manager, Statistical Laboratory, Visualization Studio, AI Research Analyst and Results and Reporting sections, chart settings for a box plot of a biomarker grouped by diagnosis, the resulting box plot, and buttons to export it as SVG or PNG at 300 dpi or save it to the project.",
  },
  literature: {
    src: "/screenshots/literature-hd.webp", width: 1600, height: 954, address: "toprot.org/literature", caption: "A live search in the Literature Explorer.",
    alt: "The Literature Explorer after a search: search fields, a result count from OpenAlex and records with authors, journal, citation count, DOI and PubMed ID, and buttons to open the original paper.",
  },
} satisfies Record<string, Shot>;

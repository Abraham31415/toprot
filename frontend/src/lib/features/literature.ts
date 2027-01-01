import type { ClipSource } from "@/components/marketing/home/clip";
import { CLIPS } from "@/lib/clips";
import { SEARCH } from "./demo/search";
import { ZOTERO_SYNC, type FeaturePoint, type StudyPlace } from "./pages";

// What /literature says above and below the search, for visitors who are not signed in. Every sentence states something the app does today, and
// __tests__/literature.test.ts compares the names and numbers with the lists the app uses.

export const LITERATURE: {
  /** The top of the page for a visitor: the headline over the search, and topics that search as soon as they are pressed. */
  top: { title: string; accent: string; lead: string; examples: string[] };
  intro: { title: string; lead: string };
  /** What happens to a paper. Each point is a drawing with one sentence, drawn by `id` (components/marketing/features/literature). */
  does: (FeaturePoint & { id: string })[];
  /** The recording, headed by what it shows and the pictures do not. */
  watch: { title: string; lead: string; clip: ClipSource };
  place: StudyPlace;
  faqs: { q: string; a: string }[];
  /** Where to go next. The guide is named here because this page is drawn on every visit and may not read the guides from disk. */
  next: { href: string; title: string; text: string }[];
} = {
  top: {
    title: "Find the literature",
    accent: "for your study",
    lead: "Search PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref, one at a time or all at once. Free to search.",
    examples: ["hypertension prevalence Uganda", "anaemia in pregnancy East Africa", "neonatal sepsis risk factors"],
  },
  intro: {
    title: "One paper, from search to citation",
    lead: `A real search, made on ${SEARCH.on}, and what ToProt does with one of the papers it found.`,
  },
  does: [
    { id: "merged", title: "One result for each paper", text: "The same paper is often in several databases. ToProt merges the copies and keeps what each one knows." },
    { id: "saved", title: "Saved where you need it", text: "Add it to your references, your evidence table and, when there is a free copy, your PDF library." },
    { id: "cited", title: "Cited as you write", text: "The reference list builds itself, in the style you choose." },
    { id: "logged", title: "A record for your review", text: "Log a search, and its query, date and counts are ready for your methods section and PRISMA diagram." },
  ],
  watch: {
    title: "Find research from Africa",
    lead: "Filter OpenAlex by the country of the authors' institutions, then open the same search on African Index Medicus and African Journals Online.",
    clip: CLIPS.literature,
  },
  place: {
    stage: "protocol",
    fits: "Most searches start with the protocol, the second stage of a ToProt project. The papers you save stay with the project, so the later stages can use them too.",
    comesIn: [
      "The project you are searching for. Papers it already has are marked in your results.",
      "Its collections, so that you can file new papers as you save them.",
    ],
    goesTo: "The rest of your study",
    goesOn: [
      "References to cite in the protocol, dissertation and article",
      "Rows for the evidence table, started with the study type PubMed gives",
      "Free PDFs, kept in your PDF library",
      "Records to screen in a systematic review, with the search logged",
    ],
    worksWith: [
      { name: "Zotero, EndNote and Mendeley", text: "Export the papers you tick as a RIS, BibTeX or EndNote XML file, and import it there." },
      ZOTERO_SYNC,
      { name: "Excel and Word", text: "Download the papers as a CSV file, or fill in a quick evidence table and open it in Word." },
      { name: "Global Index Medicus and AJOL", text: "Open the same search on their websites, and on African Index Medicus." },
      { name: "Your university library", text: "Add your library's link, and papers with a DOI open through it." },
    ],
    paths: "You can search before you have a project, and create one when you save your first papers.",
  },
  faqs: [
    { q: "When would I use Literature Explorer?", a: "When you need papers for a background, a literature review or a systematic review, and want one search to cover several databases. It is also a quick way to find a paper when you know its title, author or DOI." },
    { q: "Which databases does it search?", a: "PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref, one at a time or together. For a search of several, you tick the ones to include. Links then open the same search on Global Index Medicus, African Index Medicus and African Journals Online (AJOL)." },
    { q: "Is it free, and do I need an account?", a: "Searching is free and needs no account. You can also open papers, look for free copies and export what you find. A free account lets you save papers to a project, cite them and log your searches." },
    { q: "Can I use it for a systematic review?", a: "Yes. Log each search, or send all its records to Screening, up to 5,000 at a time. Databases that need a subscription, such as Embase, Scopus and Web of Science, are searched on their own websites. Export the results there and import the file into Screening, where duplicates are found and counted." },
    { q: "Can I read the full text?", a: "When a database reports a free copy, the result links to it. You can also look for a free copy of any other paper that has a DOI. With an account you can save the PDF to your library, or open papers through your university library's link." },
    { q: "Can it turn my research question into a search?", a: "Yes, with an account. AI suggests words and MeSH headings for each part of your question, every heading is checked against MeSH, and you edit the query before you run it. This uses AI credits. You can also type a question straight into the search box, which is free and needs no account." },
    { q: "Does it show retracted papers?", a: "A paper that its database records as retracted is marked in the results. In OpenAlex you can also leave retracted papers out." },
  ],
  next: [
    { href: "/resources/how-to-conduct-a-literature-review", title: "How to conduct a literature review", text: "A guide from the question to the written synthesis, with a search strategy and a PRISMA example." },
    { href: "/citations", title: "Citation Formatter", text: "Format citations in APA, Vancouver, Harvard and more." },
    { href: "/features/ai-assistant", title: "AI Research Assistant", text: "Ask a question and get an answer from published abstracts, with a quote for each statement." },
  ],
};

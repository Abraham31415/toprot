import { BarChart3, ClipboardList, FlaskConical, GraduationCap, ListChecks, Newspaper, Search } from "lucide-react";
import { CLIPS } from "@/lib/clips";
import type { Capability } from "./capability-tabs";
import type { Stage } from "./lifecycle";

// The homepage's stage and feature copy. It lives beside the client components that show it, since icons cannot be passed to them from
// the server page. Every line states something the app does today.

// The five stages of a research project, and what each hands to the next (each hand-off is something the app does today).
export const STAGES: Stage[] = [
  { n: 1, title: "Research project", icon: FlaskConical, clip: CLIPS.project, does: "Name the study and choose its design.",
    points: ["The design sets which stages and protocol sections you need", "File papers from the Literature Explorer under the project"], passes: "the title and design set up your protocol." },
  { n: 2, title: "Full protocol builder", icon: ClipboardList, clip: CLIPS.protocol, does: "Develop a complete protocol, ready for your ethics submission.",
    points: ["Objectives, variables, sample size for each objective and methods", "Checks point out gaps as you write", "Edit the document in your own words, then export to Word"], passes: "each questionnaire is tied to the protocol, and its questions link to your protocol's variables." },
  { n: 3, title: "Research execution", icon: BarChart3, clip: CLIPS.datastudio, does: "Move from questionnaire to a structured, analysable dataset, then analyse it without switching tools.",
    points: ["Responses arrive as a dataset, its columns linked to your protocol variables", "Each analysis states its assumptions", "Tables and 300 dpi charts for your report"], passes: "analysed results populate dissertation sections." },
  { n: 4, title: "Dissertation builder", icon: GraduationCap, clip: CLIPS.dissertation, does: "Build your dissertation around your approved protocol and your actual results.",
    points: ["Starts from the protocol version you marked as approved, with its text in place", "Linked tables and figures update when your data change"], passes: "its chapters fill the matching headings of the manuscript." },
  { n: 5, title: "Manuscript builder", icon: Newspaper, clip: CLIPS.manuscript, does: "Turn your completed research into a journal manuscript draft.",
    points: ["Headings filled from the matching dissertation chapters", "Reporting checklists such as STROBE, CONSORT 2025 and PRISMA", "Citations from your own references, then Word export"] },
];

export const CAPABILITIES: Capability[] = [
  { id: "protocol", name: "Protocol Builder", icon: ClipboardList, tone: "violet", href: "/features#protocol-builder", clip: CLIPS.protocol,
    outcome: "Develop a complete protocol, ready for your ethics submission.",
    points: ["Sample size for each objective, with its formula", "Checks point out gaps before you submit", "Edit the document in your own words, then export to Word"] },
  { id: "literature", name: "Literature Explorer", icon: Search, tone: "teal", href: "/literature", clip: CLIPS.literature,
    outcome: "Find the evidence across the major databases and the regional indexes most tools miss, and file it under your project.",
    points: ["PubMed, Europe PMC, OpenAlex, Semantic Scholar and Crossref in one search", "Filter by where the authors work, and repeat the search on regional indexes such as Global Index Medicus and AJOL"] },
  { id: "questionnaire", name: "Questionnaire Builder", icon: ListChecks, tone: "cobalt", href: "/features", clip: CLIPS.questionnaire,
    outcome: "Move from questionnaire to a structured, analysable dataset.",
    points: ["Web entry for your team and public links for respondents", "Responses become a dataset with your variable names"] },
  { id: "datastudio", name: "Data Studio", icon: BarChart3, tone: "teal", href: "/features#data-studio", clip: CLIPS.datastudio,
    outcome: "Analyse your research without switching between tools.",
    points: ["Each analysis states its assumptions", "Tables and 300 dpi charts ready for your report", "REDCap, Stata and SPSS import and export"] },
  { id: "dissertation", name: "Dissertation Builder", icon: GraduationCap, tone: "terracotta", href: "/features#academic-editor", clip: CLIPS.dissertation,
    outcome: "Build your dissertation around your approved protocol and your actual results.",
    points: ["Chapters laid out, with your protocol text in place", "Linked tables and figures that update when your data change"] },
  { id: "manuscript", name: "Manuscript Builder", icon: Newspaper, tone: "cobalt", href: "/features#academic-editor", clip: CLIPS.manuscript,
    outcome: "Turn your completed research into a journal manuscript draft.",
    points: ["Templates and reporting checklists such as STROBE, CONSORT 2025 and PRISMA", "Citations from your own references, with word counts against the journal's limits"] },
];


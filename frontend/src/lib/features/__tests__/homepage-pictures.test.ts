import { existsSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { STAGES } from "@/components/marketing/home/content";
import { Different, SEARCH_LINK } from "@/components/marketing/home/different";
import { Lifecycle } from "@/components/marketing/home/lifecycle";
import { Paths } from "@/components/marketing/home/paths";
import { Tools } from "@/components/marketing/home/tools";
import { verifyFill } from "@/lib/evidence/fill";
import { EVIDENCE_COLUMNS } from "@/lib/evidence/model";
import { EMPTY, externalSearches, searchFromUrl } from "@/lib/literature/explorer-state";
import { COUNTRY_FILTERS, SOURCE_INFO, SOURCE_ORDER } from "@/lib/literature/types";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import { STAGE_LABEL, STAGE_ORDER, designPathway } from "@/lib/protocol/pathways";
import { toolForPublicSlug } from "@/lib/tools/seo";
import { demoClean, demoResults } from "../demo/analysis";
import { DEMO_PACKAGE, demoChecklist } from "../demo/article";
import { BEYOND, CHAPTERS, CHECKLIST, DATA, FOLDERS, PROTOCOL, QUESTION, READ, WHERE } from "../demo/pictures";
import { demoFramework, demoQuality } from "../demo/protocol";
import { FOUND, TOTALS } from "../demo/search";
import { DEMO_PROTOCOL } from "../demo/study";
import { SURVEY_TITLE, column, question } from "../demo/survey";
import { chaptersOf, demoArticle, demoDissertation, nodeText, sectionOf } from "../demo/writing";
import { getFeaturePage } from "../pages";

// The homepage's pictures below its first screen hold their numbers as constants (see lib/features/demo/pictures.ts). Each is compared
// here with what the app's own code answers for the same made-up study.

const draw = (c: ComponentType) => renderToStaticMarkup(createElement(c));
const html = { tools: draw(Tools), different: draw(Different), stages: draw(Lifecycle), paths: draw(Paths) };
const words = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const hrefs = (h: string) => [...h.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

describe("the six tools", () => {
  it("search the databases the picture names, five in all", () => {
    expect(SOURCE_ORDER).toHaveLength(5);
    expect(words(html.tools)).toContain("Five databases in one search.");
    for (const [s, papers] of Object.entries(TOTALS)) expect(words(html.tools)).toContain(`${SOURCE_INFO[s as keyof typeof SOURCE_INFO].name} ${papers!.toLocaleString("en-GB")}`);
    for (const w of [FOUND[1], FOUND[2], FOUND[0]]) expect(words(html.tools)).toContain(w.title);
  });

  it("show the study's protocol as the app checks and draws it", () => {
    const { issues, sections } = demoQuality();
    expect(PROTOCOL.title).toBe(DEMO_PROTOCOL.study_title);
    expect(sections.map((s) => s.label)).toEqual(PROTOCOL.sections);
    expect(new Set(sections.map((s) => s.status))).toEqual(new Set(["consistent"]));
    expect(issues).toEqual([]);
    const boxes = demoFramework().boxes, outcome = boxes.filter((b) => b.group === "dependent");
    expect(boxes.filter((b) => b.group !== "dependent").map((b) => b.label)).toEqual(PROTOCOL.causes);
    expect(outcome.map((b) => b.label)).toEqual([PROTOCOL.outcome]);
  });

  it("ask the sample survey's question and fill its column", () => {
    const q = question(QUESTION.n);
    expect({ survey: SURVEY_TITLE, text: q.text, section: q.section, options: q.choices.map(([, l]) => l) }).toEqual({ survey: QUESTION.survey, text: QUESTION.text, section: QUESTION.section, options: QUESTION.options });
    expect(column(q.variable).cells.slice(0, QUESTION.answers.length)).toEqual(QUESTION.answers);
  });

  it("show the study's data and the curve of its model", () => {
    const { variables, columns } = demoClean(), at = DATA.columns.map((c) => variables.findIndex((v) => v.name === c));
    expect(columns[0]).toHaveLength(DATA.rows);
    expect(DATA.first).toEqual(DATA.first.map((_, i) => at.map((k) => variables[k].valueLabels?.[String(columns[k][i])] ?? columns[k][i])));
    const roc = demoResults.factors().charts.find((c) => c.kind === "roc");
    if (roc?.kind !== "roc") throw new Error("no ROC curve");
    expect(roc.title).toContain(`AUC ${DATA.roc.auc}`);
    const real = roc.points.map(([x, y]) => [x, y] as const), ours = DATA.roc.points;
    for (const [x, y] of ours) expect(real.some(([a, b]) => Math.abs(a - x) < 0.0006 && Math.abs(b - y) < 0.0006), `${x}, ${y}`).toBe(true);
    // Between its corners the drawn line stays beside the curve.
    const beside = (p: readonly [number, number]) => Math.min(...ours.slice(1).map((b, i) => { const a = ours[i], [dx, dy] = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }));
    expect(Math.max(...real.map(beside))).toBeLessThan(0.02);
  });

  it("fill the dissertation's chapters from where the picture says", () => {
    const from = (title: string) => chaptersOf(demoDissertation()).find((c) => c.title === title)!.from;
    expect(from(CHAPTERS.protocol)).toContain("protocol");
    expect(from(CHAPTERS.results)).toEqual(["results"]);
  });

  it("count the article's checklist", () => {
    const { name, items } = demoChecklist(), marked = (status: string) => items.filter((i) => i.status === status).map((i) => Number(i.key));
    expect({ name, items: items.length }).toEqual({ name: CHECKLIST.name, items: CHECKLIST.items });
    expect(marked("not_applicable")).toEqual(CHECKLIST.notApplicable);
    expect(items.filter((i) => !["reported", "not_applicable"].includes(i.status)).map((i) => Number(i.key))).toEqual(CHECKLIST.open);
    expect(words(html.tools)).toContain(`${marked("reported").length} reported`);
  });
});

describe("what makes ToProt different", () => {
  it("keeps a value from a PDF because its sentence is there", () => {
    const text = nodeText({ type: "doc", content: sectionOf(demoArticle().doc, "Abstract") });
    expect(text).toContain(READ.before + READ.quote + READ.after);
    const column = EVIDENCE_COLUMNS.find((c) => c.id === "findings")!;
    expect(column.label).toBe(READ.column);
    const read = (quote: string) => verifyFill({ cells: [{ column: column.id, value: READ.value, excerpt: 1, quote }] }, [{ n: 1, page: READ.page, text }] as Parameters<typeof verifyFill>[1], "row", [column]);
    expect(read(READ.quote)).toEqual([expect.objectContaining({ state: "suggested", value: READ.value, quote: READ.quote, page: READ.page })]);
    expect(read("Myopia was found in 205 children.")).toEqual([expect.objectContaining({ state: "unchecked", value: null })]);
  });

  it("filters by the authors' country, and runs the pictured search", () => {
    for (const [id, label] of [["africa", "Africa (any country)"], ["eac", "East African Community"]]) expect(COUNTRY_FILTERS.find(([v]) => v === id)?.[1]).toBe(label);
    expect([WHERE.papers > WHERE.africa, WHERE.africa > WHERE.east]).toEqual([true, true]);
    const { snap, hasSearch } = searchFromUrl(SEARCH_LINK.split("?")[1]);
    expect(hasSearch).toBe(true);
    expect({ source: snap.source, keywords: snap.form.keywords, country: snap.form.country }).toEqual({ source: "openalex", keywords: WHERE.keywords, country: "africa" });
    expect(externalSearches({ ...EMPTY, keywords: WHERE.keywords }).map((s) => s.name)).toEqual(BEYOND);
  });

  it("downloads the folders it draws", () => {
    const kinds = (files: string[]) => [...new Set(files.map((f) => f.split(".").pop()!))].sort();
    expect(Object.fromEntries(FOLDERS.map((f) => [f.name, [...f.kinds].sort()]))).toEqual(Object.fromEntries(DEMO_PACKAGE.folders.map((f) => [f.name, kinds(f.files)])));
  });
});

describe("the five stages", () => {
  it("are the app's own, each with its recording", () => {
    expect(STAGES.map((s) => s.title.toLowerCase())).toEqual(STAGE_ORDER.map((id) => STAGE_LABEL[id].toLowerCase()));
    for (const { clip } of STAGES) for (const f of [clip.src, clip.poster]) expect(existsSync(join(process.cwd(), "public", f)), f).toBe(true);
    for (const s of STAGES) expect(words(html.stages)).toContain(s.does);
    expect(html.stages.match(/aria-current="step"/g)).toHaveLength(1);
    // Only the recording on show is asked for.
    expect(html.stages.match(/<video/g)).toHaveLength(1);
  });

  it("take other designs along the paths the app gives them", () => {
    const designs = STUDY_DESIGN_OPTIONS.flatMap((g) => g.options);
    const of = (design: string) => { expect(designs, design).toContain(design); return designPathway(design); };
    expect([of("Systematic review"), of("Case report"), of("Secondary data analysis")]).toEqual(["evidence_synthesis", "direct_manuscript", "secondary_data"]);
    const stops = [...html.paths.matchAll(/<p[^>]*>([^<]+)<\/p><ol.*?<\/ol>/g)].map((m) => [m[1], ...[...m[0].matchAll(/<\/span>([^<]+)<\/li>/g)].map((s) => s[1])]);
    expect(stops).toEqual([
      ["Systematic review", "Project", "Review protocol", "The review", "Review report", "Manuscript"],
      ["Secondary analysis", "Project", "Analysis plan", "Analysis", "Study report", "Manuscript"],
      ["Case report", "Project", "Manuscript"],
    ]);
  });
});

describe("the sections together", () => {
  it("open pages that exist", () => {
    const all = [...hrefs(html.tools), ...hrefs(html.different)];
    expect(all).toHaveLength(8);
    for (const href of all) {
      const [, first, slug] = href.split("?")[0].split("/");
      if (first === "features") expect(getFeaturePage(slug), href).toBeTruthy();
      else if (first === "tools") expect(toolForPublicSlug(slug), href).toBeTruthy();
      else expect(existsSync(join(process.cwd(), "src/app", first)), href).toBe(true);
    }
  });

  it("describe each picture in words, with no control inside it and no dashes", () => {
    for (const h of [html.tools, html.different]) {
      const pictures = [...h.matchAll(/role="img" aria-label="([^"]{30,})"/g)];
      expect(pictures).toHaveLength(h.match(/<h3/g)!.length);
    }
    for (const h of Object.values(html)) expect(words(h)).not.toMatch(/[\u2013\u2014]/);
  });
});

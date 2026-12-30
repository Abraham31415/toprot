import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FirstScreen } from "@/components/marketing/home/first-screen";
import { EXAMPLES, searchHref, surveySize } from "@/components/marketing/home/try-now";
import { safeNext } from "@/lib/collab/next-path";
import styleIndex from "@/lib/csl/style-index.json";
import { METHODS } from "@/lib/datastudio/engine/registry";
import { plannedItems } from "@/lib/datastudio/planned";
import { profileDataset } from "@/lib/datastudio/profile";
import { consistencyReport } from "@/lib/consistency/report";
import { searchFromUrl } from "@/lib/literature/explorer-state";
import { DEFAULT_ALL, SOURCE_INFO, SOURCE_ORDER, defaultDbs } from "@/lib/literature/types";
import { fieldsForDesign } from "@/lib/protocol/design-details";
import { objectiveOptions } from "@/lib/protocol/objective-links";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import { visibleSections } from "@/lib/protocol/quality";
import { CTGOV_API } from "@/lib/review/trial-register";
import { singleProportion } from "@/lib/stats/samplesize";
import { CALCULATORS } from "@/lib/tools/registry";
import type { DocNode } from "@/lib/writing/doc";
import { JOURNALS } from "@/lib/writing/journals";
import { demoChart, demoClean, demoOdds, demoResults } from "../demo/analysis";
import { demoChecklist, demoJournal } from "../demo/article";
import { ANSWERS, DESIGNS, FINDINGS, JOURNAL, METHOD, METHODOLOGY, OBJECTIVES, PLANNED, REPORTED, RESULTS, SIZE, VARIABLE, type CarriedTable } from "../demo/carried";
import { demoSampleSize } from "../demo/protocol";
import { DEMO_OBJECTIVES, DEMO_PLAN, DEMO_PROTOCOL, DEMO_VARIABLES } from "../demo/study";
import { demoArticle, demoDissertation, nodeText, sectionOf } from "../demo/writing";
import { DATABASES, NUMBERS } from "../numbers";

const html = renderToStaticMarkup(createElement(FirstScreen));
const words = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const unique = (list: string[]) => new Set(list).size === list.length;
const shown = (n: number) => n.toLocaleString("en-GB");

describe("the numbers on the homepage", () => {
  it("are what the app has today", () => {
    expect(NUMBERS.styles).toBe(styleIndex.count);
    expect(NUMBERS.styles).toBe(styleIndex.styles.length);
    expect(DATABASES).toEqual([...SOURCE_ORDER.map((s) => SOURCE_INFO[s].name), "ClinicalTrials.gov"]);
    expect(CTGOV_API).toContain("clinicaltrials.gov");
    expect(NUMBERS.freeTools).toBe(CALCULATORS.length - CALCULATORS.filter((c) => c.requiresAccount).length);
  });

  it("count each thing once", () => {
    for (const [name, list] of Object.entries({
      DATABASES, tools: CALCULATORS.map((c) => c.slug), designs: STUDY_DESIGN_OPTIONS.flatMap((g) => g.options), methods: METHODS.map((m) => m.id), journals: JOURNALS.map((j) => j.name),
    })) expect(unique(list), name).toBe(true);
  });

  it("stand on the page beside what they count", () => {
    for (const [n, unit] of [[NUMBERS.databases, "databases searched"], [NUMBERS.freeTools, "free tools"], [NUMBERS.designs, "study designs"], [NUMBERS.methods, "statistical methods"], [NUMBERS.styles, "citation styles"], [NUMBERS.journals, "target journals"]] as const)
      expect(words).toContain(`${shown(n)} ${unit}`);
    for (const name of DATABASES) expect(words).toContain(name);
  });
});

describe("the made-up study carried through four pages", () => {
  const article = () => sectionOf(demoArticle().doc, RESULTS), findings = () => sectionOf(demoDissertation(), FINDINGS);
  /** The tables under an objective's heading in a document, each with its caption. */
  const tablesUnder = (body: DocNode[], o: (typeof OBJECTIVES)[number]) => {
    const at = body.findIndex((n) => n.type === "heading" && nodeText(n) === `${o.name}: ${o.text}`), end = body.findIndex((n, i) => i > at && n.type === "heading");
    expect(at, o.name).toBeGreaterThan(-1);
    return body.slice(at, end < 0 ? undefined : end).flatMap((n, i, all) => (n.type === "table" ? [{ title: nodeText(all[i - 1]), cells: n.content!.map((r) => r.content!.map(nodeText)) }] : []));
  };
  /** A document's table, cut to the columns the picture shows. */
  const cut = (t: { title: string; cells: string[][] }, like: CarriedTable) => { const keep = like.columns.map((c) => t.cells[0].indexOf(c)); return { title: t.title, columns: keep.map((k) => t.cells[0][k]), rows: t.cells.slice(1).map((r) => keep.map((k) => r[k])) }; };
  const shownTable = ({ title, columns, rows }: CarriedTable) => ({ title, columns, rows });

  it("has the study's own objectives, named as the app names them", () => {
    const named = objectiveOptions(DEMO_OBJECTIVES).slice(1);
    expect(OBJECTIVES).toEqual(named.map((o) => ({ name: o.label, short: o.short, text: o.description })));
    expect(OBJECTIVES.map((o) => o.name)).toEqual([1, 2, 3].map((n) => `Specific objective ${n}`));
  });

  it("plans one analysis for each objective, which is done once its result is saved", () => {
    const columns = demoClean().variables.map((v) => v.name), saved = ["frequencies", "ttest_ind", "logistic_regression"], settings = [{ variables: ["myopia"] }, { outcome: "refractive_error", group: "sex" }, { outcome: "myopia" }];
    const items = plannedItems({
      plan: DEMO_PLAN, columns, mappings: [], variableNames: Object.fromEntries(DEMO_VARIABLES.map((v) => [v.variable_slug!, v.variable_name])), currentVersionId: "v1",
      analyses: saved.map((method, i) => ({ id: `a${i}`, method, config: settings[i], version_id: "v1", created_at: "2026-01-01", objective_ref: DEMO_PLAN[i].objective_ref })),
    });
    expect(items.map((i) => ({ method: i.methodLabel, on: [`of ${i.outcomeName}`, i.exposureName && `by ${i.exposureName}`].filter(Boolean).join(" "), state: i.state }))).toEqual(PLANNED.map((p) => ({ ...p, state: "done" })));
    expect(items.map((i) => i.objectiveRef)).toEqual(objectiveOptions(DEMO_OBJECTIVES).slice(1).map((o) => o.ref));
    // components/datastudio/planned-list.tsx: the objective's short name and words head its analyses, and each says how it stands.
    const list = readFileSync(join(process.cwd(), "src/components/datastudio/planned-list.tsx"), "utf8");
    for (const said of ["${o.short}: ${o.description}", "Planned analyses", "`of ${it.outcomeName}`", "`by ${it.exposureName}`", '"Not run"', '"Done"']) expect(list).toContain(said);
  });

  it("puts each result under its objective in the dissertation and in the article", () => {
    OBJECTIVES.forEach((o, i) => {
      for (const body of [findings(), article()]) {
        const held = tablesUnder(body, o);
        ANSWERS[i].tables.forEach((t, k) => expect(cut(held[k], t)).toEqual(shownTable(t)));
      }
      // The figures to follow stand in the first table.
      for (const f of ANSWERS[i].figures) expect(ANSWERS[i].tables[0].rows.flat()).toContain(f.value.replace("%", ""));
      const { name, figures, tables: [{ columns, rows }] } = ANSWERS[i];
      if (name) for (const f of figures) expect(rows.find((r) => r[0] === f.label)![columns.indexOf(name)]).toBe(f.value);
    });
  });

  it("draws what Data Studio works out", () => {
    expect(demoResults.prevalence().charts[0]).toEqual(ANSWERS[0].chart);
    expect(demoResults.sexes().charts[0]).toEqual(ANSWERS[1].chart);
    const two = (x: number) => Math.round(x * 100) / 100;
    expect({ kind: "odds", rows: demoOdds().map((r) => ({ label: r.label, or: two(r.or), lo: two(r.lo), hi: two(r.hi) })) }).toEqual(ANSWERS[2].chart);
    const drawn = demoChart({ kind: "histogram", x: "time_outdoors", bins: 11 }), ours = VARIABLE.chart;
    if (drawn.kind !== "histogram" || ours.kind !== "histogram") throw new Error("not a histogram");
    expect({ ...ours, bins: ours.bins.map((b) => b.count) }).toEqual({ ...drawn, bins: drawn.bins.map((b) => b.count) });
    ours.bins.forEach((b, i) => { expect(b.lo).toBeCloseTo(drawn.bins[i].lo, 10); expect(b.hi).toBeCloseTo(drawn.bins[i].hi, 10); });
  });

  it("links the variable to its column, and lists it in the methods in the protocol's words", () => {
    const columns = demoClean().variables, ours = DEMO_VARIABLES.find((v) => v.variable_name === VARIABLE.name)!, column = profileDataset(demoClean()).variables.find((v) => v.name === ours.variable_slug)!;
    expect(DEMO_VARIABLES.filter((v) => columns.some((c) => c.name === v.variable_slug))).toHaveLength(VARIABLE.linked);
    expect({ role: ours.role, unit: ours.unit }).toEqual({ role: VARIABLE.role.toLowerCase(), unit: "hours a day" });
    expect([column.numeric!.mean.toFixed(2), column.numeric!.sd.toFixed(2)]).toEqual([VARIABLE.mean, VARIABLE.sd]);
    expect([VARIABLE.heading, VARIABLE.listed]).toEqual(["Exposure variables", "Time outdoors (continuous; unit: hours a day)"]);
    for (const [doc, chapter] of [[demoDissertation(), METHODOLOGY.dissertation], [demoArticle().doc, METHODOLOGY.article]] as const) {
      const said = nodeText({ type: "doc", content: sectionOf(doc, chapter) });
      for (const part of [VARIABLE.heading, VARIABLE.listed, ...VARIABLE.after.map(nodeText), SIZE.heading, SIZE.sentence, ...SIZE.after.map(nodeText), METHOD.heading, METHOD.sentence, ...METHOD.after.map(nodeText)]) expect(said).toContain(part);
    }
  });

  it("names the planned test in the methods as the protocol does", () => {
    expect(METHOD.name).toBe(PLANNED[1].method);
    expect(DEMO_PLAN[1].objective_ref).toBe(objectiveOptions(DEMO_OBJECTIVES)[METHOD.objective].ref);
    expect(METHOD.name.endsWith(METHOD.test)).toBe(true);
    expect(METHOD.sentence).toBe("Refractive error is compared between boys and girls with the t-test.");
    expect(nodeText({ type: "doc", content: sectionOf(demoArticle().doc, METHODOLOGY.article) })).toContain(`${METHOD.sentence} ${nodeText(METHOD.after[0])}`);
  });

  it("plans the number of children it then has records of", () => {
    const size = demoSampleSize(), data = profileDataset(demoClean());
    expect({ needed: SIZE.needed, recruit: SIZE.recruit, spare: SIZE.spare }).toEqual({ needed: size.needed, recruit: size.recruit, spare: `${size.nonresponse * 100}%` });
    expect(SIZE.sentence).toBe(`Allowing for ${SIZE.spare} non-response, the study will recruit ${SIZE.recruit} participants.`);
    expect({ rows: SIZE.rows, complete: SIZE.complete }).toEqual({ rows: data.rows, complete: data.completeRows });
    // The app compares the two, and says so when there are too few.
    const found = (rows: number) => consistencyReport({
      studyId: "s", datasets: [{ id: "d", name: "myopia_survey", rows, variables: [] }], analyses: [], manuscripts: [], referenceIds: [], checklists: [],
      protocol: { version: 2, status: "registered", design: DEMO_PROTOCOL.study_design!, sampleSize: DEMO_PROTOCOL.calculated_sample_size!, significance: 0.05, statisticalMethods: null, primaryAnalysis: null, variables: [] },
    }).some((f) => f.id === "below-sample-size");
    expect([found(SIZE.rows), found(SIZE.rows - 1)]).toEqual([false, true]);
  });

  it("ends in an article within the journal's limits, with its checklist items reported", () => {
    const id = JOURNALS.find((j) => j.name === JOURNAL.name)!.id, check = demoJournal(id), list = demoChecklist();
    for (const l of JOURNAL.limits) expect(check.limits).toContainEqual(expect.objectContaining(l));
    expect(check.limits.filter((l) => l.over)).toEqual([]);
    expect(check.missing).toEqual([]);
    expect(REPORTED.name).toBe(list.name);
    for (const item of [REPORTED.variables, REPORTED.size, REPORTED.method]) expect(list.items).toContainEqual(expect.objectContaining({ ...item, status: "reported" }));
  });

  it("draws every part of the protocol on every page, and shows one", () => {
    const pages = [...html.matchAll(/<div[^>]* role="img" aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(pages.map((p) => p.split(",")[0])).toEqual(["Data Studio", "Dissertation", "Manuscript"]);
    for (const p of pages) expect(p).toContain(OBJECTIVES[0].text);
    for (const f of ["24.5%", "0.25", "0.62", `${VARIABLE.mean} (${VARIABLE.sd})`, "421 (98%)", "3 of 3 done"]) expect(words).toContain(f);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(5);
    // The study is there to pick from: the only words a visitor can type on the first screen are the search's.
    expect(html).not.toMatch(/<textarea|contenteditable/i);
    expect([...html.matchAll(/<input[^>]*>/g)].map((m) => /type="([^"]*)"/.exec(m[0])![1])).toEqual(["hidden", "search", "range", "range"]);
  });
});

describe("the tools on the first screen", () => {
  it("search the databases they name, for the visitor's words", () => {
    const form = /<form[^>]*role="search"[^>]*>/.exec(html)![0];
    expect(form).toContain('action="/literature"');
    expect(form).toContain('method="get"');
    expect(html).toContain('<input type="hidden" name="source" value="all"/>');
    expect(/<input[^>]*id="try-topic"[^>]*>/.exec(html)![0]).toContain('name="keywords"');
    for (const e of [...EXAMPLES, "Anaemia & malaria?"]) {
      const { snap, hasSearch } = searchFromUrl(searchHref(e).split("?")[1]);
      expect(hasSearch).toBe(true);
      expect({ source: snap.source, keywords: snap.form.keywords }).toEqual({ source: "all", keywords: e });
    }
    // Without a Semantic Scholar key the combined search leaves it out, so the text names the three it always searches.
    const always = DEFAULT_ALL.filter((s) => defaultDbs(false).includes(s)).map((s) => SOURCE_INFO[s].name);
    expect(words).toContain(`${always.slice(0, -1).join(", ")} and ${always.at(-1)} in one search`);
  });

  it("work out the sample size the calculator gives", () => {
    const calculator = (p: number, d: number) => { const r = singleProportion(p / 100, d / 100, 0.95); return r.ok ? r.values.n : null; };
    const sliders = [...html.matchAll(/<input[^>]*type="range"[^>]*>/g)].map(([s]) => [/min="(\d+)"/, /max="(\d+)"/].map((r) => Number(r.exec(s)![1])));
    expect(sliders).toEqual([[1, 99], [1, 10]]);
    const wrong: string[] = [];
    for (let p = 1; p <= 99; p++) for (let d = 1; d <= 10; d++) if (surveySize(p, d) !== calculator(p, d)) wrong.push(`${p}% ± ${d}%: ${surveySize(p, d)}, calculator ${calculator(p, d)}`);
    expect(wrong).toEqual([]);
    expect(calculator(50, 5)).toBe(385);
    expect(words).toContain("385 people at 95% confidence");
  });

  it("say what a protocol for each design asks, and open a project with it", () => {
    const listed = new Set(STUDY_DESIGN_OPTIONS.flatMap((g) => g.options));
    for (const d of DESIGNS) {
      const asked = fieldsForDesign(d.design).map((f) => f.label);
      expect(listed.has(d.design), d.design).toBe(true);
      expect({ sections: d.sections, questions: d.questions }, d.design).toEqual({ sections: visibleSections(d.design).length, questions: asked.length });
      for (const a of d.asks) expect(asked, d.design).toContain(a);
      const next = `/dashboard?${new URLSearchParams({ design: d.design })}`;
      expect(html).toContain(`<option value="${next.replace(/&/g, "&amp;")}"`);
      expect(new URL(safeNext(next)!, "https://toprot.org").searchParams.get("design")).toBe(d.design);
    }
    const form = /<form[^>]*action="\/register"[^>]*>/.exec(html)![0];
    for (const attribute of [/method="get"/, /autocomplete="off"/i]) expect(form).toMatch(attribute);
  });

  it("leave one main button, and no dashes in the words", () => {
    // Under the study a plain link leads to the same place.
    expect([...html.matchAll(/<a [^>]*href="\/register"[^>]*>(.*?)<\/a>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""))).toEqual(["Start a free project", "Start with your own study"]);
    expect(html.match(/<h1/g)).toHaveLength(1);
    // The one dash is the app's own, for a cell with nothing in it.
    expect(html.replace(/<td>\u2013<\/td>/g, "").replace(/<[^>]+>/g, " ")).not.toMatch(/[\u2013\u2014]/);
  });
});

import { demoPrepare } from "../demo/prepare";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap from "@/app/sitemap";
import { CHECKLISTS } from "@/lib/checklists/data";
import { CHART_KINDS } from "@/lib/datastudio/chart-builder";
import { METHOD_BY_ID, METHODS } from "@/lib/datastudio/engine/registry";
import type { Tier } from "@/lib/datastudio/entitlements";
import { SUPPORTED_EXTENSIONS } from "@/lib/datastudio/parse";
import { DATASET_FORMATS, FORMAT_ENTITLEMENT } from "@/lib/datastudio/write";
import { SIZE_METHODS } from "@/lib/protocol/objective-sample-size";
import { IMPLEMENTED_OUTPUTS } from "@/lib/protocol/outputs";
import { PATHWAYS, STAGE_LABEL, STAGE_ORDER, designPathway, type StageId } from "@/lib/protocol/pathways";
import { SECTION_KEYS, SECTION_LABELS } from "@/lib/protocol/quality";
import { FEATURES, SITE_NAME, SITE_URL } from "@/lib/site";
import { DIRECTORY } from "@/lib/tools/directory";
import { getCalculator } from "@/lib/tools/registry";
import { toolForPublicSlug } from "@/lib/tools/seo";
import { JOURNALS } from "@/lib/writing/journals";
import { getTemplate } from "@/lib/writing/templates";
import { connectionsOn, type Connections } from "../connections";
import { FEATURE_PAGES, featureHref, featurePagesFor, getFeaturePage, relatedFeatures, worksWithNow } from "../pages";
import { PROJECT_STAGES, STAGE_PATHS } from "../stages";

const page = (slug: string) => getFeaturePage(slug)!;
const answer = (slug: string, q: RegExp) => page(slug).faqs.find((f) => q.test(f.q))!.a;
const point = (slug: string, title: RegExp) => page(slug).does.find((d) => title.test(d.title))!;
/** The "Works with" list as text, given which connections are switched on. */
const software = (slug: string, on: Connections) => worksWithNow(page(slug), on).map((w) => `${w.name}: ${w.text}`).join("\n");
const OFF: Connections = { zoteroSync: false, drives: [] };
const ON: Connections = { zoteroSync: true, drives: ["Google Drive", "OneDrive"] };

/** The pages that cover a stage of a project. The assistant works beside all of them. */
const STAGED = FEATURE_PAGES.filter((p) => p.stage !== "every");

describe("feature pages", () => {
  it("has one page for each main feature that had none and one for the assistant, at the agreed address", () => {
    expect(FEATURE_PAGES.map((p) => p.slug)).toEqual(["protocol-builder", "data-studio", "dissertation-builder", "manuscript-builder", "ai-assistant"]);
    expect(STAGED.map((p) => p.slug)).not.toContain("ai-assistant");
  });

  it("has a search title and a meta description that fit in a result", () => {
    for (const p of FEATURE_PAGES) {
      expect(p.title.length, `${p.slug} title`).toBeGreaterThan(20);
      // The site adds " | ToProt" to every title; the whole line still fits.
      expect(`${p.title} | ${SITE_NAME}`.length, `${p.slug} title`).toBeLessThanOrEqual(60);
      expect(p.description.length, `${p.slug} description`).toBeGreaterThanOrEqual(90);
      expect(p.description.length, `${p.slug} description`).toBeLessThanOrEqual(160);
    }
    for (const field of ["title", "description", "h1", "lead"] as const) expect(new Set(FEATURE_PAGES.map((p) => p[field])).size, field).toBe(FEATURE_PAGES.length);
  });

  it("says what the feature does, when to use it and how it works, with questions and links", () => {
    for (const p of FEATURE_PAGES) {
      expect(p.does.length, p.slug).toBeGreaterThanOrEqual(4);
      expect(new Set(p.does.map((d) => d.id)).size, p.slug).toBe(p.does.length);
      expect(p.faqs[0].q.replace("use the ", "use "), p.slug).toBe(`When would I use ${p.name}?`);
      expect(p.steps.length, p.slug).toBeGreaterThanOrEqual(3);
      expect(p.faqs.length, p.slug).toBeGreaterThanOrEqual(4);
      expect(new Set(p.faqs.map((f) => f.q)).size, p.slug).toBe(p.faqs.length);
    }
  });

  it("uses no em dashes in visible text", () => {
    expect(JSON.stringify(FEATURE_PAGES)).not.toMatch(/\u2014/);
  });

  it("lists every page once in the sitemap", () => {
    const urls = sitemap().map((e) => e.url);
    for (const p of FEATURE_PAGES) expect(urls.filter((u) => u === `${SITE_URL}${featureHref(p.slug)}`), p.slug).toHaveLength(1);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("belongs to a section of /features, and the two writing builders share one", () => {
    for (const p of FEATURE_PAGES) expect(FEATURES.some((f) => f.slug === p.section), p.slug).toBe(true);
    expect(featurePagesFor("academic-editor").map((p) => p.slug)).toEqual(["dissertation-builder", "manuscript-builder"]);
  });

  it("only links to features and calculators that have a public page, never to itself", () => {
    for (const p of FEATURE_PAGES) {
      const features = relatedFeatures(p);
      expect(features.length, `${p.slug}: an unknown related feature`).toBe(p.related.length);
      // Every page already links the other stages in "Where this fits in your study", so this list never repeats one.
      for (const f of features) expect([p, ...STAGED].some((x) => featureHref(x.slug) === f.href), `${p.slug} -> ${f.href}`).toBe(false);
      expect(new Set(p.calculators).size, p.slug).toBe(p.calculators.length);
      for (const c of p.calculators) {
        expect(DIRECTORY.some((d) => d.href === `/tools/${c}` && !d.account), `${p.slug} -> ${c}`).toBe(true);
        // The page says these work without an account.
        expect(getCalculator(toolForPublicSlug(c))?.requiresAccount, `${p.slug} -> ${c} needs an account`).toBeFalsy();
      }
    }
  });

  it("shows a recording that exists, with its first frame", () => {
    for (const p of FEATURE_PAGES) for (const f of p.clip ? [p.clip.src, p.clip.poster] : []) expect(existsSync(join(process.cwd(), "public", f)), f).toBe(true);
    // Only the assistant has none: a recording would have to show an answer that it gave.
    expect(FEATURE_PAGES.filter((p) => !p.clip).map((p) => p.slug)).toEqual(["ai-assistant"]);
  });
});

// No feature stands alone: each page shows its place in one connected project.
describe("where each feature fits in a project", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("shows the app's five stages, in its order and by its names", () => {
    expect(PROJECT_STAGES.map((s) => [s.id, s.n])).toEqual(STAGE_ORDER.map((id, i) => [id, i + 1]));
    for (const s of PROJECT_STAGES) expect(s.name.toLowerCase()).toBe(STAGE_LABEL[s.id].toLowerCase());
  });

  it("links each stage to the page that covers it", () => {
    expect(PROJECT_STAGES.filter((s) => s.slug).map((s) => [s.id, s.slug])).toEqual(STAGED.map((p) => [p.stage, p.slug]));
  });

  it("says which stage the feature is, what reaches it and what it passes on", () => {
    const place: Partial<Record<StageId, string>> = { protocol: "second", execution: "third", dissertation: "fourth", manuscript: "last" };
    for (const p of FEATURE_PAGES) {
      if (p.stage === "every") {
        expect(p.fits, p.slug).toMatch(new RegExp(`^${p.name} works beside every stage of a ToProt project`));
        expect(Object.keys(p.atStage!).sort(), p.slug).toEqual([...STAGE_ORDER].sort());
      } else expect(p.fits, p.slug).toMatch(new RegExp(`^${p.name} is (part of )?the ${place[p.stage]} stage of a ToProt project`));
      expect(p.comesIn.length, p.slug).toBeGreaterThanOrEqual(2);
      expect(p.goesOn.length, p.slug).toBeGreaterThanOrEqual(2);
      expect(worksWithNow(p, OFF).length, p.slug).toBeGreaterThanOrEqual(2);
    }
    // Data Studio is only a part of its stage, so its page names the stage.
    expect(page("data-studio").fits).toContain(STAGE_LABEL.execution);
  });

  it("describes the shorter paths as the app draws them", () => {
    expect(PATHWAYS.direct_manuscript.stages.map((s) => s.id)).toEqual(["project", "manuscript"]);
    for (const d of ["Case report", "Narrative review"]) expect(designPathway(d), d).toBe("direct_manuscript");
    expect(STAGE_PATHS).toContain("Case reports and narrative reviews go straight from the project to the manuscript.");
    const optional = Object.values(PATHWAYS).filter((p) => p.stages.some((s) => s.id === "protocol" && s.optional));
    expect(optional.map((p) => p.label)).toEqual(["Evidence synthesis", "Secondary data"]);
    expect(STAGE_PATHS).toContain("For systematic reviews and studies of existing data, the protocol is optional.");
  });

  it("names Zotero sync and the cloud drives only while they are switched on", () => {
    for (const p of FEATURE_PAGES) {
      // Nothing outside the "Works with" list may mention them, because only that list follows the switches.
      expect(JSON.stringify({ ...p, worksWith: [] }), p.slug).not.toMatch(/Zotero sync|Google Drive|OneDrive/);
      expect(software(p.slug, OFF), p.slug).not.toMatch(/sync|Drive|\{drives\}/i);
      expect(software(p.slug, ON), p.slug).toMatch(/^Google Drive and OneDrive: /m);
      expect(software(p.slug, { zoteroSync: true, drives: ["OneDrive"] }), p.slug).toMatch(/^OneDrive: /m);
    }
    for (const slug of ["protocol-builder", "dissertation-builder", "manuscript-builder"]) expect(software(slug, ON), slug).toMatch(/^Zotero sync: /m);
  });

  it("reads the switches from the server settings", () => {
    const key = { SECRETS_KEY: Buffer.alloc(32, 7).toString("base64") };
    const google = { GOOGLE_DRIVE_CLIENT_ID: "x", GOOGLE_DRIVE_CLIENT_SECRET: "x" };
    const picker = { GOOGLE_PICKER_API_KEY: "x", GOOGLE_CLOUD_PROJECT_NUMBER: "1" };
    const microsoft = { MICROSOFT_CLIENT_ID: "x", MICROSOFT_CLIENT_SECRET: "x" };
    const given = (env: Record<string, string>) => {
      for (const k of Object.keys({ ...key, ...google, ...picker, ...microsoft })) vi.stubEnv(k, env[k] ?? "");
      return connectionsOn();
    };
    expect(given({})).toEqual(OFF);
    expect(given({ ...google, ...picker, ...microsoft })).toEqual(OFF);
    expect(given(key)).toEqual({ zoteroSync: true, drives: [] });
    // Without its file picker the app shows no Google Drive button, so the pages do not name it either.
    expect(given({ ...key, ...google, ...microsoft })).toEqual({ zoteroSync: true, drives: ["OneDrive"] });
    expect(given({ ...key, ...google, ...picker, ...microsoft })).toEqual(ON);
  });
});

// The pages promise only what the app does. These compare the names and numbers in the text with the lists the app itself uses.
describe("what the feature pages say matches the app", () => {
  it("Protocol Builder: the sections, sample size formulas and generated documents", () => {
    const includes = answer("protocol-builder", /include/).toLowerCase();
    for (const k of SECTION_KEYS) expect(includes, k).toContain(SECTION_LABELS[k].toLowerCase());
    expect(SIZE_METHODS).toHaveLength(10);
    expect(point("protocol-builder", /sample size/).text).toMatch(/^Ten formulas, from a single proportion to time to event/);
    const names: Record<string, RegExp> = {
      data_dictionary: /data dictionary/, kobo_form: /KoBo form/, redcap_form: /REDCap form/, stata_skeleton: /Stata file/, table_shells: /empty results tables/,
      methods_paragraph: /methods paragraph/, ethics_package: /ethics package/, consent_form: /consent form/,
    };
    const downloads = answer("protocol-builder", /download/);
    expect([...IMPLEMENTED_OUTPUTS].sort()).toEqual(Object.keys(names).sort());
    for (const re of Object.values(names)) expect(downloads).toMatch(re);
  });

  it("Data Studio: the number of methods, and the plan each named method needs", () => {
    expect(point("data-studio", /methods/).title).toBe(`${METHODS.length} statistical methods`);
    const named: Record<Tier, Record<string, RegExp>> = {
      basic: {
        describe: /descriptive statistics/, frequencies: /frequency tables/, normality: /normality check/, crosstab: /chi-square with Fisher's exact test/, ttest_ind: /t-tests/,
        anova_oneway: /one-way ANOVA/, mannwhitney: /Mann-Whitney/, wilcoxon: /Wilcoxon/, kruskal: /Kruskal-Wallis/, correlation: /correlation/, table1: /Table 1/,
      },
      standard: {
        linear_regression: /Pro adds regression/, risk_2x2: /risk and odds ratios/, diagnostic: /diagnostic accuracy/, roc: /ROC curves/, reliability: /reliability/,
        bland_altman: /agreement/, meta_analysis: /meta-analysis/,
      },
      advanced: { kaplan_meier: /Kaplan-Meier/, cox: /Cox regression/, multiple_imputation: /multiple imputation/, gee: /GEE/, mixed_linear: /mixed models/ },
    };
    const [free, pro, advanced] = answer("data-studio", /tests are included/).split(/(?=Pro adds|Advanced and Teams add)/);
    for (const [tier, text] of [["basic", free], ["standard", pro], ["advanced", advanced]] as const) {
      for (const [id, re] of Object.entries(named[tier])) {
        expect(METHOD_BY_ID.get(id)?.tier, id).toBe(tier);
        expect(text, id).toMatch(re);
      }
    }
    // The page says these are missing. If one is added, say so on the page.
    expect(answer("data-studio", /replace SPSS/)).toMatch(/no repeated-measures ANOVA, factor analysis or survey weighting/);
    for (const m of METHODS) expect(`${m.id} ${m.label}`, m.id).not.toMatch(/repeated.measures|factor analysis|survey|weighted/i);
  });

  it("the strip of free and paid: each line under the plan that has it, and no prices", () => {
    for (const p of FEATURE_PAGES) {
      expect(p.plans.free.length, p.slug).toBeGreaterThanOrEqual(2);
      expect(p.plans.paid.length, p.slug).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(p.plans), p.slug).not.toMatch(/[$\d]\d|\$/);
      // Writing help is on the paid plans only; the pages' own answers say the same. (assistant.test.ts checks what the assistant gives for free.)
      expect(p.plans.free.join(), p.slug).not.toMatch(/\bAI\b/);
      expect(answer(p.slug, /free\?$/), p.slug).toMatch(/paid plan/i);
    }
    const { free, paid } = page("data-studio").plans;
    expect(free[0]).toBe("Common tests, such as t-tests and chi-square");
    for (const id of ["ttest_ind", "crosstab", "table1"]) expect(METHOD_BY_ID.get(id)?.tier, id).toBe("basic");
    expect(paid[0]).toBe("Regression, ROC curves and meta-analysis");
    for (const id of ["linear_regression", "roc", "meta_analysis"]) expect(METHOD_BY_ID.get(id)?.tier, id).toBe("standard");
    // Every format but CSV needs an export the free plan does not have.
    for (const f of DATASET_FORMATS) expect(FORMAT_ENTITLEMENT[f.id] === "csv", f.id).toBe(f.id.startsWith("csv"));
  });

  it("Data Studio: the files it opens and the charts it draws", () => {
    expect(Object.values(SUPPORTED_EXTENSIONS)).toEqual(expect.arrayContaining(["csv", "xlsx", "json", "dta", "sav"]));
    const kinds = CHART_KINDS.map((k) => k.kind);
    expect(kinds).toEqual(expect.arrayContaining(["histogram", "box", "bar", "scatter", "means"]));
  });

  it("Data Studio: the formats it saves", () => {
    const text = software("data-studio", OFF);
    expect(new Set(DATASET_FORMATS.map((f) => f.id.replace("_labels", "")))).toEqual(new Set(["csv", "xlsx", "dta", "sav", "redcap", "r", "do"]));
    expect(text).toMatch(/Import \.xlsx, \.csv, \.dta and \.sav files/);
    expect(text).toMatch(/R script or Stata do-file/);
    // REDCap works both ways: its files can be imported, and a dataset can be exported to it.
    expect(text).toMatch(/^REDCap and KoBoToolbox: Import the CSV or Excel file they export.* Paid plans also export a dataset to REDCap/m);
    expect(answer("data-studio", /What can I export/)).toMatch(/Paid plans add Excel, Stata and SPSS files, a REDCap data dictionary with the data/);
  });

  it("Dissertation Builder: the chapters of the dissertation outline", () => {
    const text = answer("dissertation-builder", /chapters/).toLowerCase();
    const heads = getTemplate("dissertation").sections.filter((s) => s.level === 1).map((s) => s.title.toLowerCase());
    const chapters = heads.filter((h) => h.startsWith("chapter "));
    expect(chapters).toHaveLength(6);
    expect(text).toContain("has six:");
    for (const c of chapters) expect(text, c).toContain(c.replace(/^chapter \d+: /, ""));
    for (const h of heads.filter((x) => !x.startsWith("chapter "))) expect(text, h).toContain(h.replace("list of ", ""));
  });

  it("Manuscript Builder: the templates, journals and reporting checklists", () => {
    const templates = point("manuscript-builder", /Templates/).text;
    const guideline = { observational_article: "STROBE", trial_article: "CONSORT", diagnostic_accuracy_article: "STARD", qualitative_article: "SRQR" } as const;
    for (const [id, g] of Object.entries(guideline)) {
      expect(getTemplate(id as keyof typeof guideline).name, id).toContain(`(${g})`);
      expect(templates).toContain(`(${g})`);
    }
    for (const id of ["systematic_review", "case_report", "original_article", "narrative_review", "conference_abstract"] as const) expect(getTemplate(id).id).toBe(id);

    const journals = answer("manuscript-builder", /journals/).split(", among others")[0].split(/, | and /);
    expect(journals).toHaveLength(10);
    for (const j of [...journals, "The BMJ", "PLOS ONE", "BMC Public Health"]) expect(JOURNALS.some((x) => x.name === j), j).toBe(true);

    const checklists = answer("manuscript-builder", /checklists/);
    for (const c of CHECKLISTS.filter((x) => !x.supersededBy)) expect(checklists, c.name).toMatch(new RegExp(`\\b${c.name} for `));
  });
});

describe("preparing data on the Data Studio page", () => {
  it("shows an example the app answers itself, with the counts it gets", () => {
    const made = demoPrepare();
    expect(made.names).toEqual(["cataract_either"]);
    expect(made.counts.reduce((s, c) => s + c.n, 0)).toBe(180);
    expect(made.rows.map((r) => r.made)).toEqual([1, 0, null, 1]);
  });
});

import { describe, expect, it } from "vitest";
import { categoryFromSearch, countByCategory, searchGuides, type GuideCard } from "../browse";

const G = (over: Partial<GuideCard>): GuideCard => ({ slug: "s", title: "T", summary: "S", category: "methodology", keywords: [], minutes: 5, featured: false, updatedOn: "2026-11-12", tools: [], ...over });
const name = (id: string) => ({ methodology: "Research Methodology", biostatistics: "Biostatistics" })[id] ?? id;

const GUIDES = [
  G({ slug: "protocol", title: "How to write a research protocol", summary: "Plan a study.", category: "methodology", keywords: ["SPIRIT", "objectives"] }),
  G({ slug: "sample", title: "How to calculate sample size", summary: "Work out how many participants.", category: "biostatistics", keywords: ["power", "prevalence"] }),
  G({ slug: "pvalue", title: "Understanding p-values", summary: "What a p-value is, and a confidence interval.", category: "biostatistics", keywords: ["significance"] }),
];

describe("searching guides", () => {
  it("returns everything with no query and filters by category", () => {
    expect(searchGuides(GUIDES, "", "all", name)).toHaveLength(3);
    expect(searchGuides(GUIDES, "", "biostatistics", name).map((g) => g.slug)).toEqual(["sample", "pvalue"]);
  });
  it("requires every word to match, in title, summary, keywords or category name", () => {
    expect(searchGuides(GUIDES, "sample size", "all", name).map((g) => g.slug)).toEqual(["sample"]);
    expect(searchGuides(GUIDES, "spirit", "all", name).map((g) => g.slug)).toEqual(["protocol"]);
    expect(searchGuides(GUIDES, "biostatistics", "all", name)).toHaveLength(2);
    expect(searchGuides(GUIDES, "sample xyzzy", "all", name)).toEqual([]);
  });
  it("ranks a title match above a summary match, and ignores case and punctuation", () => {
    const r = searchGuides(GUIDES, "P-Value!", "all", name);
    expect(r[0].slug).toBe("pvalue");
  });
  it("combines the query with the category", () => {
    expect(searchGuides(GUIDES, "how to", "methodology", name).map((g) => g.slug)).toEqual(["protocol"]);
  });
});

describe("categories", () => {
  it("counts guides per category", () => {
    expect(countByCategory(GUIDES)).toEqual({ methodology: 1, biostatistics: 2 });
  });
  it("reads the category from the address and ignores anything unknown", () => {
    const valid = ["methodology", "biostatistics"];
    expect(categoryFromSearch("?category=biostatistics", valid)).toBe("biostatistics");
    expect(categoryFromSearch("?category=nope", valid)).toBe("all");
    expect(categoryFromSearch("", valid)).toBe("all");
  });
});

import { findGuides, isGuideQuestion, questionGuides } from "../browse";
import { readGuidePick } from "../guide-pick";

describe("a study question in the guide search", () => {
  const SIZE = G({ slug: "size", title: "How to calculate sample size", tools: ["sample-size-calculator", "sample-size-proportion", "sample-size-two-proportions", "nonresponse-adjustment"] });
  const TESTS = G({ slug: "tests", title: "Choosing a statistical test", category: "biostatistics", tools: ["two-sample-t-test", "paired-t-test", "one-way-anova", "chi-square-calculator", "simple-logistic-regression"] });
  const DESIGN = G({ slug: "design", title: "How to choose a study design", tools: ["study-design-assistant", "odds-ratio-calculator", "relative-risk-calculator"] });
  const LIT = G({ slug: "lit", title: "How to conduct a literature review", category: "literature-reviews", tools: ["literature-explorer", "reference-manager"] });
  const PROTO = G({ slug: "proto", title: "How to write a research protocol", tools: ["protocol-builder", "consent-ethics-template-builder"] });
  const all = [SIZE, TESTS, DESIGN, LIT, PROTO];
  const first = (q: string) => questionGuides(all, q)[0]?.slug;

  it("finds the guide by what the question asks, though no guide's words all match", () => {
    expect(first("how many participants do I need to estimate glaucoma prevalence")).toBe("size");
    expect(first("compare mean pressure between three hospitals")).toBe("tests");
    expect(first("is smoking associated with cataract")).toBe("tests");
    expect(first("find papers on trachoma in East Africa")).toBe("lit");
    expect(first("getting ethics approval and consent for my study")).toBe("proto");
  });
  it("is used only when the ordinary search finds nothing", () => {
    expect(findGuides(all, "sample size", "all", () => "")).toMatchObject({ asQuestion: false });
    const r = findGuides(all, "how many participants do I need", "all", () => "");
    expect(r.asQuestion).toBe(true);
    expect(r.results[0].slug).toBe("size");
    expect(isGuideQuestion("regression")).toBe(false);
  });
});

describe("the AI guide pick", () => {
  const guides = [{ slug: "how-to-calculate-sample-size", title: "How to calculate sample size", summary: "s", tools: ["sample-size-calculator"] }];
  it("links only to a listed guide and a real tool", () => {
    expect(readGuidePick({ guide: "how-to-calculate-sample-size", tool: "sample-size-two-proportions", reason: "Two groups." }, guides)).toEqual({
      guide: { slug: "how-to-calculate-sample-size", title: "How to calculate sample size", href: "/resources/how-to-calculate-sample-size" },
      tool: { name: "Two Independent Proportions", href: "/tools/sample-size-two-proportions" }, reason: "Two groups.",
    });
    expect(readGuidePick({ guide: "made-up", tool: "none", reason: "" }, guides)).toMatchObject({ guide: null, tool: null });
  });
});

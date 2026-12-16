import { describe, expect, it } from "vitest";
import nextConfig from "../../../../next.config";
import sitemap from "@/app/sitemap";
import { SITE_URL } from "@/lib/site";
import { CALCULATORS, getCalculator, toolHref, ALL_TOOLS } from "../registry";
import { parseNumbers } from "../helpers";
import { SLUG_ALIASES, internalSlugFor, publicSlugFor } from "../aliases";
import { SEO_PAGES, TOOL_TITLES, allPublicToolSlugs, getSeoPage, toolDescription, toolForPublicSlug } from "../seo";
import { citations } from "@/components/tools/cite-tool";
import { ARTICLES } from "@/lib/resources/articles";

const REQUESTED = [
  "sample-size-calculator", "chi-square-calculator", "odds-ratio-calculator", "diagnostic-accuracy-calculator", "statistical-power-calculator",
  // Added from Search Console demand (December 2026).
  "relative-risk-calculator", "design-effect", "incidence-rate-calculator", "two-sample-t-test", "questionnaire-builder",
  // Pages Search Console showed near the first page of results (December 2026).
  "prevalence-calculator", "sample-size-cluster-trial", "sample-size-pre-post", "simple-logistic-regression", "nonresponse-adjustment", "sample-size-paired-means",
  // Second round from Search Console (10 December 2026).
  "sample-size-two-proportions", "statistical-power-two-means", "sample-size-cohort", "sample-size-diagnostic-accuracy", "research-question-builder", "sampling-strategy-assistant",
];

/** Everything a calculator shows for one set of inputs, as one string, so a worked example can be checked against it. */
const resultText = (slug: string, inputs: Record<string, string>) => {
  const t = getCalculator(slug)!;
  const raw = { ...Object.fromEntries(t.fields.map((f) => [f.id, f.default ?? ""])), ...inputs } as Record<string, string>;
  const parsed = parseNumbers(t.fields, raw);
  if ("error" in parsed) return `ERROR ${parsed.error}`;
  const r = t.run(parsed.n, raw);
  if ("error" in r && r.error) return `ERROR ${r.error}`;
  return JSON.stringify(r);
};

describe("search-friendly calculator pages", () => {
  it("has a dedicated page at every address that was asked for", () => {
    const slugs = allPublicToolSlugs();
    for (const s of REQUESTED) expect(slugs, s).toContain(s);
  });

  it("every page runs a calculator that exists, and slugs are unique", () => {
    expect(new Set(SEO_PAGES.map((p) => p.slug)).size).toBe(SEO_PAGES.length);
    for (const p of SEO_PAGES) {
      expect(getCalculator(p.tool), p.slug).toBeDefined();
      expect(toolForPublicSlug(p.slug)).toBe(p.tool);
    }
  });

  it("has a descriptive title, a meta description of sensible length, a heading and FAQs", () => {
    for (const p of SEO_PAGES) {
      expect(p.title.length, `${p.slug} title`).toBeGreaterThan(20);
      expect(p.title.length, `${p.slug} title`).toBeLessThanOrEqual(60);
      expect(p.description.length, `${p.slug} description`).toBeGreaterThanOrEqual(90);
      expect(p.description.length, `${p.slug} description`).toBeLessThanOrEqual(160);
      expect(p.h1.length).toBeGreaterThan(10);
      expect(p.faqs.length, p.slug).toBeGreaterThanOrEqual(4);
      expect(p.whenToUse.length).toBeGreaterThanOrEqual(2);
      expect(p.steps.length).toBeGreaterThanOrEqual(3);
      expect(p.interpret.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("gives the near-first-page calculators full landing content on their existing addresses", () => {
    for (const slug of REQUESTED.slice(-12)) {
      const p = getSeoPage(slug)!;
      expect(p, slug).toBeDefined();
      expect(p.tool, slug).toBe(slug);
      expect(TOOL_TITLES[slug], slug).toBeUndefined();
    }
  });

  it("gives the pages people search formulas for a named formula and a worked example", () => {
    const formulaPages = [
      "sample-size-calculator", "relative-risk-calculator", "odds-ratio-calculator", "diagnostic-accuracy-calculator", "design-effect",
      "incidence-rate-calculator", "two-sample-t-test", "prevalence-calculator",
      "sample-size-two-proportions", "statistical-power-two-means", "sample-size-cohort", "sample-size-diagnostic-accuracy",
    ];
    for (const slug of formulaPages) {
      const p = getSeoPage(slug)!;
      expect(p.formulaName, slug).toMatch(/formula/i);
      expect(p.example, slug).toBeDefined();
    }
    // Builders keep their "How it works" box; a formula name there would mislabel it.
    for (const p of SEO_PAGES) if (getCalculator(p.tool)!.formulaLabel) expect(p.formulaName, p.slug).toBeUndefined();
  });

  it("works every example with the figures the calculator gives for the same inputs", () => {
    const withExamples = SEO_PAGES.filter((p) => p.example);
    expect(withExamples.length).toBeGreaterThanOrEqual(14);
    for (const p of withExamples) {
      const ex = p.example!;
      const fields = getCalculator(p.tool)!.fields.map((f) => f.id);
      for (const id of Object.keys(ex.inputs)) expect(fields, `${p.slug} input ${id}`).toContain(id);
      expect(ex.steps.length, p.slug).toBeGreaterThanOrEqual(3);
      expect(ex.check.length, p.slug).toBeGreaterThan(0);
      const text = resultText(p.tool, ex.inputs);
      expect(text, p.slug).not.toMatch(/^ERROR/);
      for (const c of ex.check) expect(text, `${p.slug}: "${c}"`).toContain(JSON.stringify(c).slice(1, -1));
    }
  });

  it("only links to tools and guides that exist", () => {
    for (const p of SEO_PAGES) {
      for (const t of p.alsoTools) expect(getSeoPage(t) ?? getCalculator(t), `${p.slug} -> ${t}`).toBeDefined();
      for (const g of p.guides) expect(ARTICLES.some((a) => a.slug === g), `${p.slug} guide ${g}`).toBe(true);
    }
  });

  it("uses no em dashes in visible text", () => {
    const text = JSON.stringify(SEO_PAGES);
    expect(text).not.toMatch(/—/);
  });

  it("keeps the old internal address working through a permanent redirect, and lists only the new address", async () => {
    for (const [from, to] of Object.entries(SLUG_ALIASES)) {
      expect(getCalculator(from), from).toBeDefined();
      expect(publicSlugFor(from)).toBe(to);
      expect(internalSlugFor(to)).toBe(from);
      expect(allPublicToolSlugs()).toContain(to);
      expect(allPublicToolSlugs()).not.toContain(from);
    }
    const redirects = await nextConfig.redirects!();
    expect(redirects).toContainEqual({ source: "/tools/chi-square-test", destination: "/tools/chi-square-calculator", permanent: true });
    expect(redirects).toContainEqual({ source: "/tools/diagnostic-test-calculator", destination: "/tools/diagnostic-accuracy-calculator", permanent: true });
    expect(redirects).toContainEqual({ source: "/tools/sample-size-proportion", destination: "/tools/sample-size-calculator", permanent: true });
    expect(redirects).toContainEqual({ source: "/tools/statistical-power-two-proportions", destination: "/tools/statistical-power-calculator", permanent: true });
  });

  it("never has two public pages running the same calculator", () => {
    const tools = allPublicToolSlugs().map(toolForPublicSlug);
    expect(new Set(tools).size).toBe(tools.length);
  });

  it("gives every calculator page a search title and a meta description that fit in a result", () => {
    for (const slug of allPublicToolSlugs()) {
      const title = getSeoPage(slug)?.title ?? TOOL_TITLES[slug]?.title;
      expect(title, `${slug} has no search title`).toBeDefined();
      expect(title!.length, `${slug} title`).toBeLessThanOrEqual(60);
      expect(title!.length, `${slug} title`).toBeGreaterThan(20);
      const description = getSeoPage(slug)?.description ?? toolDescription(getCalculator(toolForPublicSlug(slug))!.summary);
      expect(description.length, `${slug} description`).toBeLessThanOrEqual(160);
    }
    for (const slug of Object.keys(TOOL_TITLES)) {
      expect(allPublicToolSlugs(), `${slug} is not a public calculator address`).toContain(slug);
      expect(getSeoPage(slug), `${slug} has landing content, so its title belongs there`).toBeUndefined();
    }
    expect(JSON.stringify(TOOL_TITLES)).not.toMatch(/—/);
  });

  it("gives copyable APA and Vancouver citations with the page address and the access date", () => {
    const [apa, vancouver] = citations("Relative Risk Calculator", "https://www.toprot.org/tools/relative-risk-calculator", new Date(2026, 11, 5));
    expect(apa.text).toBe("ToProt. (n.d.). Relative Risk Calculator [Web application]. Retrieved December 5, 2026, from https://www.toprot.org/tools/relative-risk-calculator");
    expect(vancouver.text).toBe("ToProt. Relative Risk Calculator [Internet]. [cited 2026 Dec 5]. Available from: https://www.toprot.org/tools/relative-risk-calculator");
    expect(citations("X", "u", null)[0].text).toContain("[date]");
  });

  it("gives every calculator exactly one public address, and tool links use it", () => {
    const slugs = allPublicToolSlugs();
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const c of CALCULATORS) expect(slugs).toContain(publicSlugFor(c.slug));
    const chi = ALL_TOOLS.find((t) => t.slug === "chi-square-test")!;
    expect(toolHref(chi)).toBe("/tools/chi-square-calculator");
  });
});

describe("sitemap, robots-related config and security headers", () => {
  it("lists the requested pages and the new addresses, not the old ones, with absolute URLs", () => {
    const urls = sitemap().map((e) => e.url);
    for (const s of REQUESTED) expect(urls).toContain(`${SITE_URL}/tools/${s}`);
    expect(urls).not.toContain(`${SITE_URL}/tools/chi-square-test`);
    expect(urls).not.toContain(`${SITE_URL}/tools/sample-size-proportion`);
    expect(urls).not.toContain(`${SITE_URL}/calculator`);
    expect(urls.every((u) => u.startsWith("https://"))).toBe(true);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("lists no guide that has not been published, and not the preview route", () => {
    const urls = sitemap().map((e) => e.url).join("\n");
    for (const a of ARTICLES.filter((x) => x.status !== "published")) expect(urls).not.toContain(`/resources/${a.slug}`);
    expect(urls).not.toContain("/resources/preview");
  });

  it("sends security headers on every route", async () => {
    const rules = await nextConfig.headers!();
    const h = Object.fromEntries(rules[0].headers.map((x) => [x.key, x.value]));
    expect(rules[0].source).toBe("/:path*");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["Referrer-Policy"]).toBeDefined();
    expect(h["Strict-Transport-Security"]).toContain("max-age=");
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import FeaturesPage from "../page";
import * as route from "../[slug]/page";
import { FEATURE_PAGES, featureHref, relatedFeatures } from "@/lib/features/pages";
import { PROJECT_STAGES } from "@/lib/features/stages";
import { FEATURES, SITE_URL } from "@/lib/site";
import { ALL_TOOLS } from "@/lib/tools/registry";

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
const render = async (slug: string) => renderToStaticMarkup(await route.default(params(slug)));
/** A page as it stands with no connections switched on. Drawn once for all the tests that only read it, because the drawings take a moment. */
const drawn = new Map<string, Promise<string>>();
const page = (slug: string) => { if (!drawn.has(slug)) drawn.set(slug, render(slug)); return drawn.get(slug)!; };
/** Text as it stands in the markup. */
const inHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
/** Switches on Zotero sync, Google Drive and OneDrive, as their server settings would. */
const switchOn = () => {
  vi.stubEnv("SECRETS_KEY", Buffer.alloc(32, 7).toString("base64"));
  for (const k of ["GOOGLE_DRIVE_CLIENT_ID", "GOOGLE_DRIVE_CLIENT_SECRET", "GOOGLE_PICKER_API_KEY", "GOOGLE_CLOUD_PROJECT_NUMBER", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"]) vi.stubEnv(k, "x");
};
afterEach(() => vi.unstubAllEnvs());
const jsonLd = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Record<string, unknown>);

describe("the feature page route", () => {
  it("builds every page with the site and refuses any other address", async () => {
    expect(route.dynamicParams).toBe(false);
    expect(route.generateStaticParams()).toEqual(FEATURE_PAGES.map((p) => ({ slug: p.slug })));
    await expect(route.default(params("nope"))).rejects.toThrow(/NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/);
    expect(await route.generateMetadata(params("nope"))).toEqual({});
  });

  it("gives each page its own title, description, canonical address and share details", async () => {
    for (const p of FEATURE_PAGES) {
      const meta = await route.generateMetadata(params(p.slug));
      expect(meta.title).toBe(p.title);
      expect(meta.description).toBe(p.description);
      expect(meta.alternates?.canonical).toBe(featureHref(p.slug));
      expect(meta.openGraph).toMatchObject({ url: featureHref(p.slug), title: `${p.title} | ToProt`, description: p.description });
      expect(meta.twitter).toMatchObject({ card: "summary_large_image" });
    }
  });

  it("shows the recording where there is one, the questions, a sign-up button and the related links", async () => {
    for (const p of FEATURE_PAGES) {
      const html = await page(p.slug);
      expect(html.match(/<h1/g), p.slug).toHaveLength(1);
      if (p.clip) expect(html).toContain(p.clip.src);
      else expect(html, `${p.slug} promises a recording`).not.toMatch(/<video|See it in the app/);
      for (const s of p.steps) expect(html, p.slug).toContain(inHtml(s.text));
      expect(html.match(/href="\/register"/g)!.length, `${p.slug} sign-up`).toBeGreaterThanOrEqual(2);
      for (const f of relatedFeatures(p)) expect(html, `${p.slug} -> ${f.href}`).toContain(`href="${f.href}"`);
      const tools = html.slice(html.indexOf("Free calculators and tools"), html.indexOf(p.closing));
      expect([...tools.matchAll(/href="\/tools\/([^"]+)"/g)].map((m) => m[1]), p.slug).toEqual(p.calculators);
      expect(html.match(/<details/g), p.slug).toHaveLength(p.faqs.length);
    }
  });

  it("draws every point in its list, each with a description for screen readers", async () => {
    for (const p of FEATURE_PAGES) {
      const html = await page(p.slug), panels = html.slice(html.indexOf("see how it connects"), html.indexOf(p.clip ? "See it in the app" : ">How it works<"));
      for (const d of p.does) for (const t of [d.title, d.text]) expect(panels, `${p.slug}: ${d.id}`).toContain(inHtml(t));
      // A chart inside a drawing has a short label of its own, so only the full descriptions count.
      expect([...panels.matchAll(/role="img" aria-label="([^"]{40,})"/g)].length, p.slug).toBeGreaterThanOrEqual(p.does.length);
      expect(html, `${p.slug} shows a value that is missing`).not.toMatch(/undefined|NaN|\[object Object\]/);
    }
  });

  it("shows the feature as one stage of a project, or beside all of them, with the other stages a link away", async () => {
    for (const p of FEATURE_PAGES) {
      const html = await page(p.slug);
      const fits = html.slice(html.indexOf('id="fits"'), html.indexOf("Questions people ask"));
      expect(html, p.slug).toContain('href="#fits"');
      const places = PROJECT_STAGES.map((s) => fits.indexOf(`>${s.name}<`));
      expect(Math.min(...places), `${p.slug}: a stage is missing`).toBeGreaterThan(0);
      expect(places, `${p.slug}: stages out of order`).toEqual([...places].sort((a, b) => a - b));

      const marked = fits.split("<li").filter((li) => li.includes('aria-current="step"'));
      expect(marked, p.slug).toHaveLength(p.stage === "every" ? 0 : 1);
      if (p.stage === "every") for (const line of Object.values(p.atStage!)) expect(fits, p.slug).toContain(inHtml(line));
      else {
        expect(marked[0]).toContain(`>${PROJECT_STAGES.find((s) => s.id === p.stage)!.name}<`);
        expect(marked[0]).toContain("You are here");
      }
      for (const s of PROJECT_STAGES.filter((x) => x.slug)) {
        if (s.id === p.stage) expect(fits, `${p.slug} links to itself`).not.toContain(`href="${featureHref(s.slug!)}"`);
        else expect(fits, `${p.slug} -> ${s.slug}`).toContain(`href="${featureHref(s.slug!)}"`);
      }
      for (const t of [p.fits, ...p.comesIn, ...p.goesOn]) expect(fits, p.slug).toContain(inHtml(t));
    }
  });

  it("starts a project from every one of its own sign-up buttons", async () => {
    for (const p of FEATURE_PAGES) {
      const buttons = [...(await page(p.slug)).matchAll(/<a[^>]*href="\/register"[^>]*>([^<]*)/g)].map((m) => m[1]).filter((t) => t !== "Get started");
      expect(buttons, p.slug).toEqual(["Start a free project", "Start a free project", "Start a free project"]);
    }
  });

  it("opens the assistant's page with a question box that works as a plain form", async () => {
    const html = await page("ai-assistant"), form = html.slice(html.indexOf("<form"), html.indexOf("</form>"));
    expect(form).toMatch(/^<form[^>]* action="\/ask" method="get"/);
    expect(form).toMatch(/<textarea[^>]*name="q"/);
    expect(form).toContain("Search and answer");
    expect(html).toContain("Your first question is free with an account.");
    expect(html.replace(/<[^>]+>/g, "")).toContain("An AI research assistant that shows its sources");
    for (const p of FEATURE_PAGES.filter((x) => x.slug !== "ai-assistant")) expect(await page(p.slug), p.slug).not.toContain('action="/ask"');
  });

  it("opens the Protocol Builder's page with a title box that works as a plain form", async () => {
    const html = await page("protocol-builder"), form = html.slice(html.indexOf("<form"), html.indexOf("</form>"));
    expect(form).toMatch(/^<form[^>]* action="\/start-protocol" method="get"/);
    expect(form).toMatch(/<textarea[^>]*name="title"/);
    expect(form).toContain("Start my protocol");
    expect(html.replace(/<[^>]+>/g, "")).toContain("Write your research protocol, section by section");
    for (const p of FEATURE_PAGES.filter((x) => x.slug !== "protocol-builder")) expect(await page(p.slug), p.slug).not.toContain('action="/start-protocol"');
  });

  it("names Zotero sync and the cloud drives only while they are switched on", async () => {
    vi.stubEnv("SECRETS_KEY", "");
    for (const p of FEATURE_PAGES) expect(await render(p.slug), p.slug).not.toMatch(/Zotero sync|Google Drive|OneDrive|\{drives\}/);
    switchOn();
    for (const p of FEATURE_PAGES) expect(await render(p.slug), p.slug).toContain("Google Drive and OneDrive");
  });

  it("describes the page in structured data, with the same questions as on screen", async () => {
    for (const p of FEATURE_PAGES) {
      const [app, crumbs, faq] = jsonLd(await page(p.slug));
      expect(app).toMatchObject({ "@type": "WebApplication", url: `${SITE_URL}${featureHref(p.slug)}`, description: p.description, isPartOf: { name: "ToProt", url: SITE_URL } });
      expect(crumbs).toMatchObject({ "@type": "BreadcrumbList" });
      expect((crumbs.itemListElement as { item: string }[]).map((i) => i.item)).toEqual([`${SITE_URL}/features`, `${SITE_URL}${featureHref(p.slug)}`]);
      expect(faq["@type"]).toBe("FAQPage");
      expect((faq.mainEntity as { name: string }[]).map((q) => q.name)).toEqual(p.faqs.map((f) => f.q));
    }
  });
});

describe("/features", () => {
  const html = renderToStaticMarkup(FeaturesPage());
  /** The markup of one section, from its anchor to the next feature's. */
  const section = (slug: string) => { const at = html.indexOf(`id="${slug}"`); return html.slice(at, Math.min(...FEATURES.map((f) => html.indexOf(`id="${f.slug}"`)).filter((i) => i > at), html.length)); };

  it("keeps an anchor for every feature, because other pages link to them", () => {
    for (const f of FEATURES) expect(html.split(`id="${f.slug}"`).length - 1, f.slug).toBe(1);
  });

  it("has every page and section that the tool directory links to, and the page where a feature has one", () => {
    const links = ALL_TOOLS.flatMap((t) => (t.href?.startsWith("/features") ? [{ tool: t.slug, href: t.href }] : []));
    expect(links.length).toBeGreaterThan(5);
    for (const { tool, href } of links) {
      const anchor = href.split("#")[1];
      if (!anchor) { expect(FEATURE_PAGES.map((p) => featureHref(p.slug)), tool).toContain(href); continue; }
      expect(html.includes(`id="${anchor}"`), `${tool} links to ${href}, which is not there`).toBe(true);
      expect(FEATURE_PAGES.some((p) => p.section === anchor), `${tool} links to ${href}, but that feature has its own page`).toBe(false);
    }
  });

  it("links each section to its feature's own page, and folds the details of a feature that has none", () => {
    for (const p of FEATURE_PAGES) expect(section(p.section), p.slug).toContain(`href="${featureHref(p.slug)}"`);
    expect(section("questionnaire-builder")).toContain('href="/tools/questionnaire-builder"');
    const folded = [...html.matchAll(/<details[\s\S]*?<\/details>/g)].map((m) => m[0]).join("");
    for (const f of FEATURES) {
      expect(html, f.slug).toContain(inHtml(f.summary));
      expect(!!f.details, `${f.slug} needs a page of its own or details`).toBe(f.slug === "academic-editor" || !(FEATURE_PAGES.some((p) => p.section === f.slug) || f.slug === "questionnaire-builder"));
      for (const d of f.details ?? []) expect(folded, f.slug).toContain(inHtml(d));
    }
  });

  it("draws its larger features, each with a description for screen readers", () => {
    expect([...html.matchAll(/role="img" aria-label="([^"]{40,})"/g)].length).toBeGreaterThanOrEqual(12);
    expect(html).not.toMatch(/undefined|NaN|\[object Object\]/);
  });

  it("names Zotero sync and the cloud drives only while they are switched on", () => {
    const sync = "Connect a project to your Zotero library", drives = "You can also save documents to Google Drive or OneDrive.";
    vi.stubEnv("SECRETS_KEY", "");
    const off = renderToStaticMarkup(FeaturesPage());
    expect(off).not.toContain(sync);
    expect(off).not.toContain("You can also save documents to");
    switchOn();
    const on = renderToStaticMarkup(FeaturesPage());
    expect(on).toContain(sync);
    expect(on).toContain(drives);
  });
});

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { featureHref } from "@/lib/features/pages";
import { PROJECT_STAGES } from "@/lib/features/stages";
import { FEATURES } from "@/lib/site";
import { publicSlugFor } from "@/lib/tools/aliases";
import { DIRECTORY } from "@/lib/tools/directory";
import { CALCULATORS } from "@/lib/tools/registry";
import { SEO_PAGES, getSeoPage } from "@/lib/tools/seo";
import * as route from "../[slug]/page";

// Signed out, the frame shows the page as it is.
vi.mock("@/components/app/signed-in-frame", () => ({ SignedInFrame: ({ children }: { children: ReactNode }) => children }));

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
/** The page's own area, without the site's header and footer. */
const main = async (slug: string) => {
  const html = renderToStaticMarkup(await route.default(params(slug)));
  return html.slice(html.indexOf("<main"), html.indexOf("</main>"));
};
const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);
const headings = (html: string) => [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((m) => decode(m[1]));
const pages = route.generateStaticParams().map((p) => p.slug);

const BUILDER = "questionnaire-builder";

// The Questionnaire Builder's page once said "It runs in your browser and needs no account", while its Build button asked for one.
describe("a tool that needs an account says so", () => {
  /** Flat statements that no account is needed. Never true of a tool with requiresAccount. */
  const NONE_NEEDED = /\bno (?:account|sign-?\s?up|sign-?\s?in|log-?\s?in|registration)\b|\b(?:do|does)(?: not|n't) (?:need|require)\b[^.]{0,30}\baccount\b|\b(?:account|registration|sign-?up) (?:is |are )?not (?:needed|required|necessary)\b|\bwithout (?:signing (?:in|up)|logging in|registering|registration)\b/i;
  /** What needs the account, in the same sentence as "needs a free account". */
  const WHAT_NEEDS_IT = /\b(?:build|calculat|export|download)\w*\b[^.]*\bneeds? a free account\b/i;
  /** The texts that claim no account is needed. One may say what works without an account, if it also says what needs one. */
  const wrong = (texts: string[]) => texts.filter((t) => NONE_NEEDED.test(t) || (/\bwithout an account\b/i.test(t) && !WHAT_NEEDS_IT.test(t)));

  /** Everything the tool says about itself: its page, search result and structured data, and its entries on /tools and /features. */
  async function textsOf(tool: (typeof CALCULATORS)[number]): Promise<string[]> {
    const slug = publicSlugFor(tool.slug);
    const html = renderToStaticMarkup(await route.default(params(slug)));
    const data = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => strings(JSON.parse(m[1])));
    const blocks = (await main(slug)).split(/<\/?(?:p|li|dt|dd|h[1-6]|div|section|label|button|option|textarea)\b[^>]*>/).map((b) => decode(b.replace(/<[^>]+>/g, "")).trim());
    return [...blocks, ...data, ...strings(await route.generateMetadata(params(slug))), ...strings(DIRECTORY.find((d) => d.slug === tool.slug)), ...strings(FEATURES.find((f) => f.slug === tool.slug))].filter(Boolean);
  }

  it("recognises the claim, and allows a text that says what works before signing in", () => {
    for (const claim of [
      "Yes. It runs in your browser and needs no account. A free account is needed only to save the questions into a study protocol.",
      "Free, no account needed.", "You do not need an account.", "An account is not required.", "Use it without signing up.", "Works without an account.",
    ]) expect(wrong([claim]), claim).toEqual([claim]);
    expect(wrong(["You can write the questions without an account. Building the questionnaire needs a free account."])).toEqual([]);
  });

  it("claims nowhere that no account is needed, and says what needs one", async () => {
    const tools = CALCULATORS.filter((c) => c.requiresAccount);
    expect(tools.map((t) => t.slug)).toContain(BUILDER);
    for (const tool of tools) {
      const texts = await textsOf(tool);
      expect(texts.length, tool.slug).toBeGreaterThan(20);
      expect(wrong(texts), tool.slug).toEqual([]);
      expect(texts.some((t) => WHAT_NEEDS_IT.test(t)), `${tool.slug} does not say what needs a free account`).toBe(true);
    }
  });
});

describe("the Questionnaire Builder's page", () => {
  const seo = getSeoPage(BUILDER)!;
  const study = seo.study!;

  it("keeps the address, search title and heading that people already find", async () => {
    expect(pages).toContain(BUILDER);
    expect(await route.generateMetadata(params(BUILDER))).toMatchObject({ title: "Free Questionnaire Builder for Research Surveys", alternates: { canonical: "/tools/questionnaire-builder" } });
    expect(await main(BUILDER)).toMatch(/<h1[^>]*>Questionnaire Builder for Research<\/h1>/);
  });

  it("puts the builder first, then what it makes and does, what comes next, where it fits, the questions and the help", async () => {
    const html = await main(BUILDER);
    const order = ['aria-label="Questionnaire Builder inputs"', study.pointer.slice(0, 40), "What Build makes", study.does[0].title, study.does.at(-1)!.title, 'id="after"', 'id="fits"', "Frequently asked questions", "Help with this builder", "When to use this builder", "Related builders"].map((x) => html.indexOf(x));
    expect(Math.min(...order), `missing: ${order}`).toBeGreaterThan(0);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain('href="#after"');
  });

  it("calls itself a builder, never a calculator", async () => {
    const html = await main(BUILDER);
    expect(headings(html)).toEqual(expect.arrayContaining(["Help with this builder", "Related builders", "Cite this builder"]));
    expect(html).toContain("If you used this builder in a protocol, thesis or paper");
    expect(html).not.toMatch(/calculator\b(?!-)/i);
  });

  it("shows what happens to the responses, with the recording and a way to Data Studio and the plans", async () => {
    const html = await main(BUILDER);
    const after = html.slice(html.indexOf('id="after"'), html.indexOf('id="fits"'));
    for (const s of study.after.steps) expect(decode(after)).toContain(s.text);
    for (const href of [featureHref("data-studio"), "/pricing"]) expect(after).toContain(`href="${href}"`);
    expect(after).toContain(study.after.clip.src);
    for (const f of [study.after.clip.src, study.after.clip.poster]) expect(existsSync(join(process.cwd(), "public", f)), f).toBe(true);
  });

  it("draws what the builder does, each with a description for screen readers, and keeps the help text on the page", async () => {
    const html = await main(BUILDER), drawn = decode(html);
    for (const d of study.does) for (const t of [d.title, d.text]) expect(drawn, d.id).toContain(t);
    expect([...html.matchAll(/role="img" aria-label="([^"]{40,})"/g)].length).toBeGreaterThanOrEqual(study.does.length + study.after.steps.length + 1);
    for (const t of [...seo.whenToUse, ...seo.steps, ...seo.interpret, ...seo.faqs.flatMap((f) => [f.q, f.a])]) expect(drawn).toContain(t);
    expect(html).not.toMatch(/undefined|NaN|\[object Object\]/);
  });

  it("marks its stage in the project, with the other stages a link away and a button that starts a project", async () => {
    const html = await main(BUILDER);
    const fits = html.slice(html.indexOf('id="fits"'), html.indexOf("Frequently asked questions"));
    const marked = fits.split("<li").filter((li) => li.includes('aria-current="step"'));
    expect(marked).toHaveLength(1);
    expect(marked[0]).toContain(">Research execution<");
    for (const s of PROJECT_STAGES.filter((x) => x.slug && x.id !== study.place.stage)) expect(fits, s.name).toContain(`href="${featureHref(s.slug!)}"`);
    for (const t of [study.place.fits, study.place.paths!, ...study.place.comesIn, ...study.place.goesOn]) expect(decode(fits)).toContain(t);
    expect(fits).toMatch(/href="\/register"[^>]*>Start a free project</);
  });

  it("leaves the new parts off paper, because people print the questionnaire from this page", async () => {
    const html = await main(BUILDER);
    for (const part of ["What Build makes", study.does[0].title, 'id="after"', "Frequently asked questions"]) {
      const before = html.slice(0, html.indexOf(part)), open = [...before.matchAll(/<(aside|div|section)\b([^>]*)>|<\/(?:aside|div|section)>/g)].reduce<string[]>((o, m) => (m[1] ? [...o, m[2]] : o.slice(0, -1)), []);
      expect(open.some((a) => a.includes("print:hidden")), part).toBe(true);
    }
    expect(html).toMatch(/<p class="[^"]*print:hidden[^"]*">Ready to collect answers\?/);
  });
});

describe("the calculators' pages", () => {
  it("are still called calculators and have none of the Questionnaire Builder's parts", async () => {
    expect(SEO_PAGES.filter((p) => p.study || p.noun).map((p) => p.slug)).toEqual([BUILDER]);
    for (const slug of pages.filter((s) => s !== BUILDER)) {
      const html = await main(slug);
      expect(headings(html), slug).toContain("Cite this calculator");
      if (getSeoPage(slug)) expect(headings(html), slug).toEqual(expect.arrayContaining(["When to use this calculator", "Related calculators"]));
      expect(html, slug).not.toMatch(/id="(?:after|fits)"|href="#after"|this builder/);
    }
  });
});

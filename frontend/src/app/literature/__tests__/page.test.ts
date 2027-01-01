import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LITERATURE } from "@/lib/features/literature";
import LiteraturePage, { metadata } from "../page";

const getCurrentProfile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile }));
vi.mock("@/components/app/signed-in-frame", () => ({ SignedInFrame: ({ children }: { children: ReactNode }) => children }));
// The search stands in: given the top of the visitor's page, it draws the headline as the real one does (components/literature/__tests__).
vi.mock("@/components/literature/explorer", () => ({ LiteratureExplorer: ({ top }: { top?: { title: string } }) => createElement("form", { "aria-label": "Search" }, top && createElement("h1", null, top.title)) }));
// The page is drawn on every visit. A file read then works on a computer with the whole project, and can fail on the server.
vi.mock("node:fs", async (original) => {
  const refuse = () => { throw new Error("The Literature page read a file while it was drawn."); };
  const fs = { ...(await original<typeof import("node:fs")>()), readFileSync: refuse, readdirSync: refuse };
  return { ...fs, default: fs };
});

const render = async () => renderToStaticMarkup(await LiteraturePage({}));
const inHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const jsonLd = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Record<string, unknown>);

describe("/literature", () => {
  beforeEach(() => getCurrentProfile.mockResolvedValue(null));

  it("gives a visitor the search first, then what happens to a paper, the recording, its place in a study and questions", async () => {
    const html = await render(), order = ['aria-label="Search"', LITERATURE.intro.title, LITERATURE.watch.title, "Where this fits in your study", "Questions people ask", "Where to go next"];
    const at = order.map((t) => html.indexOf(t));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain(LITERATURE.watch.clip.src);
    expect(html).toContain('href="/register"');
    for (const n of LITERATURE.next) expect(html).toContain(`href="${n.href}"`);
    expect(html, "a value is missing").not.toMatch(/undefined|NaN|\[object Object\]/);
  });

  it("draws every point, each with a description for screen readers", async () => {
    const html = await render(), pictures = html.slice(html.indexOf(LITERATURE.intro.title), html.indexOf(LITERATURE.watch.title));
    for (const d of LITERATURE.does) for (const t of [d.title, d.text]) expect(pictures, d.id).toContain(inHtml(t));
    expect([...pictures.matchAll(/role="img" aria-label="([^"]{40,})"/g)].length).toBeGreaterThanOrEqual(LITERATURE.does.length);
  });

  it("describes itself in structured data, with the same questions as on screen", async () => {
    const [app, faq] = jsonLd(await render());
    expect(app).toMatchObject({ "@type": "WebApplication", description: metadata.description, featureList: LITERATURE.does.map((d) => d.title) });
    expect(faq).toMatchObject({ "@type": "FAQPage", mainEntity: LITERATURE.faqs.map((f) => ({ name: f.q, acceptedAnswer: { text: f.a } })) });
  });

  it("gives someone signed in the search alone", async () => {
    getCurrentProfile.mockResolvedValue({ role: "student" });
    const html = await render();
    expect(html).toContain('aria-label="Search"');
    for (const t of [LITERATURE.intro.title, LITERATURE.watch.title, "Where this fits in your study", "Questions people ask"]) expect(html, t).not.toContain(t);
    expect(jsonLd(html).map((d) => d["@type"])).toEqual(["WebApplication"]);
  });

  it("treats an account that has not finished signing up as a visitor, as the frame around the page does", async () => {
    getCurrentProfile.mockResolvedValue({ role: null });
    expect(await render()).toContain(LITERATURE.intro.title);
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LITERATURE } from "@/lib/features/literature";
import { LiteratureExplorer } from "../explorer";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("@/app/literature/actions", () => ({}));
vi.mock("@/app/literature/question-actions", () => ({}));
vi.mock("@/app/library/actions", () => ({}));
vi.mock("@/app/studies/[id]/screening/actions", () => ({}));

const draw = (props: Parameters<typeof LiteratureExplorer>[0]) => renderToStaticMarkup(createElement(LiteratureExplorer, props));

describe("the search as the opening of the visitor's page", () => {
  it("shows a headline, one box that works as a plain form, example topics, and the filters folded", () => {
    const html = draw({ top: LITERATURE.top });
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html.replace(/<[^>]+>/g, "")).toContain(`${LITERATURE.top.title} ${LITERATURE.top.accent}`);
    const form = html.match(/<form[^>]*>/)![0];
    for (const attribute of ['action="/literature"', 'method="get"', 'aria-label="Search"']) expect(form).toContain(attribute);
    expect(html).toMatch(/<input[^>]*name="keywords"/);
    for (const topic of LITERATURE.top.examples) expect(html).toContain(`>${topic}</button>`);
    expect(html).toContain("Searches PubMed, Europe PMC and OpenAlex<");
    expect(html).toContain("More filters");
    expect(html).toMatch(/<div id="lit-filters" class="hidden"/);
  });

  it("names Semantic Scholar in the box only when it is searched by default", () => {
    expect(draw({ top: LITERATURE.top, s2Key: true })).toContain("Searches PubMed, Europe PMC, OpenAlex and Semantic Scholar<");
  });

  it("starts smaller when the address already holds a search, so the results are near the top", () => {
    const html = draw({ top: LITERATURE.top, searching: true });
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).not.toContain("Example searches");
    expect(html).not.toContain(LITERATURE.top.lead);
  });

  it("stays as it was for someone signed in", () => {
    const html = draw({});
    expect(html).not.toContain("<h1");
    expect(html).not.toContain("More filters");
    expect(html).toContain("Fields and filters");
    expect(html).toContain(">Keywords or a question</label>");
  });
});

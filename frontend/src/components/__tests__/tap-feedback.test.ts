/* eslint-disable react/no-children-prop -- components created with createElement for server rendering */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/pricing", useSearchParams: () => new URLSearchParams() }));
import { ButtonLink } from "../ds/button";
import { NavProgress } from "../nav-progress";

describe("tap feedback", () => {
  it("renders a button link as a plain link with no busy sign until it is pressed", () => {
    const out = renderToStaticMarkup(createElement(ButtonLink, { href: "/billing", children: "Choose Pro" }));
    expect(out).toContain('href="/billing"');
    expect(out).toContain("Choose Pro");
    expect(out).not.toContain("Opening");
    expect(out).toContain("data-own-loader");
  });
  it("shows no loader before any link is pressed", () => {
    expect(renderToStaticMarkup(createElement(NavProgress))).not.toContain("Opening page");
  });
});

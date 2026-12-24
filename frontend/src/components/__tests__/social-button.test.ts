import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OrcidButtonLink, SOCIAL_BUTTON } from "@/components/auth/social-button";

describe("ORCID sign-in button", () => {
  it("shows ORCID's green iD icon and the same look as the Google button", () => {
    const html = renderToStaticMarkup(createElement(OrcidButtonLink, { href: "/auth/orcid/start", children: "Sign in with ORCID" }));
    expect(html).toContain('fill="#A6CE39"');
    expect(html).toContain('href="/auth/orcid/start"');
    expect(html).toContain("Sign in with ORCID");
    expect(html).toContain(SOCIAL_BUTTON.split(" ")[0]);
    expect(SOCIAL_BUTTON).toContain("border-[#747775]");
  });
});

import { describe, expect, it } from "vitest";
import { checkDraft, factsHash, userContent, type Draft, type DraftContext } from "../draft";

const ctx: DraftContext = { id: "L1", full_name: "jane DOE", position: "phd_candidate", institution: "Makerere University", discipline: "Epidemiology", country: "UG", score: 80,
  facts: [{ id: "f1", category: "publication", text: "Trachoma in Karamoja (2025)", source_url: "https://doi.org/10.1/a" }] };
const good: Draft = {
  subject: "Your trachoma work in Karamoja", body: "Dear Jane,\n\nYour 2025 paper on trachoma in Karamoja caught my eye. ToProt helps doctoral researchers build protocols and analyse data. Try it free at {link}.\n\nBest regards,",
  follow_up_subject: "One more thing", follow_up_body: "Hello Jane, ToProt also manages references. See {link}.\n\nBest regards,", facts_used: ["f1"],
};

describe("draft prompt and checks", () => {
  it("gives the model only the record and verified facts, wrapped as untrusted data", () => {
    const u = userContent(ctx);
    expect(u).toContain("<untrusted_content>");
    expect(u).toContain("First name: jane");
    expect(u).toContain("id f1 [publication] Trachoma in Karamoja (2025) (https://doi.org/10.1/a)");
  });

  it("changes the cache key when a fact changes, and only then", () => {
    expect(factsHash(ctx)).toBe(factsHash({ ...ctx, score: 10 }));
    expect(factsHash(ctx)).not.toBe(factsHash({ ...ctx, facts: [...ctx.facts, { id: "f2", category: "project", text: "x", source_url: "https://e.org" }] }));
  });

  it("accepts a draft that cites given facts and keeps {link} once", () => {
    expect(checkDraft(good, ctx)).toEqual({ errors: [], warnings: [] });
  });

  it("refuses unknown facts, no facts, missing or repeated {link}, and links or addresses", () => {
    expect(checkDraft({ ...good, facts_used: ["f9"] }, ctx).errors).toContain("cites a fact it was not given");
    expect(checkDraft({ ...good, facts_used: [] }, ctx).errors).toContain("cites no verified fact");
    expect(checkDraft({ ...good, body: good.body.replace("{link}", "toprot") }, ctx).errors).toContain("body must contain {link} exactly once");
    expect(checkDraft({ ...good, follow_up_body: "{link} {link}" }, ctx).errors).toContain("follow-up must contain {link} exactly once");
    expect(checkDraft({ ...good, body: `${good.body} https://evil.example` }, ctx).errors).toContain("body contains a link or an address");
    expect(checkDraft({ ...good, body: `${good.body} write to x@y.org` }, ctx).errors).toContain("body contains a link or an address");
  });

  it("flags stock phrases, exclamation marks and numbers that are not in the facts", () => {
    const w = checkDraft({ ...good, body: `I came across your impressive profile! Your 14 papers {link}` }, ctx).warnings;
    expect(w).toContain("Uses a stock phrase.");
    expect(w).toContain("Has an exclamation mark.");
    expect(w.join(" ")).toContain("Mentions 14");
  });
});

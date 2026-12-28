import { describe, expect, it } from "vitest";
import {
  assemble, checkMesh, cleanFreeText, cleanMesh, keywordQuery, matchDescriptor, meshLookupUrl, pubmedQuery, questionNote, recheck,
  type BuiltConcept, type MeshCheck, type QuestionQueryOutput,
} from "../question-query";
import { logEntries } from "../explorer-state";

const out: QuestionQueryOutput = {
  framework: "CoCoPop",
  concepts: [
    { role: "Condition", label: "Diabetic retinopathy", mesh: ["Diabetic Retinopathy", "Made Up Heading"], freeText: ["diabetic retinopath*", "DR", "retinopathy"], useInSearch: true },
    { role: "Population", label: "Adults with type 2 diabetes", mesh: ["Diabetes Mellitus, Type 2"], freeText: ["type 2 diabetes", "T2DM", "type 2 diabetes"], useInSearch: true },
    { role: "Setting", label: "Uganda", mesh: ["Uganda"], freeText: ["Uganda*"], useInSearch: true },
    { role: "Outcome", label: "Prevalence", mesh: ["Prevalence"], freeText: ["prevalence"], useInSearch: false },
  ],
  note: null,
};

const found = (term: string, heading = term): MeshCheck => ({ term, status: "found", heading });

describe("cleaning the AI's terms", () => {
  it("removes query syntax and keeps truncation only after 4 letters", () => {
    expect(cleanFreeText('"cataract*"[tiab]')).toBe("cataract* tiab");
    expect(cleanFreeText("eye*")).toBe("eye");
    expect(cleanFreeText("ca*ta")).toBe("cata");
    expect(cleanFreeText("OR")).toBe("");
    expect(cleanFreeText("  (( ))  ")).toBe("");
    expect(cleanFreeText("age-related cataract")).toBe("age-related cataract");
  });
  it("strips field tags from MeSH names", () => {
    expect(cleanMesh('"Cataract"[Mesh]')).toBe("Cataract");
    expect(cleanMesh("Diabetes Mellitus, Type 2")).toBe("Diabetes Mellitus, Type 2");
  });
});

describe("building the queries", () => {
  const checks = new Map<string, MeshCheck>([
    ["diabetic retinopathy", found("Diabetic Retinopathy")],
    ["made up heading", { term: "Made Up Heading", status: "missing" }],
    ["diabetes mellitus, type 2", found("Diabetes Mellitus, Type 2")],
    ["uganda", found("Uganda")],
    ["prevalence", found("Prevalence")],
  ]);
  const built = assemble("How common is diabetic retinopathy among adults with type 2 diabetes in Uganda?", out, checks);

  it("uses only MeSH headings that were found, and ANDs the searched concepts", () => {
    expect(built.pubmed).toBe(
      '("Diabetic Retinopathy"[Mesh] OR "diabetic retinopath*"[tiab] OR DR[tiab] OR retinopathy[tiab])'
      + ' AND ("Diabetes Mellitus, Type 2"[Mesh] OR "type 2 diabetes"[tiab] OR T2DM[tiab])'
      + ' AND ("Uganda"[Mesh] OR Uganda*[tiab])',
    );
    expect(built.pubmed).not.toContain("Made Up Heading");
    expect(built.pubmed).not.toContain("Prevalence");
  });
  it("gives a free-text version without tags or truncation", () => {
    expect(built.keywords).toBe('("diabetic retinopath" OR DR OR retinopathy) AND ("type 2 diabetes" OR T2DM) AND Uganda');
  });
  it("keeps parentheses balanced", () => {
    for (const q of [built.pubmed, built.keywords]) {
      let depth = 0;
      for (const ch of q) { depth += ch === "(" ? 1 : ch === ")" ? -1 : 0; expect(depth).toBeGreaterThanOrEqual(0); }
      expect(depth).toBe(0);
    }
  });
  it("leaves out unchecked headings until they are checked again", () => {
    const unchecked = assemble("q", out, new Map());
    expect(unchecked.pubmed).not.toContain("[Mesh]");
    expect(unchecked.concepts[0].mesh[0].status).toBe("unchecked");
    const again = recheck(unchecked, checks);
    expect(again.pubmed).toBe(built.pubmed);
  });
  it("uses MeSH's own spelling of a heading", () => {
    const c: BuiltConcept[] = [{ role: "Condition", label: "x", mesh: [{ term: "cataract", status: "found", heading: "Cataract" }], freeText: [], useInSearch: true }];
    expect(pubmedQuery(c)).toBe('"Cataract"[Mesh]');
    expect(keywordQuery(c)).toBe("");
  });
  it("shortens a very long query by dropping terms, never a whole concept", () => {
    const many = Array.from({ length: 12 }, (_, i) => `longsynonymnumber${i}${"x".repeat(60)}`);
    const c: BuiltConcept[] = [
      { role: "Condition", label: "a", mesh: [], freeText: many, useInSearch: true },
      { role: "Population", label: "b", mesh: [], freeText: many.map((m) => `${m}y`), useInSearch: true },
    ];
    const q = keywordQuery(c);
    expect(q.length).toBeLessThanOrEqual(1000);
    expect(q).toContain(" AND ");
  });
});

describe("checking MeSH", () => {
  it("matches a descriptor by name, ignoring case", () => {
    expect(matchDescriptor("cataract", [{ resource: "http://id.nlm.nih.gov/mesh/D002386", label: "Cataract" }])).toEqual({ heading: "Cataract", ui: "D002386" });
    expect(matchDescriptor("Cataract", [{ resource: "http://id.nlm.nih.gov/mesh/D002387", label: "Cataract Extraction" }])).toBeNull();
    expect(matchDescriptor("Cataract", { error: "x" })).toBeNull();
  });
  it("asks NLM's MeSH lookup", () => {
    expect(meshLookupUrl("Diabetes Mellitus, Type 2", "exact")).toBe("https://id.nlm.nih.gov/mesh/lookup/descriptor?label=Diabetes+Mellitus%2C+Type+2&match=exact&limit=5");
  });
  it("reports found, missing and unchecked headings", async () => {
    const f = (async (url: string) => {
      const u = new URL(url);
      const label = u.searchParams.get("label");
      if (label === "Broken") throw new Error("network");
      const match = u.searchParams.get("match");
      const body = label === "Cataract" && match === "exact" ? [{ resource: "http://id.nlm.nih.gov/mesh/D002386", label: "Cataract" }]
        : label === "glaucoma" && match === "startswith" ? [{ resource: "http://id.nlm.nih.gov/mesh/D005901", label: "Glaucoma" }, { resource: "x", label: "Glaucoma, Angle-Closure" }]
        : [];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const r = await checkMesh(["Cataract", "glaucoma", "Not A Heading", "Broken"], f);
    expect(r.get("cataract")).toMatchObject({ status: "found", heading: "Cataract", ui: "D002386" });
    expect(r.get("glaucoma")).toMatchObject({ status: "found", heading: "Glaucoma" });
    expect(r.get("not a heading")?.status).toBe("missing");
    expect(r.get("broken")?.status).toBe("unchecked");
  });
  it("never counts an error answer as found", async () => {
    const f = (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch;
    expect((await checkMesh(["Cataract"], f)).get("cataract")?.status).toBe("unchecked");
  });
});

describe("logging a search built from a question", () => {
  it("adds the question to the log note", () => {
    const [e] = logEntries({ source: "pubmed", total: 42, sentQuery: "q" }, "q", false, undefined, { question: "How common is X?", edited: false });
    expect(e.note).toBe(questionNote("How common is X?", false));
    expect(e.note).toContain('"How common is X?"');
    expect(e.note).not.toContain("edited");
  });
  it("says when the researcher edited the drafted query", () => {
    const [e] = logEntries({ source: "semanticscholar", total: 1, sentQuery: "q" }, "q", false, undefined, { question: "Q?", edited: true });
    expect(e.note).toMatch(/^Ranked by relevance.*\. Query drafted with AI help from the question "Q\?".*edited by the researcher before running\.$/);
  });
  it("leaves the note as it was without a question", () => {
    const [e] = logEntries({ source: "pubmed", total: 42, sentQuery: "q" }, "q", false);
    expect(e.note).toBe("");
  });
});

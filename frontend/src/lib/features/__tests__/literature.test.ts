import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUNDLED_STYLES } from "@/lib/csl/styles";
import { designHint } from "@/lib/evidence/model";
import { workToRef } from "@/lib/literature/convert";
import { EMPTY, externalSearches, sameWork } from "@/lib/literature/explorer-state";
import { searchAll } from "@/lib/literature/search";
import { SEND_MAX } from "@/lib/literature/send-search";
import { COUNTRY_FILTERS, SOURCE_INFO, SOURCE_ORDER, type LitSource } from "@/lib/literature/types";
import { STAGE_ORDER } from "@/lib/protocol/pathways";
import { toCslItem } from "@/lib/refs/convert";
import { getArticle, isPublished } from "@/lib/resources/articles";
import { CITED, IDENTIFIED, IN_OPENALEX, IN_PUBMED, LOG, PAPER, SENT } from "../demo/paper";
import { FOUND, SEARCH, TOTALS } from "../demo/search";
import { citedAs } from "../demo/writing";
import { LITERATURE } from "../literature";

const answer = (q: RegExp) => LITERATURE.faqs.find((f) => q.test(f.q))!.a;
const works = (name: RegExp) => LITERATURE.place.worksWith.find((w) => name.test(w.name))!.text;
const explorer = readFileSync(join(process.cwd(), "src/components/literature/explorer.tsx"), "utf8");
afterEach(() => vi.unstubAllGlobals());

describe("the paper that the Literature page follows", () => {
  it("is one paper in two databases, and the search keeps what each knows", () => {
    expect(sameWork(IN_PUBMED, IN_OPENALEX)).toBe(true);
    expect(PAPER).toMatchObject({ title: FOUND[0].title, foundIn: FOUND[0].foundIn, pmid: IN_PUBMED.pmid, publicationTypes: IN_PUBMED.publicationTypes, citedBy: IN_OPENALEX.citedBy, referencesCount: IN_OPENALEX.referencesCount });
    expect(PAPER.foundIn).toEqual([IN_PUBMED.source, IN_OPENALEX.source]);
    expect(designHint(PAPER.publicationTypes)).toBe("Meta-Analysis; Systematic Review");
  });

  it("is cited as the citation engine writes it", () => {
    const item = toCslItem(workToRef(PAPER), "33333333-0000-4000-8000-000000000101"), flat = (html: string) => html.replace(/>\s+</g, "><").trim();
    for (const c of CITED) {
      const { label, reference } = citedAs(item, c.id);
      expect({ label, reference: flat(reference) }, c.id).toEqual({ label: c.label, reference: c.reference });
      expect(BUNDLED_STYLES.find((s) => s.id === c.id)!.label, c.id).toContain(c.name);
    }
  });

  it("comes from a search that is logged in the words sent to each database", async () => {
    const counts = [TOTALS.pubmed, TOTALS.europepmc, TOTALS.openalex];
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const u = String(url);
      return Response.json(/esearch/.test(u) ? { esearchresult: { count: String(counts[0]), idlist: [] } } : /europepmc/.test(u) ? { hitCount: counts[1], resultList: { result: [] } } : { meta: { count: counts[2] }, results: [] });
    });
    const { perSource } = await searchAll({ keywords: SEARCH.keywords }, Object.keys(SENT) as LitSource[], {});
    expect(Object.fromEntries(perSource!.map((o) => [o.source, o.sentQuery]))).toEqual(SENT);
    expect(perSource!.map((o) => o.total)).toEqual(counts);
    expect(LOG.map((s) => [s.name, s.query, s.total])).toEqual(perSource!.map((o) => [SOURCE_INFO[o.source].name, o.sentQuery, o.total]));
    expect(IDENTIFIED).toBe(perSource!.reduce((n, o) => n + o.total, 0));
  });
});

describe("what the Literature page says matches the app", () => {
  it("names every database under its headline", () => {
    for (const s of SOURCE_ORDER) expect(LITERATURE.top.lead, s).toContain(SOURCE_INFO[s].name);
  });

  it("names every database it searches, and the websites it opens the same search on", () => {
    for (const s of SOURCE_ORDER) expect(answer(/^Which databases/), s).toContain(SOURCE_INFO[s].name);
    for (const { name } of externalSearches({ ...EMPTY, keywords: "myopia" })) {
      expect(answer(/^Which databases/), name).toContain(name);
      expect(`${works(/^Global Index Medicus/)} Global Index Medicus and AJOL`, name).toContain(name);
    }
  });

  it("offers research from Africa: the country filter holds African countries, and belongs to OpenAlex", () => {
    const african = ["africa", "bi", "cd", "et", "ke", "ng", "rw", "so", "ss", "tz", "ug", "za"];
    for (const [, label, codes] of COUNTRY_FILTERS) for (const c of codes) expect(african, label).toContain(c);
    expect(COUNTRY_FILTERS.map(([id]) => id)).toContain("africa");
    expect(explorer).toMatch(/source === "openalex" && \(\s*<div><label htmlFor="lit-country"/);
    expect(LITERATURE.watch.lead).toMatch(/^Filter OpenAlex by the country/);
  });

  it("states the most records one send can take, and the files it saves", () => {
    expect(answer(/systematic review/)).toContain(`up to ${SEND_MAX.toLocaleString("en-GB")} at a time`);
    for (const format of ["RIS", "BibTeX", "EndNote XML"]) {
      expect(explorer, format).toContain(`/> ${format}</button>`);
      expect(works(/^Zotero, EndNote/), format).toContain(format);
    }
    for (const label of ["CSV", "Word (.doc)"]) expect(explorer, label).toContain(`/> ${label}</button>`);
    expect(works(/^Excel and Word/)).toMatch(/CSV file.*quick evidence table.*Word/);
  });

  it("says what works without an account, and what needs one", () => {
    // Export is open to everyone. Saving, logging and "Start from a question" ask a visitor to log in.
    expect(answer(/need an account/)).toMatch(/Searching is free and needs no account\..*export what you find\. A free account lets you save papers to a project/);
    expect(explorer).toContain("to save these to a research project. Your selection is kept.");
    expect(answer(/research question/)).toMatch(/^Yes, with an account\./);
    expect(readFileSync(join(process.cwd(), "src/components/literature/question-search.tsx"), "utf8")).toContain("Sign in to build a search from your question");
  });

  it("marks retracted papers, and leaves them out of an OpenAlex search on request", () => {
    expect(explorer).toMatch(/w\.isRetracted && <span[^>]*>Retracted</);
    expect(explorer).toMatch(/source === "openalex" && <label[^>]*><input[^>]*excludeRetracted/);
    expect(answer(/retracted/)).toContain("In OpenAlex you can also leave retracted papers out.");
  });

  it("places the search at the stage it names", () => {
    const nth = ["first", "second", "third", "fourth", "fifth"][STAGE_ORDER.findIndex((s) => s === LITERATURE.place.stage)];
    expect(LITERATURE.place.fits).toContain(`Most searches start with the protocol, the ${nth} stage`);
  });

  it("points to a guide that is published, under its own title, and to a page that exists", () => {
    const [guide, formatter] = LITERATURE.next, article = getArticle(guide.href.replace("/resources/", ""))!;
    expect(isPublished(article)).toBe(true);
    expect(guide.title).toBe(article.title);
    expect(existsSync(join(process.cwd(), "src/app", formatter.href, "page.tsx"))).toBe(true);
  });

  it("has its recording, its questions, and no em dashes", () => {
    for (const f of [LITERATURE.watch.clip.src, LITERATURE.watch.clip.poster]) expect(existsSync(join(process.cwd(), "public", f)), f).toBe(true);
    expect(LITERATURE.faqs[0].q).toBe("When would I use Literature Explorer?");
    expect(new Set(LITERATURE.faqs.map((f) => f.q)).size).toBe(LITERATURE.faqs.length);
    expect(JSON.stringify(LITERATURE)).not.toMatch(/\u2014/);
  });
});

import { describe, expect, it } from "vitest";
import { customLimits, CustomJournalSchema, EMPTY_CUSTOM_JOURNAL, parseCustomJournal, splitList } from "../custom-journal";
import { journalFit } from "../journals";
import type { Doc, DocNode } from "../doc";

const t = (text: string): DocNode => ({ type: "text", text });
const p = (text: string): DocNode => ({ type: "paragraph", content: [t(text)] });
const h = (text: string, level = 1): DocNode => ({ type: "heading", attrs: { level }, content: [t(text)] });
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");

const retina = { ...EMPTY_CUSTOM_JOURNAL, name: "Retina", styleId: "retina", url: "https://example.org/authors", abstractWords: 250, abstractHeadings: ["Purpose", "Methods"],
  words: 3000, references: 40, keywordsMin: 3, keywordsMax: null, titleChars: 120, sections: ["Data availability statement"] };

describe("another journal, typed in", () => {
  it("validates the details and refuses bad values", () => {
    expect(CustomJournalSchema.safeParse(retina).success).toBe(true);
    expect(CustomJournalSchema.safeParse({ ...retina, name: " " }).success).toBe(false);
    expect(CustomJournalSchema.safeParse({ ...retina, url: "javascript:alert(1)" }).success).toBe(false);
    expect(CustomJournalSchema.safeParse({ ...retina, styleId: "Retina Journal" }).success).toBe(false);
    expect(CustomJournalSchema.safeParse({ ...retina, words: 0 }).success).toBe(false);
    expect(CustomJournalSchema.safeParse({ ...retina, keywordsMin: 6, keywordsMax: 4 }).success).toBe(false);
    expect(parseCustomJournal({ name: "Retina" })).toBeNull();
    expect(parseCustomJournal(retina)).toEqual(retina);
  });

  it("turns empty boxes into no limit, and checks the manuscript against the rest", () => {
    const l = customLimits(retina);
    expect(l).toMatchObject({ abstract: { words: 250, headings: ["Purpose", "Methods"] }, words: 3000, references: 40, keywords: [3], titleChars: 120 });
    expect(l.displays).toBeUndefined();
    expect(customLimits(EMPTY_CUSTOM_JOURNAL).abstract).toBeUndefined();
    const doc: Doc = { type: "doc", content: [h("Abstract"), p("Purpose: x. Methods: y."), h("Introduction"), p(words(3100)), h("Data availability statement"), p("On request.")] };
    const fit = new Map(journalFit(doc, l, 12, { title: "Short" }).map((f) => [f.id, f]));
    expect(fit.get("abstract-headings")?.status).toBe("ok");
    expect(fit.get("words")).toMatchObject({ status: "over" });
    expect(fit.get("displays")?.status).toBe("unknown");
    expect(fit.get("keywords")?.status).toBe("missing");
    expect(fit.get("section:Data availability statement")?.status).toBe("ok");
  });

  it("splits typed lists and drops repeats", () => {
    expect(splitList("Background, Methods;Results,, Methods", "comma")).toEqual(["Background", "Methods", "Results"]);
    expect(splitList("Key messages\n\n Funding \nKey messages", "line")).toEqual(["Key messages", "Funding"]);
  });
});

import { describe, expect, it } from "vitest";
import {
  anchorSentence, anchorsFrom, citeOffset, citeSplit, citedSentenceOf, cleanCites, figuresIn, moveCitation, placeCitations, sentenceSpans, splitSentences,
  type CitedSegment,
} from "../background-cites";
import { cleanBackground, frontSections } from "../background";
import { buildBlockContent, type ProtocolSnapshot } from "@/lib/writing/protocol-blocks";

const WONG = "0b0c5a10-1d2e-4f3a-9b8c-7d6e5f4a3b21";
const GILBERT = "0b0c5a10-1d2e-4f3a-9b8c-7d6e5f4a3b22";
const SOLEBO = "0b0c5a10-1d2e-4f3a-9b8c-7d6e5f4a3b23";

// The part from the user's screenshot: three claims, each from its own paper.
const S1 = "In 2021, countries with a low social demographic index (536 899 cases) and a low-middle social demographic index (802 078 cases) accounted for the majority of ROP-related visual loss cases worldwide.";
const S2 = "ROP is likely to become an increasingly important cause of blindness in children in sub-Saharan Africa as neonatal care expands, unless control policies and programmes are included at the outset.";
const S3 = "The consequences extend beyond vision, as a blind child is more likely to live in socioeconomic deprivation, to be hospitalised more frequently and to die in childhood than a child without blindness.";
const TEXT = `${S1} ${S2} ${S3}`;

const plain = (segs: CitedSegment[]) => segs.map((g) => ("text" in g ? g.text : `[${g.cite.map((c) => c.id.slice(-2)).join(";")}]`)).join("");

describe("sentences", () => {
  it("splits at full stops, not at et al., e.g., initials or decimals", () => {
    expect(splitSentences("Tham et al. found 3.54% worldwide. Rates differ, e.g. by age. J. Smith agreed! Is it rising? Yes.")).toEqual([
      "Tham et al. found 3.54% worldwide.", "Rates differ, e.g. by age.", "J. Smith agreed!", "Is it rising?", "Yes.",
    ]);
    expect(sentenceSpans("  One.  Two  ")).toEqual([[2, 6], [8, 11]]);
  });
  it("puts a citation after the last word, before the full stop and any closing quote", () => {
    expect(citeOffset("ROP is common.")).toBe(13);
    expect(citeOffset('They called it "avoidable."  ')).toBe(25);
    expect(citeOffset("no full stop")).toBe(12);
    expect(citeSplit('They called it "avoidable."')).toEqual({ body: 'They called it "avoidable"', end: "." });
    expect(citeSplit("Rates rose (n = 50).")).toEqual({ body: "Rates rose (n = 50)", end: "." });
    expect(citeSplit(" mostly in Kampala")).toEqual({ body: " mostly in Kampala", end: "" });
  });
  it("reads figures with spaces or commas as thousands, and skips years and small whole numbers", () => {
    expect(figuresIn("In 2021, 536 899 and 802,078 cases; 3 of 4.79% were 12")).toEqual(["536899", "802078", "4.79", "12"]);
  });
});

describe("placing citations", () => {
  it("puts each drafted sentence's papers inside that sentence, never as a paragraph of citations", () => {
    const cites = anchorsFrom([
      { text: S1, refIds: [WONG] }, { text: S2, refIds: [GILBERT], locators: { [GILBERT]: "12" } }, { text: S3, refIds: [SOLEBO] },
    ]);
    const [para, ...more] = placeCitations({ text: TEXT, refs: [WONG, GILBERT, SOLEBO], cites });
    expect(more).toEqual([]);
    expect(plain(para)).toBe(`${S1.slice(0, -1)} [21]. ${S2.slice(0, -1)} [22]. ${S3.slice(0, -1)} [23].`);
    expect(para.find((g) => "cite" in g && g.cite[0].id === GILBERT)).toEqual({ cite: [{ id: GILBERT, locator: "12" }] });
  });
  it("follows a sentence the author reworded, by its figures, and never cites a figure to a paper that lacks it", () => {
    const edited = `Low-SDI countries (536 899 cases) and low-middle-SDI countries (802 078 cases) carried most ROP visual loss. ${S2}`;
    expect(anchorSentence(S1, splitSentences(edited))).toBe(0);
    expect(anchorSentence(S1, splitSentences(S2))).toBe(-1);
    // A changed figure no longer matches, so the citation is not attached to it.
    expect(anchorSentence(S1, splitSentences(edited.replace("536 899", "600 000")))).toBe(-1);
  });
  it("places a part written before sentences kept their papers by the figures in each paper's abstract", () => {
    const segs = placeCitations({ text: TEXT, refs: [WONG, GILBERT, SOLEBO], refFigures: { [WONG]: ["536899", "802078", "12"], [SOLEBO]: ["12"] } });
    // Wong goes with the sentence holding its figures; the papers no sentence shows are in the last sentence, before its full stop.
    expect(plain(segs[0])).toBe(`${S1.slice(0, -1)} [21]. ${S2} ${S3.slice(0, -1)} [22;23].`);
  });
  it("keeps paragraphs, adds a full stop only with a citation, and ignores papers no longer cited", () => {
    const segs = placeCitations({ text: "First claim.\n\nSecond claim", refs: [WONG], cites: [{ s: "Second claim", ids: [WONG, GILBERT] }] });
    expect(segs.map(plain)).toEqual(["First claim.", "Second claim [21]."]);
    expect(placeCitations({ text: "  ", refs: [WONG] })).toEqual([]);
  });
});

describe("choosing the sentence a paper supports", () => {
  it("moves one paper to the chosen sentence and keeps the others", () => {
    let cites = anchorsFrom([{ text: S1, refIds: [WONG, GILBERT] }]);
    cites = moveCitation(cites, GILBERT, S3);
    expect(cites).toEqual([{ s: S1, ids: [WONG] }, { s: S3, ids: [GILBERT] }]);
    expect(citedSentenceOf(TEXT, [WONG, GILBERT, SOLEBO], cites)).toEqual({ [WONG]: 0, [GILBERT]: 2, [SOLEBO]: -1 });
    expect(moveCitation(cites, WONG, null)).toEqual([{ s: S3, ids: [GILBERT] }]);
  });
  it("stores only clean anchors", () => {
    expect(cleanCites([{ s: " A  claim ", ids: [WONG, WONG, "bad id!"], loc: { [WONG]: " 4 ", other: "9" } }, { s: "", ids: [WONG] }, "x"]))
      .toEqual([{ s: "A claim", ids: [WONG], loc: { [WONG]: "4" } }]);
    const bg = cleanBackground({ known: "x", cites: { known: [{ s: "x", ids: [WONG] }], nonsense: [{ s: "y", ids: [WONG] }] } });
    expect(bg.cites).toEqual({ known: [{ s: "x", ids: [WONG] }] });
    expect(frontSections(bg)[0].parts[0].cites).toEqual([{ s: "x", ids: [WONG] }]);
  });
});

describe("the Background block in Writing and the protocol download", () => {
  it("cites inside each sentence, in one paragraph per paragraph of the part", () => {
    const snap: ProtocolSnapshot = {
      version: 1,
      background: {
        burden_global: TEXT,
        refs: { burden_global: [WONG, GILBERT, SOLEBO] },
        cites: { burden_global: anchorsFrom([{ text: S1, refIds: [WONG] }, { text: S2, refIds: [GILBERT] }, { text: S3, refIds: [SOLEBO] }]) },
      },
    };
    const nodes = buildBlockContent("background_section", snap);
    expect(nodes).toHaveLength(1);
    const content = nodes[0].content!;
    expect(content.filter((n) => n.type === "citation").map((n) => (n.attrs!.items as { id: string }[]).map((i) => i.id))).toEqual([[WONG], [GILBERT], [SOLEBO]]);
    expect(content[content.length - 1]).toEqual({ type: "text", text: "." });
    // No citation follows a full stop: each one sits before the full stop of its sentence.
    content.forEach((n, i) => { if (n.type === "citation") expect(content[i + 1]?.text?.startsWith(".")).toBe(true); });
  });
});

import { describe, expect, it } from "vitest";
import { ambiguousTerm, longForm, withMeaning } from "../abbreviations";

const P = (title: string, abstract = "") => ({ title, abstract });
const eye = P("Screening in Kampala", "Retinopathy of prematurity (ROP) is a cause of childhood blindness.");
const eye2 = P("Retinopathy of Prematurity (ROP) in Nairobi");
const tractor = P("Tractors in Ohio", "Few tractors had roll-over protective structures (ROPS). Cost was a barrier.");
const psych = P("Cognition", "We compared recent-onset depression (ROD) with recent-onset psychosis (ROP).");

describe("longForm", () => {
  it("finds the phrase an abbreviation shortens", () => {
    expect(longForm("Infants with severe retinopathy of prematurity ", "ROP")).toBe("retinopathy of prematurity");
    expect(longForm("compared depression (ROD) with recent-onset psychosis ", "ROP")).toBe("recent-onset psychosis");
    expect(longForm("in age-related macular degeneration ", "AMD")).toBe("age-related macular degeneration");
  });
  it("gives nothing when the words before do not spell it", () => {
    expect(longForm("we enrolled 40 infants ", "ROP")).toBeNull();
    expect(longForm("", "ROP")).toBeNull();
  });
});

describe("ambiguousTerm", () => {
  it("lists the meanings the papers give, most common first", () => {
    expect(ambiguousTerm("ROP prevalence", [psych, eye, eye2, tractor])).toEqual({ term: "ROP", meanings: [
      { phrase: "retinopathy of prematurity", papers: 2 }, { phrase: "recent onset psychosis", papers: 1 }, { phrase: "roll over protective structures", papers: 1 }] });
  });
  it("asks nothing when there is one meaning, however it is spelled", () => {
    expect(ambiguousTerm("ROP", [eye, eye2, P("x", "retinopathy-of-prematurity (ROP)")])).toBeNull();
    expect(ambiguousTerm("ROPS", [tractor, P("y", "a roll-over protective structure (ROPS)")])).toBeNull();
  });
  it("asks nothing once the researcher has spelled it out, or for operators and quoted phrases", () => {
    const all = [eye, tractor, psych];
    expect(ambiguousTerm("retinopathy of prematurity ROP", all)).toBeNull();
    expect(ambiguousTerm('"ROP"', all)).toBeNull();
    expect(ambiguousTerm("tractor OR farm", [P("a", "odds ratio (OR)"), P("b", "operating room (OR)")])).toBeNull();
  });
  it("reads lower case, but not an ordinary word", () => {
    expect(ambiguousTerm("rop", [eye, tractor])?.term).toBe("rop");
    expect(ambiguousTerm("age cataract", [P("a", "advanced glycation end products (AGE)"), P("b", "acute gastroenteritis event (AGE) by age")])).toBeNull();
  });
  it("ignores a meaning far rarer than the main one", () => {
    expect(ambiguousTerm("ROP", [...Array.from({ length: 30 }, () => eye), psych])).toBeNull();
  });
});

describe("withMeaning", () => {
  it("replaces the abbreviation, as a phrase only where the search uses syntax", () => {
    expect(withMeaning("ROP prevalence", "ROP", "retinopathy of prematurity")).toBe("retinopathy of prematurity prevalence");
    expect(withMeaning('ROP AND "ROP clinic" NOT ROPS', "ROP", "retinopathy of prematurity")).toBe('"retinopathy of prematurity" AND "ROP clinic" NOT ROPS');
    expect(withMeaning("What causes ROP in infants?", "ROP", "retinopathy of prematurity")).toBe("What causes retinopathy of prematurity in infants?");
  });
});

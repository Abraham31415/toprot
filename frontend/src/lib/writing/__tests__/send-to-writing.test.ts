import { describe, expect, it } from "vitest";
import { queueForWriting, takeQueued, textParagraphs } from "../send-to-writing";

const store = () => { const m = new Map<string, string>(); return { setItem: (k: string, v: string) => void m.set(k, v), getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k), m }; };
const A = "11111111-2222-3333-4444-555555555555";

describe("Send to Writing", () => {
  it("hands the text and its results to one manuscript, once", () => {
    const s = store();
    queueForWriting("ms-1", { text: "First.\n\nSecond.", analyses: [{ id: A, tables: 2 }] }, s);
    expect(takeQueued("ms-2", s)).toBeNull();
    expect(takeQueued("ms-1", s)).toEqual({ text: "First.\n\nSecond.", analyses: [{ id: A, tables: 2 }] });
    expect(takeQueued("ms-1", s)).toBeNull();
  });
  it("drops anything malformed and caps the table count", () => {
    const s = store();
    s.setItem("toprot:to-writing:ms-1", JSON.stringify({ text: "Hi", analyses: [{ id: "not-an-id", tables: 3 }, { id: A, tables: 99 }] }));
    expect(takeQueued("ms-1", s)).toEqual({ text: "Hi", analyses: [{ id: A, tables: 8 }] });
    s.setItem("toprot:to-writing:ms-1", "{nope");
    expect(takeQueued("ms-1", s)).toBeNull();
  });
  it("splits the text into paragraphs at blank lines", () => {
    expect(textParagraphs("One line\ncontinues.\n\n  Two.\n\n\n")).toEqual(["One line continues.", "Two."]);
  });
});

import { describe, expect, it } from "vitest";
import { COMMON_METHODS, stackRows, tableText } from "../phone";
import { METHOD_BY_ID } from "../engine/registry";
import { DEFAULT_REPORT, formatCell } from "@/components/datastudio/result-view";
import type { ResultTable, TableCell } from "../engine/common";

const t: ResultTable = {
  title: "Age by sex",
  columns: ["Group", "n", "Mean", "p"],
  rows: [["Female", 40, 31.456, 0.0004], ["Male", 38, 29.1, 0.21]],
  kinds: ["text", "int", "num", "p"],
  notes: ["Welch test.\tTwo-sided."],
};
const fmt = (c: TableCell, k: string | undefined) => formatCell(c, k, DEFAULT_REPORT);

describe("phone-friendly analysis", () => {
  it("lists only real methods as common picks", () => {
    for (const id of COMMON_METHODS) expect(METHOD_BY_ID.has(id)).toBe(true);
    expect(new Set(COMMON_METHODS).size).toBe(COMMON_METHODS.length);
  });

  it("stacks each row as a card with the reported formatting", () => {
    const cards = stackRows(t, fmt);
    expect(cards).toHaveLength(2);
    expect(cards[0].heading).toBe("Female");
    expect(cards[0].items).toEqual([{ label: "n", value: "40" }, { label: "Mean", value: "31.46" }, { label: "p", value: "<0.001" }]);
    expect(cards[1].items[2].value).toBe("0.210");
  });

  it("copies a table as tab-separated text that keeps the formatting", () => {
    const text = tableText(t, fmt).split("\n");
    expect(text[0]).toBe("Age by sex");
    expect(text[1]).toBe("Group\tn\tMean\tp");
    expect(text[2]).toBe("Female\t40\t31.46\t<0.001");
    expect(text[4]).toBe("Welch test. Two-sided.");
  });

  it("shows missing cells as a dash", () => {
    const cards = stackRows({ title: "x", columns: ["a", "b"], rows: [["r", null]] }, fmt);
    expect(cards[0].items[0].value).toBe("–");
  });
});

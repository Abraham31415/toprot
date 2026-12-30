import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Small text needs a contrast of at least 4.5 with the page behind it (WCAG 2.2, level AA). Navy faded to 60% or less does not reach it, so
// the small labels on the Questionnaire Builder's page use text-ink-muted. This works out the contrast of every navy its files put on text.
const SRC = join(__dirname, "../../..");
const FILES = ["components/ds/hint.tsx", "components/tools/questionnaire-editor.tsx", "components/tools/questionnaire-project.tsx", "components/tools/question-view.tsx", "components/tools/cite-tool.tsx"];

const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
const token = (name: string) => {
  const hex = new RegExp(`--color-${name}:\\s*#([0-9a-f]{6})`, "i").exec(css)![1];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const luminance = (rgb: number[]) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
/** The contrast of a colour at some percent of its strength, on the page's background (a little darker than the white of a card). */
const onPage = (name: string, percent = 100) => {
  const page = token("canvas");
  const shown = token(name).map((v, i) => Math.round((v * percent + page[i] * (100 - percent)) / 100));
  return (luminance(page) + 0.05) / (luminance(shown) + 0.05);
};

describe("small text on the Questionnaire Builder's page", () => {
  it("is dark enough in the design system's muted colour, which faded navy is not", () => {
    expect(onPage("ink-muted")).toBeGreaterThan(5);
    expect(onPage("navy", 60)).toBeLessThan(4.5);
  });
  it.each(FILES)("%s puts no fainter navy on text", (file) => {
    const faint = readFileSync(join(SRC, file), "utf8").split("\n")
      .filter((line) => !line.includes('aria-hidden="true"')) // icons need less
      .flatMap((line) => [...line.matchAll(/(?<![-:])text-navy\/(\d+)/g)].filter((m) => onPage("navy", Number(m[1])) < 4.5).map((m) => `${m[0]} in ${line.trim().slice(0, 80)}`));
    expect(faint).toEqual([]);
  });
});

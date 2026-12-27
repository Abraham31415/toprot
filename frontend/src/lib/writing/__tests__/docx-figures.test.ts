import { strFromU8, unzipSync } from "fflate";
import { Packer } from "docx";
import { describe, expect, it } from "vitest";
import { buildDocx } from "../docx";
import type { Doc } from "../doc";

// Figures in a Word export (forest and funnel plots, the PRISMA diagram, the conceptual framework, linked charts) keep their size.
// The body text's line spacing must say it is "auto" (a multiple of a line). Without the rule, LibreOffice read it as an exact
// height, so every figure, which sits in a line of its own, was cut to the height of one line.
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

describe("figures in Word exports", () => {
  it("sets the body line spacing as a multiple of a line, so figures are not cut to one line", async () => {
    const doc: Doc = { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Results." }] },
      { type: "figure", attrs: { path: "forest.png", width: 1200, height: 800, caption: "Forest plot", alt: "Forest plot" } },
    ] };
    const files = unzipSync(new Uint8Array(await Packer.toBuffer(await buildDocx(doc, null, { title: "T", fetchImage: async () => ({ data: png, type: "png" }) }))));
    const styles = strFromU8(files["word/styles.xml"]);
    const body = strFromU8(files["word/document.xml"]);
    const spacing = /<w:docDefaults>[\s\S]*?<w:spacing [^>]*>/.exec(styles)?.[0] ?? "";
    expect(spacing).toContain('w:lineRule="auto"');
    expect(styles).not.toMatch(/w:lineRule="(exact|atLeast)"/);
    expect(body).not.toMatch(/w:lineRule="exact"/);
    // 600 by 400 pixels at 9525 EMU each: the width of the text, in the figure's own proportions.
    expect(body).toContain('<wp:extent cx="5715000" cy="3810000"/>');
  });
});

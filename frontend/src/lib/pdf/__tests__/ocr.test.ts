import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { cleanOcrText, MAX_OCR_PAGES, openRecognizer, pagesNeedingOcr } from "../ocr";
import { extractPdf } from "../extract";
import { makePdf } from "./make-pdf";

/** A scanned page: the text page drawn as a grey image and wrapped in a PDF with no text layer, as a scanner makes. */
async function makeScannedPdf(pages: string[][]): Promise<Uint8Array> {
  const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const src = await getDocumentProxy(makePdf(pages));
  const images: { w: number; h: number; data: Buffer }[] = [];
  for (let p = 1; p <= src.numPages; p++) {
    const png = await renderPageAsImage(src, p, { canvasImport: () => import("@napi-rs/canvas"), scale: 3 });
    const img = await loadImage(Buffer.from(png as Uint8Array));
    const c = createCanvas(img.width, img.height);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, img.width, img.height); ctx.drawImage(img, 0, 0);
    const rgba = ctx.getImageData(0, 0, img.width, img.height).data;
    const grey = Buffer.alloc(img.width * img.height);
    for (let i = 0; i < grey.length; i++) grey[i] = rgba[i * 4];
    images.push({ w: img.width, h: img.height, data: deflateSync(grey) });
  }
  await src.loadingTask.destroy();
  const parts: Buffer[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Buffer | string) => { const buf = typeof b === "string" ? Buffer.from(b, "latin1") : b; parts.push(buf); len += buf.length; };
  const obj = (n: number, body: (Buffer | string)[]) => { offsets[n] = len; push(`${n} 0 obj\n`); body.forEach(push); push("\nendobj\n"); };
  push("%PDF-1.4\n");
  const kids = images.map((_, i) => 3 + i * 3);
  obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2, [`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`]);
  images.forEach((im, i) => {
    const page = 3 + i * 3, content = page + 1, xo = page + 2;
    const draw = "q 595 0 0 842 0 0 cm /Im0 Do Q";
    obj(page, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${content} 0 R /Resources << /XObject << /Im0 ${xo} 0 R >> >> >>`]);
    obj(content, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
    obj(xo, [`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${im.data.length} >>\nstream\n`, im.data, "\nendstream"]);
  });
  const n = 3 + images.length * 3;
  const xref = len;
  push(`xref\n0 ${n}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  push(`trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(parts));
}

describe("pagesNeedingOcr", () => {
  it("queues pages whose text layer is empty or nearly so, and no others", () => {
    expect(pagesNeedingOcr(["A full page of text that is clearly long enough to count as text.", "", "  12  ", "Figure 3"])).toEqual([2, 3, 4]);
  });
  it("stops at the page limit", () => {
    expect(pagesNeedingOcr(Array(400).fill("")).length).toBe(MAX_OCR_PAGES);
  });
});

describe("cleanOcrText", () => {
  it("drops lines of stray marks and keeps the words and paragraph breaks", () => {
    expect(cleanOcrText("Results\n~ . ,\nThe rate was 4.6%.\n\n\n\n| —\nDiscussion")).toBe("Results\nThe rate was 4.6%.\n\nDiscussion");
  });
});

describe("OCR of a scanned PDF", () => {
  it("reads the words and numbers on each page", async () => {
    const pdf = await makeScannedPdf([
      ["Prevalence of glaucoma among adults in Kampala", "We enrolled 384 participants aged 40 years and older.", "The prevalence was 4.6 percent (95% CI 2.7 to 7.1)."],
      ["Intraocular pressure above 21 mmHg was found in 31 eyes."],
    ]);
    const ex = await extractPdf(pdf);
    expect(ex.status).toBe("no_text");
    expect(pagesNeedingOcr(ex.pages)).toEqual([1, 2]);
    const reader = await openRecognizer(pdf);
    try {
      const one = await reader.read(1);
      expect(one.text).toContain("384 participants");
      expect(one.text).toContain("4.6 percent");
      expect(one.confidence).toBeGreaterThan(70);
      expect((await reader.read(2)).text).toContain("21 mmHg");
    } finally {
      await reader.close();
    }
  }, 60_000);
});

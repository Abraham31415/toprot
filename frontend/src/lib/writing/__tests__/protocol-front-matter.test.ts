import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { strFromU8, unzipSync } from "fflate";
import { buildDocx } from "../docx";
import { renderPrintDocument } from "../html";
import { DEFAULT_LAYOUT, cleanLayout } from "../layout";
import { contentsIndex, numberTables } from "../numbering";
import { validateDoc, type Doc, type DocNode } from "../doc";
import { buildBlockContent, contentText, protocolBlockNode, type ProtocolSnapshot } from "../protocol-blocks";
import { buildTemplateDoc, getTemplate } from "../templates";

const h = (level: number, text: string): DocNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const p = (text: string): DocNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const plain = (n: DocNode): string => n.text ?? (n.content ?? []).map(plain).join("");

const P: ProtocolSnapshot = {
  version: 2,
  study_title: "Ocular manifestations of COPD",
  study_design: "Analytical cross-sectional study",
  sites: [{ name: "Mulago", flow: 8, sample_size: 59 }, { name: "Kiruddu", flow: 15, sample_size: 110 }],
  setting: "Two chest clinics in Kampala.",
  anticipated_start_date: "2027-01-04",
  anticipated_end_date: "2027-04-30",
  study_limitations: "A cross-sectional design cannot show cause.\n\nRecall of exposures may be poor.",
  dissemination_plan: "Results will go to the department and a journal.",
  front_matter: {
    declaration: "I declare that this is my own work.",
    abstract: "Background. Methods.",
    supervisors: [{ name: "Dr. A", qualifications: "MBChB, MMed" }],
    abbreviations: [{ short: "WHO", meaning: "World Health Organization" }, { short: "COPD", meaning: "Chronic obstructive pulmonary disease" }],
    definitions: [{ term: "Cataract", definition: "Lens opacity of grade 2 or more" }],
  },
};

describe("the protocol document's front matter and chapter three parts", () => {
  it("sets the headings out as a university proposal does", () => {
    const titles = getTemplate("protocol").sections.map((s) => s.title);
    expect(titles.slice(0, 6)).toEqual(["Declaration", "Approval", "List of abbreviations", "Operational definitions", "Abstract", "Chapter one: Introduction"]);
    const at = (t: string) => titles.indexOf(t);
    expect(at("Study setting")).toBeLessThan(at("Study period"));
    expect(at("Sample size")).toBeLessThan(at("Sampling procedure"));
    expect(at("Ethical considerations")).toBeLessThan(at("Study limitations"));
    expect(at("Study limitations")).toBeLessThan(at("Dissemination of results"));
    expect(at("Dissemination of results")).toBeLessThan(at("References"));
  });

  it("fills each from the protocol, and leaves out what is empty", () => {
    expect(contentText(buildBlockContent("declaration", P))).toContain("I declare that this is my own work. Signature:");
    expect(contentText(buildBlockContent("approval", P))).toMatch(/following supervisor\. Dr\. A MBChB, MMed Signature/);
    expect(contentText(buildBlockContent("abstract", P))).toBe("Background. Methods.");
    expect(contentText(buildBlockContent("operational_definitions", P))).toBe("Cataract: Lens opacity of grade 2 or more.");
    expect(contentText(buildBlockContent("study_period", P))).toBe("The study will be conducted from 4 January 2027 to 30 April 2027.");
    expect(buildBlockContent("limitations", P)).toHaveLength(2);
    expect(contentText(buildBlockContent("dissemination", P))).toContain("department and a journal");
    // The setting heading no longer repeats the period, and the per-site sizes are in the allocation table instead.
    const setting = contentText(buildBlockContent("site_setting", P));
    expect(setting).toContain("Two chest clinics");
    expect(setting).not.toMatch(/Study period|Planned sample size/);
    for (const id of ["declaration", "approval", "abstract", "abbreviations", "operational_definitions", "study_period", "site_allocation", "limitations", "dissemination"] as const) {
      expect(buildBlockContent(id, { version: 1 }), id).toEqual([]);
    }
  });

  it("sets abbreviations in alphabetical order and the allocation as a titled table with a total", () => {
    const abbr = buildBlockContent("abbreviations", P);
    expect(abbr.map((n) => n.type)).toEqual(["table"]);
    expect(plain(abbr[0].content![1])).toBe("COPDChronic obstructive pulmonary disease");
    const alloc = buildBlockContent("site_allocation", P);
    expect(alloc.map((n) => n.type)).toEqual(["paragraph", "paragraph", "table"]);
    const rows = alloc[2].content!.map(plain);
    expect(rows[3]).toBe("Total231.000169");
    // Tables are allowed in protocol blocks, so the document validates with them.
    const doc = validateDoc({ type: "doc", content: [protocolBlockNode("site_allocation", P)!, protocolBlockNode("abbreviations", P)!] });
    expect(doc.content).toHaveLength(2);
  });

  it("numbers a titled table inside a protocol block, but not an untitled one", () => {
    const doc: Doc = { type: "doc", content: [protocolBlockNode("abbreviations", P)!, protocolBlockNode("site_allocation", P)!] };
    const out = numberTables(doc);
    expect(plain(out.content[1].content![1])).toBe("Table 1. Proportional allocation of the sample size across study sites");
    expect(out.content[1].content![1].attrs?.caption).toBe("table");
    expect(out.content[0].content!.map((n) => n.type)).toEqual(["table"]);
  });

  it("builds the whole protocol with the new headings filled", () => {
    const doc = buildTemplateDoc("protocol", P);
    const fields = doc.content.filter((n) => n.type === "protocolBlock").map((n) => n.attrs?.field);
    for (const f of ["declaration", "approval", "abbreviations", "operational_definitions", "abstract", "site_setting", "study_period", "site_allocation", "limitations", "dissemination"]) {
      expect(fields, f).toContain(f);
    }
    expect(fields).not.toContain("setting");
  });
});

describe("contents pages and the title page", () => {
  it("go after the declaration and approval pages at the start", () => {
    const doc: Doc = { type: "doc", content: [h(1, "Declaration"), p("x"), h(1, "Approval"), h(2, "Sub"), p("y"), h(1, "List of abbreviations"), h(1, "Chapter one")] };
    expect(contentsIndex(doc)).toBe(5);
    expect(contentsIndex({ type: "doc", content: [h(1, "Introduction"), h(1, "Declaration")] })).toBe(0);
    expect(contentsIndex({ type: "doc", content: [h(1, "Declaration"), p("x")] })).toBe(2);
  });

  it("export lists of tables and figures as Word fields, with numbered captions, and a title page with registration and lines", async () => {
    const doc: Doc = { type: "doc", content: [h(1, "Declaration"), p("Mine."), h(1, "Chapter one"), protocolBlockNode("site_allocation", P)!] };
    const layout = cleanLayout({ ...DEFAULT_LAYOUT, toc: true, lot: true, lof: true, titlePage: { author: "Jane Doe", registration: "2025/HD07/1U", supervisors: "SUPERVISORS\nDr. A\n(MBChB)", institution: "Makerere University\nCollege of Health Sciences" } });
    expect(layout.lot && layout.lof).toBe(true);
    const files = unzipSync(new Uint8Array(await Packer.toBuffer(await buildDocx(doc, null, { title: "Ocular manifestations of COPD", layout }))));
    const xml = strFromU8(files["word/document.xml"]);
    expect(xml).toContain("Reg. No: 2025/HD07/1U");
    expect(xml).toContain("College of Health Sciences");
    expect(xml).toContain("TOC \\c &quot;Table&quot; \\h");
    expect(xml).toContain("TOC \\c &quot;Figure&quot; \\h");
    expect(xml).toContain("SEQ Table");
    // The contents pages come after the declaration.
    expect(xml.indexOf("Mine.")).toBeLessThan(xml.indexOf("List of tables"));
    expect(xml.indexOf("List of tables")).toBeLessThan(xml.lastIndexOf("Chapter one"));
  });

  it("keeps fixed numbers without the lists, and shows the registration number in the PDF", async () => {
    const doc: Doc = { type: "doc", content: [protocolBlockNode("site_allocation", P)!] };
    const files = unzipSync(new Uint8Array(await Packer.toBuffer(await buildDocx(doc, null, { title: "T", layout: DEFAULT_LAYOUT }))));
    const xml = strFromU8(files["word/document.xml"]);
    expect(xml).not.toContain("SEQ Table");
    expect(xml).toContain("Table 1. ");
    const html = renderPrintDocument(doc, null, { title: "T", layout: { ...DEFAULT_LAYOUT, titlePage: { author: "Jane", registration: "R/1", institution: "Uni\nCollege" } } });
    expect(html).toContain("Reg. No: R/1");
    expect(html).toContain("Uni<br>College");
  });
});

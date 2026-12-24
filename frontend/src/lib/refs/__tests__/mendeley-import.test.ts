import { describe, expect, it } from "vitest";
import { parseBibtex, writeBibtex } from "../bibtex";
import { parseRis, writeRis } from "../ris";
import { parseEnw } from "../enw";
import { parseEndnoteXml, writeEndnoteXml } from "../endnote";
import { isLocalFileLink, normalizeIsbn, sanitizeRef, splitStandardNumber } from "../model";
import { refToRowFields, rowToRef, toCslItem } from "../convert";
import { parseReferenceFile } from "../parse-file";
import { cleanPatch } from "../validate";

// Laid out the way Mendeley Desktop writes BibTeX: double-braced titles, a "file" field with the PDF's path on the
// exporter's computer, and "mendeley-groups" naming the folders.
const MENDELEY_BIB = String.raw`@article{Muller2024,
abstract = {Background text with 95{\%} CI.},
author = {M{\"{u}}ller, Anna and Okello, J. P. and {World Health Organization}},
doi = {10.1016/j.ophtha.2024.01.002},
file = {:C$\backslash$:/Users/me/Documents/Mendeley Desktop/Muller2024.pdf:pdf},
issn = {0161-6420},
journal = {Ophthalmology},
keywords = {cataract,Uganda,outcomes},
mendeley-groups = {Thesis,Background},
number = {3},
pages = {245--252},
title = {{Cataract surgical outcomes in Uganda}},
url = {https://doi.org/10.1016/j.ophtha.2024.01.002},
volume = {131},
year = {2024}
}
@book{Bowling2020,
author = {Bowling, Brad},
edition = {9},
isbn = {978-0-7020-7711-1},
publisher = {Elsevier},
title = {{Kanski's Clinical Ophthalmology}},
mendeley-groups = {Textbooks},
year = {2020}
}
@article{Smith2021,
author = {Smith, J},
journal = {BJO},
title = {{No folder}},
url = {file:///C:/Users/me/smith.pdf},
year = {2021}
}`;

const MENDELEY_RIS = [
  "TY  - BOOK", "AU  - Bowling, Brad", "TI  - Kanski's Clinical Ophthalmology", "ET  - 9", "PB  - Elsevier", "PY  - 2020", "SN  - 978-0-7020-7711-1", "L1  - file:///C:/Users/me/kanski.pdf", "ER  - ",
  "TY  - JOUR", "AU  - Okello, J. P.", "TI  - Spectacle compliance", "T2  - BJO", "PY  - 2021", "SN  - 0007-1161", "L1  - file:///C:/Users/me/okello.pdf", "ER  - ",
  "TY  - JOUR", "AU  - Namata, R", "TI  - Web link kept", "PY  - 2022", "UR  - https://example.org/paper", "L1  - file:///C:/x.pdf", "ER  - ",
].join("\r\n");

describe("ISBN and local links", () => {
  it("checks ISBN check digits", () => {
    expect(normalizeIsbn("978-0-7020-7711-1")).toBe("9780702077111");
    expect(normalizeIsbn("ISBN 0-306-40615-2")).toBe("0306406152");
    expect(normalizeIsbn("978-0-7020-7711-2")).toBeUndefined();
    expect(normalizeIsbn("1234567890")).toBeUndefined();
  });
  it("tells an ISSN from an ISBN in one standard-number field", () => {
    expect(splitStandardNumber("0161-6420")).toEqual({ issn: "0161-6420" });
    expect(splitStandardNumber("9780702077111 0702077119")).toEqual({ isbn: "9780702077111" });
    expect(splitStandardNumber("0702077119 (pbk.)")).toEqual({ isbn: "0702077119" });
    expect(splitStandardNumber("0161-6420 (Print)")).toEqual({ issn: "0161-6420" });
  });
  it("drops links to files on someone's own computer and keeps web links", () => {
    expect(isLocalFileLink("file:///C:/x.pdf")).toBe(true);
    expect(isLocalFileLink("C:\\Users\\me\\a.pdf")).toBe(true);
    expect(isLocalFileLink("/Users/me/a.pdf")).toBe(true);
    expect(isLocalFileLink("https://example.org/a.pdf")).toBe(false);
    expect(isLocalFileLink("www.who.int/report")).toBe(false);
    expect(sanitizeRef({ type: "other", title: "T", authors: [], url: "file:///C:/x.pdf" }).url).toBeUndefined();
    expect(sanitizeRef({ type: "other", title: "T", authors: [], url: "www.who.int/report" }).url).toBe("www.who.int/report");
  });
});

describe("Mendeley BibTeX", () => {
  const parsed = parseBibtex(MENDELEY_BIB);
  it("reads every field Mendeley writes, including ISBN and edition", () => {
    expect(parsed.refs).toHaveLength(3);
    const [art, book] = parsed.refs;
    expect(art).toMatchObject({ title: "Cataract surgical outcomes in Uganda", journal: "Ophthalmology", year: 2024, volume: "131", issue: "3", pages: "245–252", doi: "10.1016/j.ophtha.2024.01.002", issn: "0161-6420", keywords: ["cataract", "Uganda", "outcomes"] });
    expect(art.authors).toEqual([{ family: "Müller", given: "Anna" }, { family: "Okello", given: "J. P." }, { literal: "World Health Organization" }]);
    expect(book).toMatchObject({ type: "book", isbn: "9780702077111", edition: "9", publisher: "Elsevier" });
  });
  it("gives the folders and counts attached PDFs", () => {
    expect(parsed.folders).toEqual([["Thesis", "Background"], ["Textbooks"], []]);
    expect(parsed.localFiles).toBe(1);
    expect(parsed.refs[2].url).toBeUndefined();
  });
  it("writes ISBN and edition back out", () => {
    const again = parseBibtex(writeBibtex([parsed.refs[1]])).refs[0];
    expect(again).toMatchObject({ isbn: "9780702077111", edition: "9" });
  });
});

describe("Mendeley RIS", () => {
  const parsed = parseRis(MENDELEY_RIS);
  it("keeps ISBN, ISSN and edition apart", () => {
    expect(parsed.refs[0]).toMatchObject({ type: "book", isbn: "9780702077111", edition: "9" });
    expect(parsed.refs[0].issn).toBeUndefined();
    expect(parsed.refs[1]).toMatchObject({ issn: "0007-1161" });
    expect(parsed.refs[1].isbn).toBeUndefined();
  });
  it("never uses a PDF path on the exporter's computer as the link", () => {
    expect(parsed.refs[0].url).toBeUndefined();
    expect(parsed.refs[1].url).toBeUndefined();
    expect(parsed.refs[2].url).toBe("https://example.org/paper");
    expect(parsed.localFiles).toBe(3);
  });
  it("round-trips ISBN and edition", () => {
    expect(parseRis(writeRis([parsed.refs[0]])).refs[0]).toMatchObject({ isbn: "9780702077111", edition: "9" });
  });
});

describe("EndNote formats", () => {
  it("reads ISBN and edition from .enw and counts attached files", () => {
    const r = parseEnw("%0 Book\n%T A book\n%A Bowling, Brad\n%7 9\n%@ 978-0-7020-7711-1\n%> file:///C:/b.pdf\n");
    expect(r.refs[0]).toMatchObject({ isbn: "9780702077111", edition: "9" });
    expect(r.localFiles).toBe(1);
  });
  it("round-trips ISBN and edition through EndNote XML", () => {
    const xml = writeEndnoteXml([{ type: "book", title: "A book", authors: [{ family: "Bowling", given: "Brad" }], isbn: "9780702077111", edition: "9" }]);
    expect(parseEndnoteXml(xml).refs[0]).toMatchObject({ isbn: "9780702077111", edition: "9" });
  });
});

describe("parseReferenceFile", () => {
  it("files each reference under its first folder and explains PDFs", () => {
    const r = parseReferenceFile("My Library.bib", MENDELEY_BIB);
    if ("error" in r) throw new Error(r.error);
    expect(r.items.map((i) => i.folder)).toEqual(["Thesis", "Textbooks", undefined]);
    expect(r.folders).toEqual(["Thesis", "Textbooks"]);
    expect(r.warnings.join(" ")).toMatch(/1 reference has a PDF attached/);
    expect(r.warnings.join(" ")).toMatch(/1 reference is in more than one folder/);
  });
  it("reports a file with nothing in it", () => {
    expect(parseReferenceFile("empty.ris", "")).toHaveProperty("error");
  });
});

describe("storage and citations", () => {
  it("stores ISBN and edition only when there is one", () => {
    const book = parseBibtex(MENDELEY_BIB).refs[1];
    const row = refToRowFields(book, "import");
    expect(row).toMatchObject({ isbn: "9780702077111", edition: "9" });
    expect(rowToRef({ ...row, title: row.title })).toMatchObject({ isbn: "9780702077111", edition: "9" });
    expect("isbn" in refToRowFields({ type: "other", title: "T", authors: [] }, "import")).toBe(false);
    expect(toCslItem(book, "1")).toMatchObject({ ISBN: "9780702077111", edition: "9" });
  });
  it("validates an edited ISBN", () => {
    expect(cleanPatch({ isbn: "978-0-7020-7711-1", edition: " 2nd " })).toMatchObject({ ok: true, fields: { isbn: "9780702077111", edition: "2nd" } });
    expect(cleanPatch({ isbn: "12345" })).toMatchObject({ ok: false });
    expect(cleanPatch({ isbn: "" })).toMatchObject({ ok: true, fields: { isbn: null } });
  });
});

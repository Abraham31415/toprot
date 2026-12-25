// Real export files that were read wrongly before (BibTeX from Google Scholar and wrapped author lists, EndNote styled titles,
// Scopus ISSNs, PubMed-format .txt), and numbered parts of a series that were taken for duplicates.
import { describe, expect, it } from "vitest";
import { parseBibtex, unlatex, writeBibtex } from "../bibtex";
import { parseEndnoteXml } from "../endnote";
import { parseRis } from "../ris";
import { parseReferenceFile } from "../parse-file";
import { splitStandardNumber, type Ref } from "../model";
import { findDuplicates } from "../dedupe";

describe("BibTeX import", () => {
  it("does not turn Google Scholar's 'and others' into an author called 'others'", () => {
    const { refs } = parseBibtex("@article{k, title={T}, author={Smith, John and Doe, Jane and others}, year={2020}}");
    expect(refs[0].authors.map((a) => a.family ?? a.literal)).toEqual(["Smith", "Doe"]);
  });

  it("splits authors when 'and' is followed by a line break (wrapped author lists)", () => {
    const { refs } = parseBibtex("@article{k, title={T}, author={Smith, John and\n    Doe, Jane\n\tand Okello, Peter}, year={2020}}");
    expect(refs[0].authors).toEqual([{ family: "Smith", given: "John" }, { family: "Doe", given: "Jane" }, { family: "Okello", given: "Peter" }]);
  });

  it("keeps 'and' inside a braced corporate author and inside names", () => {
    const { refs } = parseBibtex("@article{k, title={T}, author={{Bill and Melinda Gates Foundation} and Anderson, Sandra}, year={2020}}");
    expect(refs[0].authors).toEqual([{ literal: "Bill and Melinda Gates Foundation" }, { family: "Anderson", given: "Sandra" }]);
  });

  it("keeps Greek letters written in math mode (TGF-$\\beta$, NF-$\\kappa$B)", () => {
    const { refs } = parseBibtex("@article{k, title={Role of TGF-$\\beta$ and NF-$\\kappa$B in uveitis}, year={2020}}");
    expect(refs[0].title).toBe("Role of TGF-β and NF-κB in uveitis");
    expect(unlatex("\\ensuremath{\\Omega} and $\\omega$-3")).toBe("Ω and ω-3");
    expect(unlatex("costs \\$5")).toBe("costs $5");
  });

  it("reads the dot accent and the other accents (\\.Z, \\H o, \\k a, \\u g)", () => {
    const { refs } = parseBibtex("@article{k, title={Study in {\\.Z}ywiec}, year={2020}}");
    expect(refs[0].title).toBe("Study in Żywiec");
    expect(unlatex("Erd{\\H{o}}s, {\\k{a}}, Do{\\u{g}}an, \\.{I}stanbul")).toBe("Erdős, ą, Doğan, İstanbul");
  });

  it("keeps a URL's ~ and a DOI as written", () => {
    const { refs } = parseBibtex("@misc{k, title={T}, url={https://www.cs.example.edu/~smith/paper\\_1.pdf}, doi={10.1000/a--b}}");
    expect(refs[0].url).toBe("https://www.cs.example.edu/~smith/paper_1.pdf");
    expect(refs[0].doi).toBe("10.1000/a--b");
  });

  it("reads the university of a thesis from 'school'", () => {
    const { refs } = parseBibtex("@phdthesis{t, author={Okello, Peter}, title={A thesis}, school={Makerere University}, year=2019}");
    expect(refs[0].publisher).toBe("Makerere University");
  });

  it("writes a thesis's university as 'school' and a report's as 'institution' (what BibTeX styles print)", () => {
    const bib = writeBibtex([
      { type: "thesis", title: "A thesis", authors: [{ family: "Okello", given: "Peter" }], year: 2019, publisher: "Makerere University" },
      { type: "report", title: "A report", authors: [], year: 2019, publisher: "Ministry of Health" },
      { type: "book", title: "A book", authors: [], year: 2019, publisher: "Fountain" },
    ]);
    expect(bib).toMatch(/school = \{Makerere University\}/);
    expect(bib).toMatch(/institution = \{Ministry of Health\}/);
    expect(bib).toMatch(/publisher = \{Fountain\}/);
    expect(parseBibtex(bib).refs.map((r) => r.publisher)).toEqual(["Makerere University", "Ministry of Health", "Fountain"]);
  });
});

describe("EndNote XML import", () => {
  it("keeps the spaces between styled runs of a title (italic species names)", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><xml><records><record><ref-type name="Journal Article">17</ref-type><titles><title><style face="normal" font="default" size="100%">Prevalence of </style><style face="italic" font="default" size="100%">Chlamydia trachomatis</style><style face="normal" font="default" size="100%"> in children</style></title></titles></record></records></xml>`;
    expect(parseEndnoteXml(xml).refs[0].title).toBe("Prevalence of Chlamydia trachomatis in children");
  });
});

describe("RIS / .txt import", () => {
  it("keeps an ISSN written without its hyphen (Scopus writes SN  - 00029394)", () => {
    const { refs } = parseRis("TY  - JOUR\r\nTI  - X\r\nSN  - 00029394\r\nER  -\r\n");
    expect(refs[0].issn).toBe("0002-9394");
    expect(splitStandardNumber("1234567X").issn).toBeUndefined(); // wrong check digit: not an ISSN
    expect(splitStandardNumber("2434561x").issn).toBe("2434-561X");
  });

  it("refuses a PubMed-format .txt (MEDLINE) file with a message instead of merging it into one reference", () => {
    const medline = [
      "PMID- 31000001", "TI  - First paper about cataract.", "FAU - Smith, John", "AU  - Smith J", "DP  - 2020 May", "JT  - Ophthalmology", "",
      "PMID- 31000002", "TI  - Second paper about glaucoma.", "FAU - Doe, Jane", "AU  - Doe J", "DP  - 2019", "JT  - Eye", "",
    ].join("\n");
    const r = parseReferenceFile("pubmed-cataract-set.txt", medline);
    expect(r).toEqual({ error: expect.stringMatching(/PubMed-format.*RIS/) });
  });
});

describe("duplicates", () => {
  it("does not treat Part 1 and Part 2 (or I and II) of a series as the same work", () => {
    const a: Ref = { type: "report", title: "Uganda national trachoma survey report: part 1", authors: [{ literal: "Ministry of Health" }], year: 2019 };
    const b: Ref = { ...a, title: "Uganda national trachoma survey report: part 2" };
    const c: Ref = { type: "article-journal", title: "Diabetic retinopathy screening in Kampala: a cross-sectional study (I)", authors: [{ family: "Okello" }], year: 2020 };
    const d: Ref = { ...c, title: "Diabetic retinopathy screening in Kampala: a cross-sectional study (II)" };
    expect(findDuplicates([a, b, c, d])).toEqual([]);
  });

  it("still finds the same numbered title written twice", () => {
    const a: Ref = { type: "report", title: "Uganda national trachoma survey report: part 1", authors: [{ literal: "Ministry of Health" }], year: 2019 };
    expect(findDuplicates([a, { ...a, title: "Uganda national trachoma survey report, part 1." }])).toHaveLength(1);
  });
});

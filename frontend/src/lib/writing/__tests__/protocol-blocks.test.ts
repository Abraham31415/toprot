import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { unzipSync, strFromU8 } from "fflate";
import { validateDoc, countWords, type Doc } from "../doc";
import { renderBody } from "../html";
import { buildDocx } from "../docx";
import { PROTOCOL_BLOCKS, blockLabel, buildBlockContent, contentText, methodsSentences, protocolBlockNode, textHash, type ProtocolSnapshot } from "../protocol-blocks";

const P: ProtocolSnapshot = {
  version: 3,
  research_question: "What is the prevalence of cataract among adults over 50 in Kampala?",
  study_design: "cross-sectional",
  site: "Mulago National Referral Hospital",
  setting: "Eye clinic\n\nOutreach camps",
  anticipated_start_date: "2027-01-15", anticipated_end_date: "2027-06-30",
  target_population: "adults aged 50 years and above",
  inclusion_criteria: ["Aged 50 years or more", "  ", "Gives consent"],
  exclusion_criteria: ["Too ill to be examined"],
  calculated_sample_size: 384,
  sample_size_method: "the Kish formula with 50% prevalence and 5% precision",
  statistical_methods: "logistic regression", primary_analysis: "the prevalence with its 95% confidence interval", significance_level: 0.05, analysis_software: "Stata 18",
  ethical_approval_body: "Makerere University SOMREC",
  objectives: [
    { objective_type: "primary", description: "To determine the prevalence of cataract" },
    { objective_type: "secondary", description: "To identify associated factors" },
    { objective_type: "secondary", description: "To describe surgical coverage" },
  ],
  variables: [
    { variable_name: "Cataract", variable_type: "binary", role: "outcome", description: "Lens opacity on slit lamp" },
    { variable_name: "Age", variable_type: "continuous", role: "exposure", unit: "years" },
    { variable_name: "Study ID", variable_type: "text", role: "identifier" },
  ],
};

describe("protocol blocks are worded only from the protocol", () => {
  it("builds each block from filled-in fields and skips empty ones", () => {
    expect(contentText(buildBlockContent("objectives", P))).toBe("Primary objective: To determine the prevalence of cataract. Secondary objectives To identify associated factors To describe surgical coverage");
    const pop = buildBlockContent("population", P);
    expect(pop.map((n) => n.type)).toEqual(["paragraph", "paragraph", "bulletList", "paragraph", "bulletList"]);
    expect(pop[2].content).toHaveLength(2); // the blank criterion is dropped
    const design = contentText(buildBlockContent("design_setting", P));
    expect(design).toContain("Study period: 15 January 2027 to 30 June 2027.");
    expect(buildBlockContent("design_setting", P).filter((n) => contentText([n]).startsWith("Outreach"))).toHaveLength(1); // a second paragraph keeps its break
    // The design statement and the setting are separate blocks; the old combined block still builds for saved manuscripts.
    expect(contentText(buildBlockContent("study_design", P))).toBe("Study design: cross-sectional.");
    const setting = contentText(buildBlockContent("setting", P));
    expect(setting).toContain("Study site: Mulago National Referral Hospital.");
    expect(setting).not.toContain("Study design");
    expect(design).toBe(`Study design: cross-sectional. ${setting}`);
    const vars = contentText(buildBlockContent("variables", P));
    expect(vars).toContain("Cataract (binary): Lens opacity on slit lamp");
    expect(vars).toContain("Age (continuous; unit: years)");
    expect(vars).not.toContain("Study ID");
    expect(buildBlockContent("data_collection", P)).toEqual([]);
    expect(buildBlockContent("ethics", { version: 1 })).toEqual([]);
    expect(protocolBlockNode("data_collection", P)).toBeNull();
  });
  it("words the methods paragraph like the document service does", () => {
    expect(methodsSentences(P)).toEqual([
      "This cross-sectional study will be conducted at Mulago National Referral Hospital among adults aged 50 years and above.",
      "Eligible participants must meet the following inclusion criteria: Aged 50 years or more; Gives consent.",
      "Participants will be excluded if they meet any of the following: Too ill to be examined.",
      "A total sample size of 384 participants was determined necessary for this study, calculated based on the Kish formula with 50% prevalence and 5% precision.",
      "The primary analysis will be the prevalence with its 95% confidence interval, using logistic regression performed in Stata 18, with statistical significance set at alpha = 0.05.",
    ]);
    expect(methodsSentences({ version: 1 })).toEqual([]);
  });
  it("records the version and a hash of its text, so an edit can be noticed", () => {
    const n = protocolBlockNode("sample_size", P)!;
    expect(n.attrs).toEqual({ field: "sample_size", version: 3, hash: textHash(contentText(n.content!)) });
    const edited = JSON.parse(JSON.stringify(n.content));
    edited[0].content[1].text = "400 participants.";
    expect(textHash(contentText(edited))).not.toBe(n.attrs!.hash);
  });
});

describe("protocol blocks in stored manuscripts", () => {
  const doc = (): Doc => ({ type: "doc", content: PROTOCOL_BLOCKS.map((b) => protocolBlockNode(b.id, P)).filter((n): n is NonNullable<typeof n> => !!n) });
  it("are accepted by the server and counted as words", () => {
    const d = validateDoc(doc());
    expect(d.content.every((n) => n.type === "protocolBlock")).toBe(true);
    expect(countWords(d)).toBeGreaterThan(80);
  });
  it("still accept and reword the old combined design and setting block", () => {
    const old = protocolBlockNode("design_setting", P)!;
    const d = validateDoc({ type: "doc", content: [old] });
    expect(d.content[0].attrs).toMatchObject({ field: "design_setting", version: 3 });
    expect(blockLabel("design_setting")).toBe("Study design and setting");
    expect(PROTOCOL_BLOCKS.some((b) => (b.id as string) === "design_setting")).toBe(false); // not offered for new text
  });
  it("are refused with an unknown field or with content other than paragraphs, lists and tables", () => {
    expect(() => validateDoc({ type: "doc", content: [{ type: "protocolBlock", attrs: { field: "no_such_part" }, content: [{ type: "paragraph" }] }] })).toThrow(/unknown part/);
    expect(() => validateDoc({ type: "doc", content: [{ type: "protocolBlock", attrs: { field: "ethics" }, content: [{ type: "heading", attrs: { level: 2 } }] }] })).toThrow(/paragraphs, lists and tables/);
    expect(() => validateDoc({ type: "doc", content: [{ type: "protocolBlock", attrs: { field: "ethics" }, content: [] }] })).toThrow(/paragraphs, lists and tables/);
    expect(validateDoc({ type: "doc", content: [{ type: "protocolBlock", attrs: { field: "abbreviations" }, content: [{ type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph" }] }] }] }] }] }).content[0].content?.[0].type).toBe("table");
    expect(validateDoc({ type: "doc", content: [{ type: "protocolBlock", attrs: { field: "ethics", version: -2, hash: "<x>" }, content: [{ type: "paragraph" }] }] }).content[0].attrs).toEqual({ field: "ethics", version: 1, hash: "00000000" });
  });
  it("export to PDF and Word as ordinary paragraphs and lists", async () => {
    const html = renderBody(doc(), null, { title: "T" });
    expect(html).toContain("<li><p>Gives consent</p></li>");
    expect(html).toContain("<strong>Study design: </strong>");
    const built = await buildDocx(doc(), null, { title: "T" });
    const xml = strFromU8(unzipSync(new Uint8Array(await Packer.toBuffer(built)))["word/document.xml"]);
    expect(xml).toContain("Too ill to be examined");
    expect(xml).toContain("Kish formula");
  });
});

describe("sample size per objective", () => {
  it("lists each objective's calculation in place of the single one", () => {
    const ref = "11111111-1111-4111-8111-111111111111";
    const p: ProtocolSnapshot = {
      ...P,
      objectives: [{ objective_type: "secondary", description: "To determine the prevalence of retinopathy", ref }],
      objective_sample_sizes: { calcs: { [ref]: { method: "single_proportion", inputs: { p: 0.5, d: 0.05, conf: 0.95 } } }, adjust: { nonresponse: 0.1 } },
    };
    const text = contentText(buildBlockContent("sample_size", p));
    expect(text).toContain("Specific objective 1 (To determine the prevalence of retinopathy): single proportion (prevalence) formula");
    expect(text).toContain("the study will recruit 428 participants");
    expect(text).not.toContain("Kish formula");
  });
});


describe("renamed variables in the protocol document", () => {
  const ref = "11111111-1111-4111-8111-111111111111";
  const R: ProtocolSnapshot = {
    ...P,
    objectives: [{ objective_type: "secondary", description: "To compare birth weight by smoking", ref }],
    variables: [
      { variable_name: "Birth weight of the baby", variable_slug: "birth_weight", variable_type: "continuous", role: "outcome" },
      { variable_name: "Maternal smoking", variable_slug: "smoking", variable_type: "binary", role: "exposure" },
    ],
    analysis_plan: [{ objective_ref: ref, outcome: "birth_weight", exposure: "smoking", method: "t-test" }, { objective_ref: ref, outcome: "free text outcome", exposure: "", method: "" }],
    conceptual_framework: {
      boxes: [
        { id: "a", variable: "smoking", label: "Smoking", group: "independent", x: 20, y: 60 },
        { id: "b", variable: "birth_weight", label: "Birth weight", group: "dependent", x: 600, y: 60 },
      ],
      arrows: [{ from: "a", to: "b" }],
    },
  };

  it("names planned outcomes and exposures by the variable's current name, not its slug", () => {
    const text = contentText(buildBlockContent("analysis_plan", R));
    expect(text).toContain("Outcome: Birth weight of the baby; exposure: Maternal smoking; method: t-test");
    expect(text).toContain("Outcome: free text outcome");
  });

  it("labels framework boxes with the variable's current name", () => {
    const text = contentText(buildBlockContent("conceptual_framework", R));
    expect(text).toBe("Maternal smoking is expected to be associated with birth weight of the baby.");
    expect(text).not.toContain("→");
  });
});

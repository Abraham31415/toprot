import { describe, expect, it } from "vitest";
import { decodeDataset, encodeDataset } from "../../codec";
import { apply, OperationSchema } from "../../transform";
import type { Cell, Dataset } from "../../types";
import { build, type Draft } from "../build";
import { asFinding, describeColumns, findingExpr, readYes } from "../columns";
import { PREPARE_SYSTEM, readPlan, requestText, type RawPlan } from "../plan";
import { answersText, MAX_ANSWER_COLUMNS, whatIsSent } from "../send";
import { PARTS, wideExam } from "./exam";
import { table } from "./made-up";

// An examination recorded as categories, one column for each part of each eye, in a dataset too wide to describe in full.
const REQUEST = "I want a column that checks if someone has an ocular manifestation or not. Anyone with a positive exam finding in the left or right eye has one";
const EXAM = ["re", "le"].flatMap((e) => PARTS.map(([p]) => `${p}_${e}`));
const ask = (over: object = {}) => ({ request: REQUEST, task: null, answersOf: [] as string[], replies: [], ...over });
const any = (findings: RawPlan["steps"][number]["findings"]): RawPlan => ({
  outcome: "plan", message: "", choices: [], answers_for: [], nearest: "none", checks: [],
  steps: [{ action: "any_of", name: "ocular_manifestation", label: "Ocular manifestation", columns: [], conditions: [], findings, expr: "", groups: [], ordered: false, cuts: [], cut_labels: [], separator: "none" }],
});
const both = (...parts: string[]) => parts.flatMap((p) => [`${p}_re`, `${p}_le`]);
const READ = [
  { columns: both("eyelids", "conjunctiva", "iris", "pupil"), no: ["Normal"], not_known: [] }, { columns: both("cornea", "lens"), no: ["Clear"], not_known: [] }, { columns: both("anterior_chamber"), no: ["Deep and quiet"], not_known: [] },
  { columns: both("vitreous"), no: ["Clear"], not_known: ["Not assessable"] }, { columns: both("optic_disc", "vessels", "macula", "periphery"), no: ["Normal"], not_known: ["Not assessable"] },
];
const draftOf = (p: ReturnType<typeof readPlan>): Draft => { if (p.kind !== "steps") throw new Error(JSON.stringify(p)); return p.drafts[0]; };

describe("an examination of both eyes in a wide dataset", () => {
  const d = wideExam();
  it("describes both eyes' columns, and names the ones that do not fit", () => {
    const s = whatIsSent(d, ask());
    expect(s.columns).toEqual(expect.arrayContaining(EXAM));
    expect(s.columns.length + s.names.length + s.more).toBe(d.variables.length - 1);
    expect(s.names.length).toBeGreaterThan(0);
  });
  it("keeps both eyes when the request says nothing about eyes but names one", () => {
    expect(whatIsSent(d, ask({ request: "Group macula_re" })).columns).toEqual(expect.arrayContaining(["macula_re", "macula_le"]));
  });
  it("asks for every column at once, and sends the answers of them all", () => {
    const p = readPlan({ ...any([]), steps: [], outcome: "needs_answers", message: "To tell which are findings.", answers_for: EXAM }, d, { answersOf: [] });
    expect(p).toMatchObject({ kind: "answers", columns: EXAM });
    const s = whatIsSent(d, ask({ answersOf: EXAM }));
    for (const c of EXAM) expect(s.text).toContain(`\n${c}\n  "`);
    expect(s.text).toContain(answersText(d, EXAM).text);
  });
  it("counts every answer that is not normal, and not known where it could not be seen", () => {
    const p = readPlan(any(READ), d, { answersOf: EXAM });
    expect(p).toMatchObject({ left: [] });
    const r = build(d, draftOf(p));
    // 30 patients have one finding each. Patient 4 has none, with a part that could not be seen.
    expect(r).toMatchObject({ ok: true, built: { counts: [{ label: "No", n: 29 }, { label: "Yes", n: 30 }, { label: "Not known", n: 1 }], warnings: [] } });
  });
  it("can be saved and opened again with the new column", async () => {
    // Each part has two normal answers and one that is not known, and a blank counts as no: a formula of a few thousand characters.
    const cells = ["Normal", "No abnormality detected", "Could not be examined", "Scarring", null];
    const exam = table(Object.fromEntries(EXAM.map((c, k) => [c, { cells: cells.map((_, i) => cells[k ? (i === 3 ? 0 : i) : i]) }])));
    const r = build(exam, { ...draftOf(readPlan(any([{ columns: EXAM, no: ["Normal", "No abnormality detected"], not_known: ["Could not be examined"] }]), exam, { answersOf: EXAM })), blank: "no" } as Draft);
    if (!r.ok) throw new Error(r.error);
    const step = OperationSchema.parse(r.built.op), after = apply(exam, step).dataset, made = after.variables.at(-1)!;
    expect(made.formula!.length).toBeGreaterThan(2000);
    expect(after.columns.at(-1)).toEqual([0, 0, null, 1, 0]);
    const { gz, checksum } = await encodeDataset(after);
    const opened = await decodeDataset(gz, checksum);
    expect(opened.columns).toEqual(after.columns);
    expect(opened.variables.at(-1)!.formula).toBe(made.formula);
  });
  it("stays under the feature's limit with everything at its largest", () => {
    const long = (s: string, n: number) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
    const big = table(Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`part_${i}_${i % 2 ? "re" : "le"}`, { v: { label: long("A long label ", 200) }, cells: Array.from({ length: 60 }, (_, k) => `${long("answer ", 36)}${k % 6}`) }])));
    const q = ask({ request: long("finding ", 800), answersOf: big.variables.slice(0, MAX_ANSWER_COLUMNS).map((v) => v.name), replies: Array.from({ length: 3 }, () => ({ question: long("q ", 300), answer: long("a ", 300) })) });
    const sent = whatIsSent(big, q, { design: long("d ", 200), question: long("r ", 400), vars: Array.from({ length: 50 }, (_, i) => ({ slug: `v${i}`, name: long("name ", 100), type: "binary", role: "outcome", description: long("words ", 300) })) as never });
    expect(answersText(big, q.answersOf).left.length).toBeGreaterThan(0);
    expect(PREPARE_SYSTEM.length + 700 + requestText(q).length + sent.text.length + 300).toBeLessThan(32_000);
    expect(sent.text.length).toBeGreaterThan(15_000);
  });
});

describe("reading a category as found or not", () => {
  const d = table({ macula_re: { cells: ["Normal", "Scar", "Not assessable", null, "Normal"] }, macula_le: { cells: ["Normal", "Normal", "Normal", "Normal", "Oedema"] } });
  const read = (f: RawPlan["steps"][number]["findings"], answersOf = ["macula_re", "macula_le"], x: Dataset = d) => readPlan(any(f), x, { answersOf });
  const F = { columns: ["macula_re", "macula_le"], no: ["Normal"], not_known: ["Not assessable"] };
  const made = (blank: "no" | "unknown") => { const r = build(d, { ...draftOf(read([F])), blank } as Draft); if (!r.ok) throw new Error(r.error); return r.built; };
  it("gives each patient the right answer, whatever a blank means", () => {
    expect(build(d, draftOf(read([F])))).toMatchObject({ ok: false, ask: "blank" });
    expect(made("unknown").added.columns[0]).toEqual([0, 1, null, null, 1]);
    expect(made("no").added.columns[0]).toEqual([0, 1, null, 0, 1]);
    for (const b of ["no", "unknown"] as const) expect(apply(d, made(b).op).dataset.columns[2]).toEqual(made(b).added.columns[0]);
  });
  it("writes a formula that agrees with the answers read, for every mix", () => {
    const c = describeColumns(d)[0], cells = d.columns[0];
    for (const [no, unknown] of [[["Normal"], []], [["Normal"], ["Not assessable"]], [[], []], [[], ["Not assessable"]], [["Normal", "Scar"], ["Not assessable"]]] as string[][][]) for (const blankIsNo of [false, true]) {
      const f = asFinding(c, no, unknown)!, out = apply(d, { op: "compute", name: "x", expr: findingExpr(f, blankIsNo) }).dataset.columns[2];
      expect(out).toEqual(cells.map((x): Cell => (x === null && blankIsNo ? 0 : readYes(f, x))));
    }
  });
  it("refuses an invented answer, and a column whose answers were not sent", () => {
    expect(read([{ ...F, no: ["Healthy"] }])).toMatchObject({ kind: "no", message: expect.stringContaining('"Healthy" is not an answer in macula_re, macula_le') });
    expect(read([F], ["macula_re"])).toMatchObject({ kind: "no", message: expect.stringContaining("The answers in macula_le were not sent") });
    expect(read([{ ...F, columns: ["retina_re"] }])).toMatchObject({ kind: "no", message: expect.stringContaining('no column called "retina_re"') });
  });
  it("does not ask for the same answers twice", () => {
    expect(readPlan({ ...any([]), steps: [], outcome: "needs_answers", answers_for: ["macula_re"] }, d, { answersOf: ["macula_re"] })).toMatchObject({ kind: "no", message: expect.stringContaining("the answers it was sent") });
  });
  it("counts findings, and works for one column", () => {
    const p = readPlan({ ...any([F]), steps: [{ ...any([F]).steps[0], action: "count_of", name: "n" }] }, d, { answersOf: F.columns }), r = build(d, { ...draftOf(p), blank: "no" } as Draft);
    expect(r.ok && r.built.added.columns[0]).toEqual([0, 1, null, 0, 1]);
    expect(build(d, { ...draftOf(read([{ ...F, columns: ["macula_le"], not_known: [] }])) })).toMatchObject({ ok: true });
  });
});

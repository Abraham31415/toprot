import { describe, expect, it } from "vitest";
import { eggerTest, leaveOneOut, metaAnalysis, subgroupAnalysis, type Effect } from "../engine/meta";
import { runAnalysis } from "../engine/run";
import type { Dataset } from "../types";

// Expected numbers from R 4 with metafor 4.4.0 on metafor's dat.bcg (log risk ratios): rma(test = "knha") with predict, leave1out,
// regtest(model = "lm"), and rma per allocation subgroup with rma(method = "FE") on the subgroup estimates. Script: metaD.R in the
// pull request description.
const yi = [-0.88931133392, -1.585388657201, -1.3480731483, -1.441551190021, -0.217547322211, -0.786115585819, -1.620898223598, 0.011952333524, -0.469417648738, -1.371344803473, -0.339358828338, 0.445913400571, -0.017313948217];
const vi = [0.325584765004, 0.194581121398, 0.415367965368, 0.020010031902, 0.05121017217, 0.006905618456, 0.223017247572, 0.003961579298, 0.056434210463, 0.073024793613, 0.012412213972, 0.5325058452, 0.071404659684];
const alloc = "random,random,random,random,alternate,alternate,random,random,random,systematic,systematic,systematic,systematic".split(",");
const eff: Effect[] = yi.map((y, i) => ({ yi: y, vi: vi[i] }));
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));

describe("Hartung-Knapp adjustment against metafor", () => {
  it("REML", () => {
    const m = metaAnalysis(eff, "REML", 0.95, { hk: true });
    close(m.est, -0.7145323484); close(m.se, 0.1807917455); close(m.ciLo, -1.108443723); close(m.ciHi, -0.3206209737);
    close(m.z, -3.95223989); close(m.p, 0.001920015085, 1e-5); close(m.tau2, 0.313243326, 1e-5); close(m.piLo!, -1.996016967, 1e-5); close(m.piHi!, 0.5669522703, 1e-5);
    expect(m.hk).toBe(true);
  });
  it("DerSimonian-Laird", () => {
    const m = metaAnalysis(eff, "DL", 0.95, { hk: true });
    close(m.est, -0.7141172221); close(m.se, 0.1806966283); close(m.ciLo, -1.107821354); close(m.ciHi, -0.32041309); close(m.p, 0.001920766767, 1e-5);
    close(m.piLo!, -1.987206963); close(m.piHi!, 0.5589725193);
  });
  it("is ignored by a common-effect model", () => {
    expect(metaAnalysis(eff, "EE", 0.95, { hk: true })).toEqual(metaAnalysis(eff, "EE"));
  });
});

describe("leave-one-out against metafor", () => {
  it("REML with Hartung-Knapp", () => {
    const l = leaveOneOut(eff, "REML", 0.95, { hk: true });
    const est = [-0.707083788, -0.6540312004, -0.685554418, -0.6284094079, -0.764170095, -0.7108765649, -0.6552475998, -0.7947676109, -0.7411972993, -0.6530329258, -0.7578586252, -0.7598120973, -0.7775361808];
    const lo = [-1.1340809388, -1.0532721724, -1.1008700951, -1.0288504903, -1.1866407242, -1.1505160418, -1.0531886643, -1.1959964423, -1.1746176446, -1.0639330175, -1.1880814415, -1.1535631547, -1.1859084379];
    const tau2 = [0.3361567453, 0.2925830856, 0.3207380569, 0.2627583562, 0.3278032586, 0.3595541812, 0.2930258699, 0.2731830341, 0.3494520099, 0.2987246009, 0.3404882653, 0.3081622027, 0.3037333266];
    const I2 = [93.2259349111, 92.2539555055, 92.9354144023, 90.4124708003, 92.7634357348, 90.9118100889, 92.2777177245, 87.0313670666, 93.2132620378, 92.2322332511, 91.8109514233, 92.6782056989, 92.3443996196];
    const p = [0.003856205837, 0.004129059218, 0.003935065219, 0.005389976046, 0.002154493195, 0.004481572554, 0.003997475716, 0.001136700434, 0.003133211354, 0.004988090129, 0.002576014231, 0.001372201162, 0.001509186452];
    l.forEach((f, i) => { close(f.est, est[i], 1e-5); close(f.ciLo, lo[i], 1e-5); close(f.tau2, tau2[i], 1e-4); close(f.I2, I2[i], 1e-4); close(f.p, p[i], 1e-4); });
  });
  it("DerSimonian-Laird with Hartung-Knapp", () => {
    const l = leaveOneOut(eff, "DL", 0.95, { hk: true });
    const est = [-0.7051251984, -0.6545158751, -0.6848417487, -0.6186968707, -0.7640357017, -0.7127273366, -0.6556939494, -0.7900865999, -0.7392633565, -0.6525852046, -0.7606941742, -0.7600128183, -0.7789237401];
    const tau2 = [0.312171499, 0.2999745908, 0.3085270698, 0.2167335579, 0.3262088827, 0.3829190218, 0.3005712763, 0.2108852326, 0.3266092603, 0.2946448785, 0.387809199, 0.3093804463, 0.3177032799];
    l.forEach((f, i) => { close(f.est, est[i]); close(f.tau2, tau2[i]); });
  });
  it("REML with the z test", () => {
    const hi = [-0.3347670211, -0.2998747504, -0.3215769011, -0.2822426348, -0.3882732195, -0.3183857939, -0.3015262959, -0.4422137727, -0.3557215439, -0.2918752394, -0.374123429, -0.4029203366, -0.4138923664];
    leaveOneOut(eff, "REML").forEach((f, i) => close(f.ciHi, hi[i], 1e-5));
    expect(() => leaveOneOut(eff.slice(0, 2), "REML")).toThrow(/three/);
  });
});

describe("Egger's test against metafor regtest(model = \"lm\")", () => {
  it("BCG trials", () => {
    const e = eggerTest(eff);
    close(e.t, -1.401282002); close(e.p, 0.1887069951, 1e-5); expect(e.df).toBe(11);
    close(e.slope, -2.1120421209); close(e.slopeSe, 1.5072213284); close(e.intercept, -0.1909286424);
  });
});

describe("subgroup analysis against metafor", () => {
  const groups = ["random", "alternate", "systematic"].map((g) => ({ name: g, effects: eff.filter((_, i) => alloc[i] === g) }));
  it("separate tau² per subgroup and the test for subgroup differences", () => {
    const s = subgroupAnalysis(groups, "REML");
    const want = [[-0.9709644758, 0.2759557015, 0.3925265491, 89.93428208, 110.2132612], [-0.5407929618, 0.2816016131, 0.1325770399, 82.02251557, 5.562513508], [-0.424207343, 0.3597453874, 0.4003462968, 86.4221318, 16.59186358]];
    s.groups.forEach((g, i) => { close(g.fit!.est, want[i][0], 1e-5); close(g.fit!.se, want[i][1], 1e-5); close(g.fit!.tau2, want[i][2], 1e-4); close(g.fit!.I2, want[i][3], 1e-4); close(g.fit!.Q, want[i][4]); });
    close(s.Q, 1.861446141, 1e-5); expect(s.df).toBe(2); close(s.p, 0.3942685233, 1e-5);
  });
  it("with Hartung-Knapp", () => {
    const s = subgroupAnalysis(groups, "REML", 0.95, { hk: true });
    close(s.groups[0].fit!.se, 0.2531275648, 1e-5); close(s.groups[0].fit!.ciLo, -1.590345314, 1e-5);
    close(s.groups[1].fit!.ciLo, -4.118880712, 1e-5); close(s.groups[2].fit!.ciHi, 0.7348984109, 1e-5);
  });
  it("counts a one-study subgroup by its own result", () => {
    const s = subgroupAnalysis([{ name: "a", effects: eff.slice(0, 4) }, { name: "b", effects: eff.slice(4, 5) }], "DL");
    expect(s.groups[1].fit).toBeNull(); expect(s.groups[1].single).toEqual(eff[4]); expect(s.df).toBe(1);
    expect(() => subgroupAnalysis([{ name: "a", effects: eff }], "DL")).toThrow(/two subgroups/);
  });
});

describe("the meta-analysis method with the new options", () => {
  // The same 13 trials given as log risk ratios with standard errors, twice over as two outcomes, with the allocation as a subgroup.
  const n = yi.length;
  const d: Dataset = {
    variables: [
      { name: "study", label: "", type: "string", measure: "nominal" }, { name: "yi", label: "", type: "numeric", measure: "scale" },
      { name: "se", label: "", type: "numeric", measure: "scale" }, { name: "alloc", label: "", type: "string", measure: "nominal" },
      { name: "review_outcome", label: "", type: "string", measure: "nominal" },
    ] as Dataset["variables"],
    columns: [
      [...yi.map((_, i) => `Trial ${i + 1}`), ...yi.map((_, i) => `Trial ${i + 1}`)], [...yi, ...yi.map((y) => y / 2)],
      [...vi.map(Math.sqrt), ...vi.map(Math.sqrt)], [...alloc, ...alloc], [...Array(n).fill("TB"), ...Array(n).fill("Other")],
    ],
  } as Dataset;
  const base = { study: "study", input: "generic", yi: "yi", se: "se", logScale: true, model: "REML", onlyVar: "review_outcome", onlyLevel: "TB", conf: "0.95" };

  it("pools one outcome with Hartung-Knapp, subgroups, leave-one-out and Egger's test", () => {
    const { result } = runAnalysis("meta_analysis", { ...base, hk: true, subgroup: "alloc", loo: true }, d);
    close(Math.log(Number(result.keyResults.estimate)), -0.7145323484);
    close(Number(result.keyResults.subgroup_Q), 2.0383450705, 1e-5); close(Number(result.keyResults.subgroup_p), 0.3608934433, 1e-5);
    close(Number(result.keyResults.egger_p), 0.1887069951, 1e-5);
    expect(result.n.used).toBe(13);
    // Rows for the other outcome are not missing data: they are left out of the count and named as another outcome's.
    expect(result.n).toMatchObject({ total: 13, excluded: 0 });
    expect(result.warnings.map((w) => w.text)).toContain("13 rows for other values of review_outcome are not part of this analysis.");
    expect(result.warnings.some((w) => /missing values/.test(w.text))).toBe(false);
    expect(result.tables.map((t) => t.title)).toEqual([
      "Studies", "Pooled estimate: random-effects model (restricted maximum likelihood) with the Hartung-Knapp adjustment", "Heterogeneity", "Subgroups by alloc",
      "Sensitivity analysis: each study left out in turn", "Egger's test for funnel plot asymmetry",
    ]);
    const forest = result.charts.find((c) => c.kind === "forest");
    expect(forest && forest.kind === "forest" && forest.rows.filter((r) => r.kind === "pooled").map((r) => r.label)).toEqual(["Subtotal (random effects)", "Subtotal (random effects)", "Subtotal (random effects)", "Total (random effects)"]);
    expect(forest && forest.kind === "forest" && forest.notes?.at(-1)).toMatch(/^Test for subgroup differences: Q = 2.04, df = 2/);
    expect(result.charts.map((c) => c.kind)).toEqual(["forest", "funnel"]);
    expect(result.methodsText).toMatch(/Hartung-Knapp/);
    expect(result.title).toMatch(/: TB$/);
  });
  it("draws study squares by weight and the prediction interval without subgroups", () => {
    const { result } = runAnalysis("meta_analysis", base, d);
    const forest = result.charts[0];
    if (forest.kind !== "forest") throw new Error("no forest plot");
    expect(forest.rows.map((r) => r.kind)).toEqual([...Array(13).fill("study"), "pooled", "pi"]);
    close(forest.rows.slice(0, 13).reduce((s2, r) => s2 + (r.weight ?? 0), 0), 100);
    expect(forest.rows[13].text).toMatch(/^0\.\d\d \[0\.\d\d, 0\.\d\d\]$/);
    expect(forest.effectLabel).toBe("Effect [95% CI]");
  });
  it("asks for the value when only the variable is chosen", () => {
    expect(() => runAnalysis("meta_analysis", { ...base, onlyLevel: "" }, d)).toThrow();
  });
});

// PRISMA 2020 flow diagram for a new systematic review that searched databases and registers (Page et al., BMJ 2021;372:n71).
// Every number comes from the researcher's own records: the searches they logged, the screening decisions they made and the
// removals they entered. Where the numbers do not add up, the diagram says so instead of adjusting them.

export type TitleAbstract = "include" | "exclude" | "maybe";
export type FullText = "include" | "exclude" | "not_retrieved";
export type ScreeningRow = { referenceId: string; titleAbstract: TitleAbstract | null; fullText: FullText | null; reason: string };
export type SearchRow = { source: string; kind: "database" | "register" | "other"; recordsIdentified: number | null; resultsCount: number | null };
export type Removals = { duplicates: number; automation: number; other: number };

export type PrismaCounts = {
  databases: { source: string; n: number }[];
  databasesTotal: number;
  registersTotal: number;
  otherSources: { source: string; n: number }[];
  removed: Removals;
  screened: number;
  excludedAtScreening: number;
  soughtForRetrieval: number;
  notRetrieved: number;
  assessed: number;
  excludedWithReasons: { reason: string; n: number }[];
  included: number;
  /** Things to sort out before the diagram is final. Empty when the diagram is consistent. */
  warnings: string[];
};

export const FULL_TEXT_REASONS = [
  "Wrong population", "Wrong exposure or intervention", "Wrong comparator", "Wrong outcome", "Wrong study design",
  "Wrong setting", "Duplicate report of an included study", "Not primary research", "Full text not in a language we read",
];

const sumBy = (rows: SearchRow[]) => {
  const m = new Map<string, number>();
  for (const r of rows) {
    const n = r.recordsIdentified ?? r.resultsCount ?? 0;
    const key = r.source.trim() || "Unnamed source";
    m.set(key, (m.get(key) ?? 0) + n);
  }
  return [...m].map(([source, n]) => ({ source, n }));
};

/**
 * Whether a collection's records are in the review set. `reviewCollections` are the collections the review screens; when it
 * names none, the review set is all of the project's references.
 */
export function inReviewSet(collectionId: string | null, reviewCollections: readonly string[]): boolean {
  return reviewCollections.length === 0 || (collectionId !== null && reviewCollections.includes(collectionId));
}

/** The review set: the references in any of the review's collections, or all of them when it names none. */
export function reviewSetOf<T extends { collectionId: string | null }>(references: T[], reviewCollections: readonly string[]): T[] {
  if (!reviewCollections.length) return references;
  const chosen = new Set(reviewCollections);
  return references.filter((r) => r.collectionId !== null && chosen.has(r.collectionId));
}

/**
 * Counts for the diagram. `setSize` is the number of records in the review set (the references being screened, from
 * reviewSetOf), so records not yet screened can be reported.
 */
export function prismaCounts(searches: SearchRow[], screening: ScreeningRow[], removed: Removals, setSize: number): PrismaCounts {
  const databases = sumBy(searches.filter((s) => s.kind === "database"));
  const registers = sumBy(searches.filter((s) => s.kind === "register"));
  const otherSources = sumBy(searches.filter((s) => s.kind === "other"));
  const databasesTotal = databases.reduce((a, b) => a + b.n, 0);
  const registersTotal = registers.reduce((a, b) => a + b.n, 0);

  const ta = screening.filter((s) => s.titleAbstract);
  const screened = ta.filter((s) => s.titleAbstract !== "maybe").length;
  const maybe = ta.filter((s) => s.titleAbstract === "maybe").length;
  const excludedAtScreening = ta.filter((s) => s.titleAbstract === "exclude").length;
  const sought = ta.filter((s) => s.titleAbstract === "include");
  const notRetrieved = sought.filter((s) => s.fullText === "not_retrieved").length;
  const assessedRows = sought.filter((s) => s.fullText === "include" || s.fullText === "exclude");
  const reasons = new Map<string, number>();
  for (const s of assessedRows) if (s.fullText === "exclude") { const r = s.reason.trim() || "No reason given"; reasons.set(r, (reasons.get(r) ?? 0) + 1); }
  const included = assessedRows.filter((s) => s.fullText === "include").length;

  const warnings: string[] = [];
  const unscreened = setSize - ta.length;
  if (unscreened > 0) warnings.push(`${unscreened} record${unscreened === 1 ? " has" : "s have"} not been screened yet.`);
  if (maybe) warnings.push(`${maybe} record${maybe === 1 ? " is" : "s are"} marked Maybe. Decide include or exclude before reporting; they are not counted as screened.`);
  const pending = sought.filter((s) => !s.fullText).length;
  if (pending) warnings.push(`${pending} record${pending === 1 ? "" : "s"} included at title and abstract still need${pending === 1 ? "s" : ""} a full-text decision.`);
  const identified = databasesTotal + registersTotal;
  const afterRemoval = identified - removed.duplicates - removed.automation - removed.other;
  if (otherSources.length) warnings.push("Searches logged as \"Other source\" (citation searching, websites) belong in the second column of the PRISMA 2020 diagram for reviews that used other methods. This diagram shows databases and registers only, so draw that column yourself from the PRISMA template.");
  if (!searches.length) warnings.push("No searches are logged yet, so the identification numbers are empty.");
  else if (afterRemoval !== screened + maybe + Math.max(0, unscreened)) {
    warnings.push(`Records identified (${identified.toLocaleString("en-GB")}) minus records removed before screening (${(identified - afterRemoval).toLocaleString("en-GB")}) is ${afterRemoval.toLocaleString("en-GB")}, but the review set holds ${setSize.toLocaleString("en-GB")} records. Check the records identified per search, the removals, or which references are in the review set.`);
  }

  return {
    databases, databasesTotal, registersTotal, otherSources, removed, screened, excludedAtScreening,
    soughtForRetrieval: sought.length, notRetrieved, assessed: assessedRows.length,
    excludedWithReasons: [...reasons].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n), included, warnings,
  };
}

// ---- Drawing ----

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const n = (x: number) => x.toLocaleString("en-GB");

/** Wraps text to a width in characters. */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      if (line && (line + " " + word).length > width) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  return out;
}

type Box = { x: number; y: number; w: number; lines: string[] };
const LINE = 15, PAD = 10;
const boxHeight = (b: Box) => b.lines.length * LINE + PAD * 2;

function drawBox(b: Box, h: number): string {
  const text = b.lines.map((l, i) => `<tspan x="${b.x + PAD}" y="${b.y + PAD + LINE * (i + 1) - 4}">${esc(l)}</tspan>`).join("");
  return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${h}" fill="#ffffff" stroke="#333333" stroke-width="1"/><text font-family="Arial, Helvetica, sans-serif" font-size="12" fill="#111111">${text}</text>`;
}
const arrow = (x1: number, y1: number, x2: number, y2: number) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#333333" stroke-width="1.2" marker-end="url(#arrow)"/>`;

/** The PRISMA 2020 flow diagram (databases and registers) as a standalone SVG. */
export function prismaSvg(c: PrismaCounts, title = "PRISMA 2020 flow diagram"): string {
  const L = 150, W = 300, GAP = 40, R = L + W + GAP, RW = 300;
  const idLines = ["Records identified from:", `Databases (n = ${n(c.databasesTotal)})`, ...c.databases.map((d) => `  ${d.source} (n = ${n(d.n)})`), `Registers (n = ${n(c.registersTotal)})`];
  const rows: [string[], string[] | null][] = [
    [idLines, ["Records removed before screening:", `Duplicate records removed (n = ${n(c.removed.duplicates)})`, `Records marked as ineligible by automation tools (n = ${n(c.removed.automation)})`, `Records removed for other reasons (n = ${n(c.removed.other)})`]],
    [[`Records screened (n = ${n(c.screened)})`], [`Records excluded (n = ${n(c.excludedAtScreening)})`]],
    [[`Reports sought for retrieval (n = ${n(c.soughtForRetrieval)})`], [`Reports not retrieved (n = ${n(c.notRetrieved)})`]],
    [[`Reports assessed for eligibility (n = ${n(c.assessed)})`], ["Reports excluded:", ...(c.excludedWithReasons.length ? c.excludedWithReasons.map((r) => `${r.reason} (n = ${n(r.n)})`) : ["(n = 0)"])]],
    [[`Studies included in review (n = ${n(c.included)})`], null],
  ];
  const stageOf = ["Identification", "Screening", "Screening", "Screening", "Included"];
  let y = 60;
  const parts: string[] = [];
  const centres: { y1: number; y2: number }[] = [];
  const stageSpans: { stage: string; y1: number; y2: number }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const left: Box = { x: L, y, w: W, lines: rows[i][0].flatMap((t) => wrap(t, 44)) };
    const right: Box | null = rows[i][1] ? { x: R, y, w: RW, lines: rows[i][1]!.flatMap((t) => wrap(t, 44)) } : null;
    const h = Math.max(boxHeight(left), right ? boxHeight(right) : 0);
    parts.push(drawBox(left, h));
    if (right) { parts.push(drawBox(right, h)); parts.push(arrow(L + W, y + h / 2, R - 2, y + h / 2)); }
    centres.push({ y1: y, y2: y + h });
    const st = stageOf[i];
    const last = stageSpans[stageSpans.length - 1];
    if (last && last.stage === st) last.y2 = y + h; else stageSpans.push({ stage: st, y1: y, y2: y + h });
    y += h + 30;
  }
  for (let i = 0; i < centres.length - 1; i++) parts.push(arrow(L + W / 2, centres[i].y2, L + W / 2, centres[i + 1].y1 - 2));
  for (const s of stageSpans) {
    const cy = (s.y1 + s.y2) / 2;
    parts.push(`<rect x="20" y="${s.y1}" width="30" height="${s.y2 - s.y1}" fill="#dbe9f6" stroke="#333333" stroke-width="1"/><text x="35" y="${cy}" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" text-anchor="middle" transform="rotate(-90 35 ${cy})">${s.stage}</text>`);
  }
  const width = R + RW + 20, height = y;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">`
    + `<defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 z" fill="#333333"/></marker></defs>`
    + `<rect width="100%" height="100%" fill="#ffffff"/>`
    + `<text x="${L}" y="30" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="bold">Identification of studies via databases and registers</text>`
    + parts.join("") + "</svg>";
}

/** The search strategy as plain text for an appendix: one block per search, in the order they were run. */
export function searchStrategyText(searches: { source: string; searchedOn: string; query: string; filters: string; resultsCount: number | null; note: string }[]): string {
  return searches.map((s, i) => [
    `Search ${i + 1}: ${s.source}, searched on ${s.searchedOn}`,
    `Query: ${s.query}`,
    s.filters ? `Limits: ${s.filters}` : "",
    s.resultsCount != null ? `Records found: ${n(s.resultsCount)}` : "",
    s.note ? `Note: ${s.note}` : "",
  ].filter(Boolean).join("\n")).join("\n\n");
}

// PRISMA 2020 flow diagram for a new systematic review that searched databases and registers (Page et al., BMJ 2021;372:n71).
// Every number comes from the researcher's own records: the searches they logged, the screening decisions they made and the
// removals they entered. Where the numbers do not add up, the diagram says so instead of adjusting them.

export type TitleAbstract = "include" | "exclude" | "maybe";
export type FullText = "include" | "exclude" | "not_retrieved";
export type ScreeningRow = { referenceId: string; titleAbstract: TitleAbstract | null; fullText: FullText | null; reason: string };
export type SearchRow = { source: string; kind: "database" | "register" | "other"; recordsIdentified: number | null; resultsCount: number | null };
export type Removals = { duplicates: number; automation: number; other: number };

/** The second column of the diagram: records found by other methods (citation searching, websites, organisations). */
export type OtherMethods = {
  sources: { source: string; n: number }[];
  total: number;
  sought: number;
  notRetrieved: number;
  assessed: number;
  excludedWithReasons: { reason: string; n: number }[];
  included: number;
};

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
  /** Studies included: reports of the same study, linked on the Screening tab, count once. */
  included: number;
  /** Reports of included studies, from both columns. */
  reportsIncluded: number;
  /** Included reports from databases and registers (the first column's last count before the studies box). */
  includedFromDatabases: number;
  /** The second column, when any record in the review set was found by other methods. */
  other: OtherMethods | null;
  /** Things to sort out before the diagram is final. Empty when the diagram is consistent. */
  warnings: string[];
};

/** Records found by other methods, and reports linked to the study they belong to (report id to the study's main report). */
export type PrismaExtra = { otherIds?: ReadonlySet<string>; otherSetSize?: number; links?: Readonly<Record<string, string>> };

/** The reason shown for records found by other methods that were excluded on their title and abstract. */
export const OTHER_TA_REASON = "Not eligible on title or abstract";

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

/** The main report of a study: follows report links to the report that is not linked to another (at most 10 steps). */
export function mainReportOf(id: string, links: Readonly<Record<string, string>>): string {
  let cur = id;
  for (let i = 0; i < 10 && links[cur] && links[cur] !== id; i++) cur = links[cur];
  return cur;
}

const reasonList = (m: Map<string, number>) => [...m].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);

/**
 * Counts for the diagram. `setSize` is the number of records in the review set (the references being screened, from
 * reviewSetOf), so records not yet screened can be reported. Records in `extra.otherIds` were found by other methods and are
 * counted in the second column; `extra.links` ties extra reports to their study, so a study reported in several papers counts once.
 */
export function prismaCounts(searches: SearchRow[], screening: ScreeningRow[], removed: Removals, setSize: number, extra: PrismaExtra = {}): PrismaCounts {
  const otherIds = extra.otherIds ?? new Set<string>();
  const otherSetSize = extra.otherSetSize ?? 0;
  const links = extra.links ?? {};
  const databases = sumBy(searches.filter((s) => s.kind === "database"));
  const registers = sumBy(searches.filter((s) => s.kind === "register"));
  const otherSources = sumBy(searches.filter((s) => s.kind === "other"));
  const databasesTotal = databases.reduce((a, b) => a + b.n, 0);
  const registersTotal = registers.reduce((a, b) => a + b.n, 0);
  const otherTotal = otherSources.reduce((a, b) => a + b.n, 0);

  const mainRows = screening.filter((s) => !otherIds.has(s.referenceId));
  const otherRows = screening.filter((s) => otherIds.has(s.referenceId));
  const mainSize = setSize - otherSetSize;

  const ta = mainRows.filter((s) => s.titleAbstract);
  const screened = ta.filter((s) => s.titleAbstract !== "maybe").length;
  const maybe = ta.filter((s) => s.titleAbstract === "maybe").length;
  const excludedAtScreening = ta.filter((s) => s.titleAbstract === "exclude").length;
  const sought = ta.filter((s) => s.titleAbstract === "include");
  const notRetrieved = sought.filter((s) => s.fullText === "not_retrieved").length;
  const assessedRows = sought.filter((s) => s.fullText === "include" || s.fullText === "exclude");
  const reasons = new Map<string, number>();
  for (const s of assessedRows) if (s.fullText === "exclude") { const r = s.reason.trim() || "No reason given"; reasons.set(r, (reasons.get(r) ?? 0) + 1); }
  const includedFromDatabases = assessedRows.filter((s) => s.fullText === "include").length;

  const warnings: string[] = [];
  const unscreened = mainSize - ta.length;
  if (unscreened > 0) warnings.push(`${unscreened} record${unscreened === 1 ? " has" : "s have"} not been screened yet.`);
  if (maybe) warnings.push(`${maybe} record${maybe === 1 ? " is" : "s are"} marked Maybe. Decide include or exclude before reporting; they are not counted as screened.`);
  const pending = sought.filter((s) => !s.fullText).length;
  if (pending) warnings.push(`${pending} record${pending === 1 ? "" : "s"} included at title and abstract still need${pending === 1 ? "s" : ""} a full-text decision.`);
  const identified = databasesTotal + registersTotal;
  const afterRemoval = identified - removed.duplicates - removed.automation - removed.other;
  if (!searches.length) warnings.push("No searches are logged yet, so the identification numbers are empty.");
  else if (identified || mainSize) {
    if (afterRemoval !== screened + maybe + Math.max(0, unscreened)) {
      warnings.push(`Records identified (${identified.toLocaleString("en-GB")}) minus records removed before screening (${(identified - afterRemoval).toLocaleString("en-GB")}) is ${afterRemoval.toLocaleString("en-GB")}, but the review set holds ${mainSize.toLocaleString("en-GB")} records${otherSetSize ? " from databases and registers" : ""}. Check the records identified per search, the removals, or which references are in the review set.`);
    }
  }

  // Second column: records found by other methods go straight to retrieval in the PRISMA template; those excluded on their title
  // and abstract are counted among the reports excluded, with that as the reason.
  let other: OtherMethods | null = null;
  if (otherSetSize || otherRows.length || otherSources.length) {
    const decided = otherRows.filter((s) => s.titleAbstract === "include" || s.titleAbstract === "exclude");
    const oMaybe = otherRows.filter((s) => s.titleAbstract === "maybe").length;
    const oIn = decided.filter((s) => s.titleAbstract === "include");
    const oNotRetrieved = oIn.filter((s) => s.fullText === "not_retrieved").length;
    const oPending = oIn.filter((s) => !s.fullText).length;
    const oReasons = new Map<string, number>();
    const taOut = decided.filter((s) => s.titleAbstract === "exclude").length;
    if (taOut) oReasons.set(OTHER_TA_REASON, taOut);
    for (const s of oIn) if (s.fullText === "exclude") { const r = s.reason.trim() || "No reason given"; oReasons.set(r, (oReasons.get(r) ?? 0) + 1); }
    other = {
      sources: otherSources, total: otherTotal, sought: decided.length, notRetrieved: oNotRetrieved,
      assessed: decided.length - oNotRetrieved - oPending, excludedWithReasons: reasonList(oReasons),
      included: oIn.filter((s) => s.fullText === "include").length,
    };
    const oUnscreened = otherSetSize - otherRows.filter((s) => s.titleAbstract).length;
    if (oUnscreened > 0) warnings.push(`${oUnscreened} record${oUnscreened === 1 ? "" : "s"} found by other methods ${oUnscreened === 1 ? "has" : "have"} not been screened yet.`);
    if (oMaybe) warnings.push(`${oMaybe} record${oMaybe === 1 ? "" : "s"} found by other methods ${oMaybe === 1 ? "is" : "are"} marked Maybe.`);
    if (oPending) warnings.push(`${oPending} record${oPending === 1 ? "" : "s"} found by other methods still need${oPending === 1 ? "s" : ""} a full-text decision.`);
    if (otherSources.length && !otherSetSize) warnings.push("Searches are logged as \"Other source\", but no collection in the review is marked as found by other methods. Mark those collections under Records to screen, so the second column of the diagram counts them.");
    else if (otherSetSize && otherTotal !== otherSetSize) warnings.push(`Records found by other methods are logged as ${otherTotal.toLocaleString("en-GB")}, but the collections marked as found by other methods hold ${otherSetSize.toLocaleString("en-GB")}. Check the "Other source" searches or those collections.`);
  }

  // Studies, not papers: each included report counts towards the study it belongs to.
  const includedIds = [...mainRows, ...otherRows].filter((s) => s.titleAbstract === "include" && s.fullText === "include").map((s) => s.referenceId);
  const studies = new Set(includedIds.map((id) => mainReportOf(id, links)));

  return {
    databases, databasesTotal, registersTotal, otherSources, removed, screened, excludedAtScreening,
    soughtForRetrieval: sought.length, notRetrieved, assessed: assessedRows.length, excludedWithReasons: reasonList(reasons),
    included: studies.size, reportsIncluded: includedIds.length, includedFromDatabases, other, warnings,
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

const reasonLines = (list: { reason: string; n: number }[]) => ["Reports excluded:", ...(list.length ? list.map((r) => `${r.reason} (n = ${n(r.n)})`) : ["(n = 0)"])];

/**
 * The PRISMA 2020 flow diagram as a standalone SVG: databases and registers, and, when any record was found by other methods, the
 * second column for those (the template for new reviews that searched databases, registers and other sources).
 */
export function prismaSvg(c: PrismaCounts, title = "PRISMA 2020 flow diagram"): string {
  const L = 150, W = 300, GAP = 40, R = L + W + GAP, RW = 300;
  const O = R + RW + 70, OR = O + W + GAP;
  const o = c.other;
  const idLines = ["Records identified from:", `Databases (n = ${n(c.databasesTotal)})`, ...c.databases.map((d) => `  ${d.source} (n = ${n(d.n)})`), `Registers (n = ${n(c.registersTotal)})`];
  const includedLines = [`Studies included in review (n = ${n(c.included)})`, `Reports of included studies (n = ${n(c.reportsIncluded)})`];
  // Each row: [left box, its exclusion box, other-methods box, its exclusion box].
  const rows: [string[], string[] | null, string[] | null, string[] | null][] = [
    [idLines, ["Records removed before screening:", `Duplicate records removed (n = ${n(c.removed.duplicates)})`, `Records marked as ineligible by automation tools (n = ${n(c.removed.automation)})`, `Records removed for other reasons (n = ${n(c.removed.other)})`],
      o ? ["Records identified from:", ...(o.sources.length ? o.sources.map((x) => `${x.source} (n = ${n(x.n)})`) : ["(n = 0)"])] : null, null],
    [[`Records screened (n = ${n(c.screened)})`], [`Records excluded (n = ${n(c.excludedAtScreening)})`], null, null],
    [[`Reports sought for retrieval (n = ${n(c.soughtForRetrieval)})`], [`Reports not retrieved (n = ${n(c.notRetrieved)})`],
      o ? [`Reports sought for retrieval (n = ${n(o.sought)})`] : null, o ? [`Reports not retrieved (n = ${n(o.notRetrieved)})`] : null],
    [[`Reports assessed for eligibility (n = ${n(c.assessed)})`], reasonLines(c.excludedWithReasons),
      o ? [`Reports assessed for eligibility (n = ${n(o.assessed)})`] : null, o ? reasonLines(o.excludedWithReasons) : null],
    [includedLines, null, null, null],
  ];
  const stageOf = ["Identification", "Screening", "Screening", "Screening", "Included"];
  let y = 60;
  const parts: string[] = [];
  const spans: { y1: number; y2: number }[] = [];
  const stageSpans: { stage: string; y1: number; y2: number }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const [l, r, ol, or] = rows[i];
    const boxes = [[L, W, l], [R, RW, r], [O, W, ol], [OR, RW, or]] as const;
    const made = boxes.map(([x, w, lines]) => (lines ? { x, y, w, lines: lines.flatMap((t) => wrap(t, 44)) } as Box : null));
    const h = Math.max(...made.map((b) => (b ? boxHeight(b) : 0)));
    for (const b of made) if (b) parts.push(drawBox(b, h));
    if (made[1]) parts.push(arrow(L + W, y + h / 2, R - 2, y + h / 2));
    if (made[3]) parts.push(arrow(O + W, y + h / 2, OR - 2, y + h / 2));
    spans.push({ y1: y, y2: y + h });
    const st = stageOf[i];
    const last = stageSpans[stageSpans.length - 1];
    if (last && last.stage === st) last.y2 = y + h; else stageSpans.push({ stage: st, y1: y, y2: y + h });
    y += h + 30;
  }
  for (let i = 0; i < spans.length - 1; i++) parts.push(arrow(L + W / 2, spans[i].y2, L + W / 2, spans[i + 1].y1 - 2));
  if (o) {
    // Other methods: identification straight to retrieval, then eligibility, then into the included studies.
    parts.push(arrow(O + W / 2, spans[0].y2, O + W / 2, spans[2].y1 - 2));
    parts.push(arrow(O + W / 2, spans[2].y2, O + W / 2, spans[3].y1 - 2));
    const cy = (spans[4].y1 + spans[4].y2) / 2;
    parts.push(`<polyline points="${O + W / 2},${spans[3].y2} ${O + W / 2},${cy} ${L + W + 2},${cy}" fill="none" stroke="#333333" stroke-width="1.2" marker-end="url(#arrow)"/>`);
  }
  for (const s of stageSpans) {
    const cy = (s.y1 + s.y2) / 2;
    parts.push(`<rect x="20" y="${s.y1}" width="30" height="${s.y2 - s.y1}" fill="#dbe9f6" stroke="#333333" stroke-width="1"/><text x="35" y="${cy}" font-family="Arial, Helvetica, sans-serif" font-size="12" font-weight="bold" text-anchor="middle" transform="rotate(-90 35 ${cy})">${s.stage}</text>`);
  }
  const width = (o ? OR + RW : R + RW) + 20, height = y;
  const heading = (x: number, t: string) => `<text x="${x}" y="30" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="bold">${t}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">`
    + `<defs><marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto"><path d="M0,0 L10,4 L0,8 z" fill="#333333"/></marker></defs>`
    + `<rect width="100%" height="100%" fill="#ffffff"/>`
    + heading(L, "Identification of studies via databases and registers") + (o ? heading(O, "Identification of studies via other methods") : "")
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

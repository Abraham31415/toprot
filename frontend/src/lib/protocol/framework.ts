// The conceptual framework (reorganisation plan, PR 13): boxes for the study's variables in three labelled groups (independent
// variables, confounders and the dependent variable), joined by arrows. Drafted from the roles the variables already have, then
// arranged by the researcher. Stored in protocol_versions.conceptual_framework; drawn as SVG on screen and as an image in documents.

import type { VariableRole } from "./types";

export type FrameworkGroup = "independent" | "confounder" | "dependent";
/** One variable listed inside a grouped box. */
export type FrameworkItem = { variable?: string; label: string };
export type FrameworkBox = {
  id: string;
  /** The protocol variable this box stands for (its slug); a box without one is free text, such as a grouped factor. */
  variable?: string;
  /** The box's text, or for a grouped box its heading, such as "Sociodemographic factors". */
  label: string;
  /** A grouped box lists related variables under its heading, so one arrow stands for the whole group. */
  items?: FrameworkItem[];
  group: FrameworkGroup;
  x: number;
  y: number;
};
export type FrameworkArrow = { from: string; to: string };
export type Framework = { boxes: FrameworkBox[]; arrows: FrameworkArrow[]; titles: Record<FrameworkGroup, string> };

/** The canvas the positions are in, at its smallest. Boxes are BOX_W wide and positioned by their top-left corner. */
export const CANVAS = { width: 900, height: 560 } as const;
export const BOX_W = 200;
export const BOX_H = 52;
/** A grouped box: a heading row, then one row per variable. */
const HEAD_H = 34, ITEM_H = 18, PAD_B = 10;
const MAX_Y = 2400, MAX_ITEMS = 20;

export const isGrouped = (b: FrameworkBox) => !!b.items?.length;
export const boxHeight = (b: FrameworkBox) => (isGrouped(b) ? HEAD_H + b.items!.length * ITEM_H + PAD_B : BOX_H);

/** The canvas for this framework: the usual size, taller when grouped boxes reach further down. */
export function canvasSize(fw: Framework): { width: number; height: number } {
  const bottom = fw.boxes.reduce((m, b) => Math.max(m, b.y + boxHeight(b)), 0);
  return { width: CANVAS.width, height: Math.max(CANVAS.height, bottom + 20) };
}
export const GROUPS: FrameworkGroup[] = ["independent", "confounder", "dependent"];
export const DEFAULT_TITLES: Record<FrameworkGroup, string> = {
  independent: "Independent variables", confounder: "Confounding variables", dependent: "Dependent variable",
};
const ROLE_GROUP: Partial<Record<VariableRole, FrameworkGroup>> = { exposure: "independent", covariate: "confounder", outcome: "dependent" };
export const groupOfRole = (role: VariableRole): FrameworkGroup | null => ROLE_GROUP[role] ?? null;

const MAX_BOXES = 40, MAX_ARROWS = 120, MAX_LABEL = 80;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d);

export const emptyFramework = (): Framework => ({ boxes: [], arrows: [], titles: { ...DEFAULT_TITLES } });

/** Stored value as clean data: known groups, positions inside the canvas, arrows only between boxes that exist, no repeats. */
export function cleanFramework(raw: unknown): Framework {
  const out = emptyFramework();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  for (const b of Array.isArray(r.boxes) ? r.boxes.slice(0, MAX_BOXES) : []) {
    if (!b || typeof b !== "object") continue;
    const x = b as Record<string, unknown>;
    const id = typeof x.id === "string" && ID.test(x.id) ? x.id : null;
    const label = typeof x.label === "string" ? x.label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) : "";
    if (!id || !label || seen.has(id) || !GROUPS.includes(x.group as FrameworkGroup)) continue;
    seen.add(id);
    const items = (Array.isArray(x.items) ? x.items : []).slice(0, MAX_ITEMS).flatMap((it): FrameworkItem[] => {
      if (!it || typeof it !== "object") return [];
      const i = it as Record<string, unknown>;
      const l = typeof i.label === "string" ? i.label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) : "";
      if (!l) return [];
      return [{ label: l, ...(typeof i.variable === "string" && i.variable.trim() ? { variable: i.variable.trim().slice(0, 100) } : {}) }];
    });
    const box: FrameworkBox = {
      id, label, group: x.group as FrameworkGroup,
      ...(items.length ? { items } : typeof x.variable === "string" && x.variable.trim() ? { variable: x.variable.trim().slice(0, 100) } : {}),
      x: 0, y: 0,
    };
    box.x = num(x.x, 0, CANVAS.width - BOX_W, 0);
    box.y = num(x.y, 0, MAX_Y - boxHeight(box), 0);
    out.boxes.push(box);
  }
  const pairs = new Set<string>();
  for (const a of Array.isArray(r.arrows) ? r.arrows.slice(0, MAX_ARROWS) : []) {
    if (!a || typeof a !== "object") continue;
    const { from, to } = a as Record<string, unknown>;
    if (typeof from !== "string" || typeof to !== "string" || from === to || !seen.has(from) || !seen.has(to) || pairs.has(`${from}>${to}`)) continue;
    pairs.add(`${from}>${to}`);
    out.arrows.push({ from, to });
  }
  const t = r.titles && typeof r.titles === "object" ? (r.titles as Record<string, unknown>) : {};
  for (const g of GROUPS) if (typeof t[g] === "string" && (t[g] as string).trim()) out.titles[g] = (t[g] as string).replace(/\s+/g, " ").trim().slice(0, MAX_LABEL);
  return out;
}

export type FrameworkVariable = { variable_slug: string; variable_name: string; role: VariableRole };

const COLUMN_X: Record<FrameworkGroup, number> = { independent: 20, confounder: 350, dependent: 680 };
const TOP = 56, GAP = 14;

/** A free spot for a new box in its group's column: below the lowest box there, or at the top. */
export function nextSpot(fw: Framework, group: FrameworkGroup): { x: number; y: number } {
  const inCol = fw.boxes.filter((b) => b.group === group);
  const y = inCol.length ? Math.max(...inCol.map((b) => b.y + boxHeight(b))) + GAP : TOP;
  return { x: COLUMN_X[group], y: Math.min(y, MAX_Y - BOX_H) };
}

/** Themes for grouping related variables in the first draft, tried in this order. Anything else stays in a box of its own. */
const THEMES: { id: string; label: string; re: RegExp }[] = [
  { id: "clinical", label: "Clinical characteristics", re: /sever|stage|\bgold\b|duration|grade|onset|exacerbat|control|score|steroid|medic|drug|treat|therap|inhal|insulin|dose|\bbmi\b|body mass|blood pressure|hba1c|glucose|fev|spirom|oxygen|admission|hospitali/ },
  { id: "comorbid", label: "Comorbidities", re: /hypertens|diabet|\bhiv\b|tubercul|\btb\b|asthma|cardiac|heart|renal|kidney|stroke|comorbid|cancer|anaemi|anemi|obes|dyslipid|sickle/ },
  { id: "lifestyle", label: "Lifestyle and environment", re: /smok|tobacco|cigar|alcohol|biomass|fuel|cooking|diet|exercise|physical activ|sleep|pollut|dust/ },
  { id: "socio", label: "Sociodemographic factors", re: /\bage\b|\bsex\b|gender|educat|occupat|income|resid|marital|religi|ethnic|tribe|employ|district|rural|urban|household|wealth|insurance/ },
];
export const themeOf = (name: string) => THEMES.find((t) => t.re.test(name.toLowerCase())) ?? null;
const OUTCOMES_HEADING = "Outcomes";

/** Stacks the boxes of each column from the top, in their current order, so none overlap. */
export function tidyLayout(fw: Framework): Framework {
  const boxes: FrameworkBox[] = [];
  for (const g of GROUPS) {
    let y = TOP;
    for (const b of fw.boxes.filter((x) => x.group === g).sort((a, c) => a.y - c.y)) {
      boxes.push({ ...b, x: COLUMN_X[g], y: Math.min(y, MAX_Y - boxHeight(b)) });
      y += boxHeight(b) + GAP;
    }
  }
  return { ...fw, boxes: fw.boxes.map((b) => boxes.find((x) => x.id === b.id)!) };
}

const overlap = (a: FrameworkBox, b: FrameworkBox) =>
  a.x < b.x + BOX_W && b.x < a.x + BOX_W && a.y < b.y + boxHeight(b) + 4 && b.y < a.y + boxHeight(a) + 4;

/** Moves boxes down just enough that no two overlap, keeping everyone's place otherwise. `keep` stays where it is. */
export function resolveOverlaps(fw: Framework, keep?: string): Framework {
  const order = [...fw.boxes].sort((a, b) => (a.id === keep ? -1 : b.id === keep ? 1 : a.y - b.y || a.x - b.x));
  const placed: FrameworkBox[] = [];
  for (const b of order) {
    const box = { ...b };
    for (let guard = 0; guard < 60; guard++) {
      const hit = placed.find((p) => overlap(p, box));
      if (!hit) break;
      box.y = hit.y + boxHeight(hit) + GAP;
    }
    box.y = Math.min(box.y, MAX_Y - boxHeight(box));
    placed.push(box);
  }
  if (placed.every((p) => { const o = fw.boxes.find((b) => b.id === p.id)!; return o.y === p.y; })) return fw;
  return { ...fw, boxes: fw.boxes.map((b) => placed.find((p) => p.id === b.id)!) };
}

const boxId = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);

/**
 * The first draft from the variables' roles: exposures on the left, confounders in the middle, outcomes on the right. Related
 * variables share one box (sociodemographic factors, clinical characteristics, comorbidities, lifestyle), and all outcomes share
 * one box, so a few arrows from each box to the outcomes replace a tangle of one arrow per variable. Identifiers and other
 * variables are left out.
 */
export function draftFromVariables(variables: FrameworkVariable[], titles: Record<FrameworkGroup, string> = DEFAULT_TITLES): Framework {
  const fw: Framework = { boxes: [], arrows: [], titles: { ...titles } };
  const seen = new Set<string>();
  const byGroup = new Map<FrameworkGroup, FrameworkVariable[]>();
  for (const v of variables) {
    const group = groupOfRole(v.role);
    if (!group || !v.variable_name.trim() || seen.has(v.variable_slug)) continue;
    seen.add(v.variable_slug);
    byGroup.set(group, [...(byGroup.get(group) ?? []), v]);
  }
  const single = (v: FrameworkVariable, group: FrameworkGroup): FrameworkBox =>
    ({ id: boxId(`v_${v.variable_slug}`), variable: v.variable_slug, label: v.variable_name.trim().slice(0, MAX_LABEL), group, x: 0, y: 0 });
  const grouped = (id: string, label: string, vs: FrameworkVariable[], group: FrameworkGroup): FrameworkBox =>
    ({ id: boxId(id), label, group, items: vs.slice(0, MAX_ITEMS).map((v) => ({ variable: v.variable_slug, label: v.variable_name.trim().slice(0, MAX_LABEL) })), x: 0, y: 0 });
  const order = new Map(variables.map((v, i) => [v.variable_slug, i]));
  const firstIndex = (b: FrameworkBox) => Math.min(...boxVariables(b).map((v) => order.get(v) ?? 0));
  for (const group of GROUPS) {
    const vs = byGroup.get(group) ?? [];
    if (!vs.length) continue;
    if (group === "dependent") {
      fw.boxes.push(vs.length > 1 ? grouped("g_outcomes", OUTCOMES_HEADING, vs, group) : single(vs[0], group));
      continue;
    }
    for (const t of THEMES) {
      const inTheme = vs.filter((v) => themeOf(v.variable_name) === t);
      if (inTheme.length > 1) fw.boxes.push(grouped(`g_${group}_${t.id}`, t.label, inTheme, group));
      else if (inTheme.length === 1) fw.boxes.push(single(inTheme[0], group));
    }
    for (const v of vs.filter((x) => !themeOf(x.variable_name))) fw.boxes.push(single(v, group));
  }
  // Boxes keep the order of the Variables list: each box sits where its first variable is.
  fw.boxes.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || firstIndex(a) - firstIndex(b));
  fw.boxes = fw.boxes.slice(0, MAX_BOXES);
  const laid = tidyLayout(fw);
  const outcomes = laid.boxes.filter((b) => b.group === "dependent");
  for (const b of laid.boxes.filter((x) => x.group !== "dependent")) for (const o of outcomes) laid.arrows.push({ from: b.id, to: o.id });
  return laid;
}

/** The variables a box stands for. */
export const boxVariables = (b: FrameworkBox): string[] => (b.items ? b.items.flatMap((i) => (i.variable ? [i.variable] : [])) : b.variable ? [b.variable] : []);

/**
 * Moves one variable (a box of its own, or one row of a grouped box) into another box, or out into a box of its own (`to` null).
 * A grouped box left with one row becomes a plain box again; a box left empty goes, with its arrows.
 */
export function moveItem(fw: Framework, fromBox: string, index: number | null, to: string | null): Framework {
  const src = fw.boxes.find((b) => b.id === fromBox);
  if (!src || src.id === to) return fw;
  const item: FrameworkItem | undefined = index === null ? (isGrouped(src) ? undefined : { label: src.label, ...(src.variable ? { variable: src.variable } : {}) }) : src.items?.[index];
  if (!item) return fw;
  const target = to ? fw.boxes.find((b) => b.id === to) : null;
  if (to && !target) return fw;
  if (target && isGrouped(target) && target.items!.length >= MAX_ITEMS) return fw;
  let boxes = fw.boxes.map((b) => ({ ...b, ...(b.items ? { items: [...b.items] } : {}) }));
  let arrows = fw.arrows;
  // Take it out of its box.
  const s = boxes.find((b) => b.id === fromBox)!;
  if (index === null || s.items!.length <= 1) {
    if (index === null && !target) return fw; // already a box of its own
    boxes = boxes.filter((b) => b.id !== fromBox);
    arrows = arrows.filter((a) => a.from !== fromBox && a.to !== fromBox);
  } else {
    s.items!.splice(index, 1);
    if (s.items!.length === 1) {
      const [only] = s.items!;
      delete s.items;
      s.label = only.label;
      if (only.variable) s.variable = only.variable;
    }
  }
  if (target) {
    const t = boxes.find((b) => b.id === target.id)!;
    if (!t.items) {
      const first: FrameworkItem = { label: t.label, ...(t.variable ? { variable: t.variable } : {}) };
      const theme = themeOf(first.label);
      t.items = [first];
      t.label = t.group === "dependent" ? OUTCOMES_HEADING : theme && theme === themeOf(item.label) ? theme.label : "Related factors";
      delete t.variable;
    }
    t.items!.push(item);
  } else {
    boxes.push({ id: boxId(`b_${Math.random().toString(36).slice(2, 10)}`), label: item.label, ...(item.variable ? { variable: item.variable } : {}), group: src.group, ...nextSpot({ ...fw, boxes }, src.group) });
  }
  return resolveOverlaps({ ...fw, boxes, arrows }, to ?? undefined);
}

/** Variables with a role that belongs in the framework but no box yet, to offer for adding. */
export const variablesNotPlaced = (fw: Framework, variables: FrameworkVariable[]) =>
  variables.filter((v) => groupOfRole(v.role) && !fw.boxes.some((b) => boxVariables(b).includes(v.variable_slug)));

/** Adds an arrow, or removes it when it is already there (tapping two boxes again undoes the link). */
export function toggleArrow(fw: Framework, from: string, to: string): Framework {
  if (from === to) return fw;
  const has = fw.arrows.some((a) => a.from === from && a.to === to);
  return { ...fw, arrows: has ? fw.arrows.filter((a) => !(a.from === from && a.to === to)) : [...fw.arrows, { from, to }] };
}

export const removeBox = (fw: Framework, id: string): Framework =>
  ({ ...fw, boxes: fw.boxes.filter((b) => b.id !== id), arrows: fw.arrows.filter((a) => a.from !== id && a.to !== id) });

/** The point where the line from a box's centre towards (tx, ty) leaves the box, so arrowheads sit on the edge. */
function edgePoint(b: FrameworkBox, tx: number, ty: number): { x: number; y: number } {
  const h = boxHeight(b);
  const cx = b.x + BOX_W / 2, cy = b.y + h / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = Math.min(Math.abs((BOX_W / 2) / (dx || 1e-9)), Math.abs((h / 2) / (dy || 1e-9)));
  return { x: cx + dx * s, y: cy + dy * s };
}

export function arrowLine(fw: Framework, a: FrameworkArrow): { x1: number; y1: number; x2: number; y2: number } | null {
  const f = fw.boxes.find((b) => b.id === a.from), t = fw.boxes.find((b) => b.id === a.to);
  if (!f || !t) return null;
  const p = edgePoint(f, t.x + BOX_W / 2, t.y + boxHeight(t) / 2), q = edgePoint(t, f.x + BOX_W / 2, f.y + boxHeight(f) / 2);
  return { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
}

/** A label split into at most two lines that fit a box. */
export function labelLines(label: string, max = 26): string[] {
  const words = label.split(" ");
  const lines: string[] = [""];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if (!cur) lines[lines.length - 1] = w;
    else if (`${cur} ${w}`.length <= max) lines[lines.length - 1] = `${cur} ${w}`;
    else if (lines.length < 2) lines.push(w);
    else { lines[1] = `${lines[1]} ${w}`; }
  }
  return lines.map((l) => (l.length > max ? `${l.slice(0, max - 1)}…` : l));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const cut = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

/** Where a grouped box's heading, rule and rows go: shared by the screen and the exported image. */
export function groupedLayout(b: FrameworkBox) {
  return {
    height: boxHeight(b),
    head: { x: b.x + BOX_W / 2, y: b.y + HEAD_H / 2 + 1, text: cut(b.label, 28) },
    rule: b.y + HEAD_H - 4,
    rows: (b.items ?? []).map((it, i) => ({ x: b.x + 12, y: b.y + HEAD_H + 6 + i * ITEM_H, text: `• ${cut(it.label, 29)}` })),
  };
}

/** The framework as a standalone SVG, black on white, for documents and downloads. */
export function frameworkSvg(fw: Framework): string {
  const used = GROUPS.filter((g) => fw.boxes.some((b) => b.group === g));
  const titles = used.map((g) => {
    const xs = fw.boxes.filter((b) => b.group === g).map((b) => b.x);
    const x = Math.min(...xs) + BOX_W / 2;
    return `<text x="${x}" y="30" text-anchor="middle" font-size="15" font-weight="bold">${esc(fw.titles[g])}</text>`;
  });
  const arrows = fw.arrows.map((a) => arrowLine(fw, a)).filter(Boolean).map((l) =>
    `<line x1="${l!.x1.toFixed(1)}" y1="${l!.y1.toFixed(1)}" x2="${l!.x2.toFixed(1)}" y2="${l!.y2.toFixed(1)}" stroke="#000" stroke-width="1.6" marker-end="url(#arrow)"/>`);
  const boxes = fw.boxes.map((b) => {
    if (isGrouped(b)) {
      const l = groupedLayout(b);
      return `<rect x="${b.x}" y="${b.y}" width="${BOX_W}" height="${l.height}" rx="6" fill="#fff" stroke="#000" stroke-width="1.4"/>`
        + `<text x="${l.head.x}" y="${l.head.y}" text-anchor="middle" dominant-baseline="middle" font-size="13" font-weight="bold">${esc(l.head.text)}</text>`
        + `<line x1="${b.x + 8}" y1="${l.rule}" x2="${b.x + BOX_W - 8}" y2="${l.rule}" stroke="#000" stroke-width="0.6"/>`
        + l.rows.map((r) => `<text x="${r.x}" y="${r.y}" dominant-baseline="middle" font-size="12">${esc(r.text)}</text>`).join("");
    }
    const lines = labelLines(b.label);
    const y0 = b.y + BOX_H / 2 - (lines.length - 1) * 8;
    return `<rect x="${b.x}" y="${b.y}" width="${BOX_W}" height="${BOX_H}" rx="6" fill="#fff" stroke="#000" stroke-width="1.4"/>`
      + lines.map((t, i) => `<text x="${b.x + BOX_W / 2}" y="${y0 + i * 16}" text-anchor="middle" dominant-baseline="middle" font-size="13">${esc(t)}</text>`).join("");
  });
  const size = canvasSize(fw);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size.width} ${size.height}" width="${size.width}" height="${size.height}" font-family="Arial, Helvetica, sans-serif">`
    + `<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>`
    + `<rect width="100%" height="100%" fill="#fff"/>${titles.join("")}${arrows.join("")}${boxes.join("")}</svg>`;
}

/** The framework in words, for text documents: each group with its variables, then each arrow. Empty when there are no boxes. */
export function frameworkText(fw: Framework): string[] {
  if (!fw.boxes.length) return [];
  const describe = (b: FrameworkBox) => (isGrouped(b) ? `${b.label} (${b.items!.map((i) => i.label).join(", ")})` : b.label);
  const lines = GROUPS.filter((g) => fw.boxes.some((b) => b.group === g))
    .map((g) => `${fw.titles[g]}: ${fw.boxes.filter((b) => b.group === g).map(describe).join("; ")}.`);
  const name = (id: string) => fw.boxes.find((b) => b.id === id)?.label ?? "";
  if (fw.arrows.length) lines.push(`Expected relationships: ${fw.arrows.map((a) => `${name(a.from)} → ${name(a.to)}`).join("; ")}.`);
  return lines;
}

/** Boxes that stand for a variable take its current name; a box whose variable was deleted keeps its last name. */
export function withVariableNames(fw: Framework, variables: FrameworkVariable[]): Framework {
  const names = new Map(variables.map((v) => [v.variable_slug, v.variable_name.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL)]));
  const stale = (variable: string | undefined, label: string) => !!variable && !!names.get(variable) && names.get(variable) !== label;
  if (!fw.boxes.some((b) => stale(b.variable, b.label) || b.items?.some((i) => stale(i.variable, i.label)))) return fw;
  return {
    ...fw,
    boxes: fw.boxes.map((b) => {
      if (b.items) return { ...b, items: b.items.map((i) => (i.variable && names.get(i.variable) ? { ...i, label: names.get(i.variable)! } : i)) };
      return b.variable && names.get(b.variable) ? { ...b, label: names.get(b.variable)! } : b;
    }),
  };
}

/** An AI-drafted framework, before it is checked: boxes name variables by slug, arrows join boxes by their index. */
export type AiFrameworkDraft = {
  boxes: { heading: string; group: string; variables: string[] }[];
  arrows: { from: number; to: number }[];
};

/**
 * Turns an AI draft into a framework, keeping only what is valid: known variables (each used once), known columns, arrows between
 * boxes that exist. One variable makes a plain box, two or more a grouped box under the AI's heading. Laid out without overlaps.
 */
export function frameworkFromAi(draft: AiFrameworkDraft, variables: FrameworkVariable[], titles: Record<FrameworkGroup, string> = DEFAULT_TITLES): Framework {
  const known = new Map(variables.map((v) => [v.variable_slug, v]));
  const used = new Set<string>();
  const fw: Framework = { boxes: [], arrows: [], titles: { ...titles } };
  const idOf = new Map<number, string>();
  draft.boxes.slice(0, MAX_BOXES).forEach((b, i) => {
    if (!GROUPS.includes(b.group as FrameworkGroup)) return;
    const vs = b.variables.filter((s) => known.has(s) && !used.has(s)).slice(0, MAX_ITEMS).map((s) => known.get(s)!);
    if (!vs.length) return;
    vs.forEach((v) => used.add(v.variable_slug));
    const id = boxId(`ai_${i}`);
    idOf.set(i, id);
    const group = b.group as FrameworkGroup;
    const heading = b.heading.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL);
    fw.boxes.push(vs.length === 1 || !heading
      ? { id, variable: vs[0].variable_slug, label: vs[0].variable_name.trim().slice(0, MAX_LABEL), group, x: 0, y: 0 }
      : { id, label: heading, group, items: vs.map((v) => ({ variable: v.variable_slug, label: v.variable_name.trim().slice(0, MAX_LABEL) })), x: 0, y: 0 });
    // A box the AI gave several variables but no heading keeps only its first variable; the rest stay unplaced to add by hand.
    if (vs.length > 1 && !heading) vs.slice(1).forEach((v) => used.delete(v.variable_slug));
  });
  const pairs = new Set<string>();
  for (const a of draft.arrows.slice(0, MAX_ARROWS)) {
    const from = idOf.get(a.from), to = idOf.get(a.to);
    if (!from || !to || from === to || pairs.has(`${from}>${to}`)) continue;
    pairs.add(`${from}>${to}`);
    fw.arrows.push({ from, to });
  }
  return tidyLayout(fw);
}

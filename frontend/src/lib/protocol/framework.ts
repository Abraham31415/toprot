// The conceptual framework (reorganisation plan, PR 13): the study's variables in a few labelled boxes, joined by arrows. Drawn the
// usual way for a health research protocol: the factors studied on the left, each group of related variables in one box (confounders
// stay in their group and are marked), one box for the outcome on the right, one arrow from each group to the outcome. Confounder boxes
// drawn on their own sit below the main arrows, so they never hide them, and consequences that are not measured sit in a dashed box
// under the outcome. Drafted from the variables' groups, roles and objectives, then arranged by the researcher. Stored in
// protocol_versions.conceptual_framework; drawn as SVG on screen and as an image in documents.

import type { VariableRole } from "./types";

export type FrameworkGroup = "independent" | "confounder" | "dependent" | "consequence";
/** One variable (or, in a box of free text, one line) listed inside a grouped box. */
export type FrameworkItem = { variable?: string; label: string; confounder?: boolean };
export type FrameworkBox = {
  id: string;
  /** The protocol variable this box stands for (its slug); a box without one is free text, such as a grouped factor. */
  variable?: string;
  /** The box's text, or for a grouped box its heading, such as "Sociodemographic factors". */
  label: string;
  /** A grouped box lists related variables under its heading, so one arrow stands for the whole group. */
  items?: FrameworkItem[];
  /** A box of one variable that is a confounder (its role is covariate), marked so when it sits outside the confounder boxes. */
  confounder?: boolean;
  group: FrameworkGroup;
  x: number;
  y: number;
};
/** An arrow; `note` is a short label on it, such as an effect modifier ("modified by age"), and `dashed` draws it dashed. */
export type FrameworkArrow = { from: string; to: string; note?: string; dashed?: boolean };
export type Framework = { boxes: FrameworkBox[]; arrows: FrameworkArrow[]; titles: Record<FrameworkGroup, string> };

/** The canvas the positions are in, at its smallest. Boxes are BOX_W wide and positioned by their top-left corner. */
export const CANVAS = { width: 900, height: 360 } as const;
export const BOX_W = 220;
/** A plain box's height for one or two lines of text. */
export const BOX_H = 52;
/** Wrapping: characters per line in a plain box, a heading and a row of a grouped box. */
const PLAIN_CHARS = 28, HEAD_CHARS = 28, ROW_CHARS = 31;
const LINE_H = 16, ROW_H = 17, PAD_B = 10;
const MAX_Y = 2400, MAX_ITEMS = 20;
export const MAX_NOTE = 60;

export const isGrouped = (b: FrameworkBox) => !!b.items?.length;

/** Text split into lines of at most `max` characters, at most `most` lines; the last line ends in … when text is left over. */
export function wrapText(text: string, max: number, most: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of text.split(" ").filter(Boolean)) {
    const word = w.length > max ? `${w.slice(0, max - 1)}…` : w;
    if (!cur) cur = word;
    else if (`${cur} ${word}`.length <= max) cur = `${cur} ${word}`;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  if (lines.length <= most) return lines.length ? lines : [""];
  const kept = lines.slice(0, most);
  const last = kept[most - 1];
  kept[most - 1] = last.length >= max ? `${last.slice(0, max - 1)}…` : `${last}…`;
  return kept;
}

/** The words a box or row shows: a confounder outside the confounder boxes is marked as one. */
const shown = (label: string, confounder: boolean | undefined, group: FrameworkGroup) => (confounder && group !== "confounder" ? `${label} (confounder)` : label);

/** A label split into at most three lines that fit a plain box. */
export const labelLines = (label: string, max = PLAIN_CHARS) => wrapText(label, max, 3);

const plainLines = (b: FrameworkBox) => labelLines(shown(b.label, b.confounder, b.group));
const headLines = (b: FrameworkBox) => wrapText(b.label, HEAD_CHARS, 2);
const rowLines = (b: FrameworkBox, it: FrameworkItem) => wrapText(`• ${shown(it.label, it.confounder, b.group)}`, ROW_CHARS, 3);
const headHeight = (b: FrameworkBox) => 14 + headLines(b).length * LINE_H + 4;

export function boxHeight(b: FrameworkBox): number {
  if (!isGrouped(b)) return Math.max(BOX_H, plainLines(b).length * LINE_H + 22);
  return headHeight(b) + b.items!.reduce((n, it) => n + rowLines(b, it).length * ROW_H, 0) + PAD_B;
}

/** The canvas for this framework: the usual size, taller when boxes reach further down (and for the confounders' title under them). */
export function canvasSize(fw: Framework): { width: number; height: number } {
  const bottom = fw.boxes.reduce((m, b) => Math.max(m, b.y + boxHeight(b)), 0);
  const conf = fw.boxes.filter((b) => b.group === "confounder").reduce((m, b) => Math.max(m, b.y + boxHeight(b) + 34), 0);
  return { width: CANVAS.width, height: Math.max(CANVAS.height, bottom + 20, conf) };
}
export const GROUPS: FrameworkGroup[] = ["independent", "confounder", "dependent", "consequence"];
export const DEFAULT_TITLES: Record<FrameworkGroup, string> = {
  independent: "Independent variables", confounder: "Confounding variables", dependent: "Dependent variable", consequence: "Consequences (not measured)",
};
const ROLE_GROUP: Partial<Record<VariableRole, FrameworkGroup>> = { exposure: "independent", covariate: "confounder", outcome: "dependent" };
export const groupOfRole = (role: VariableRole): FrameworkGroup | null => ROLE_GROUP[role] ?? null;

const MAX_BOXES = 40, MAX_ARROWS = 120, MAX_LABEL = 80;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d);
const oneLine = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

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
    const label = typeof x.label === "string" ? oneLine(x.label, MAX_LABEL) : "";
    if (!id || !label || seen.has(id) || !GROUPS.includes(x.group as FrameworkGroup)) continue;
    seen.add(id);
    const items = (Array.isArray(x.items) ? x.items : []).slice(0, MAX_ITEMS).flatMap((it): FrameworkItem[] => {
      if (!it || typeof it !== "object") return [];
      const i = it as Record<string, unknown>;
      const l = typeof i.label === "string" ? oneLine(i.label, MAX_LABEL) : "";
      if (!l) return [];
      return [{
        label: l,
        ...(typeof i.variable === "string" && i.variable.trim() ? { variable: i.variable.trim().slice(0, 100) } : {}),
        ...(i.confounder === true ? { confounder: true } : {}),
      }];
    });
    const box: FrameworkBox = {
      id, label, group: x.group as FrameworkGroup,
      ...(items.length ? { items } : {
        ...(typeof x.variable === "string" && x.variable.trim() ? { variable: x.variable.trim().slice(0, 100) } : {}),
        ...(x.confounder === true ? { confounder: true } : {}),
      }),
      x: 0, y: 0,
    };
    box.x = num(x.x, 0, CANVAS.width - BOX_W, 0);
    box.y = num(x.y, 0, MAX_Y - boxHeight(box), 0);
    out.boxes.push(box);
  }
  const pairs = new Set<string>();
  for (const a of Array.isArray(r.arrows) ? r.arrows.slice(0, MAX_ARROWS) : []) {
    if (!a || typeof a !== "object") continue;
    const { from, to, note, dashed } = a as Record<string, unknown>;
    if (typeof from !== "string" || typeof to !== "string" || from === to || !seen.has(from) || !seen.has(to) || pairs.has(`${from}>${to}`)) continue;
    pairs.add(`${from}>${to}`);
    const n = typeof note === "string" ? oneLine(note, MAX_NOTE) : "";
    out.arrows.push({ from, to, ...(n ? { note: n } : {}), ...(dashed === true ? { dashed: true } : {}) });
  }
  const t = r.titles && typeof r.titles === "object" ? (r.titles as Record<string, unknown>) : {};
  for (const g of GROUPS) if (typeof t[g] === "string" && (t[g] as string).trim()) out.titles[g] = oneLine(t[g] as string, MAX_LABEL);
  return out;
}

export type FrameworkVariable = {
  variable_slug: string; variable_name: string; role: VariableRole;
  /** The group the researcher gave it in the Variables list, such as "Host factors": variables of one group share a box. */
  variable_group?: string | null;
  /** The objectives it serves: the draft joins a group to the outcome only where they share an objective. */
  objective_refs?: string[] | null;
};

const COLUMN_X: Record<FrameworkGroup, number> = { independent: 20, confounder: 340, dependent: 660, consequence: 660 };
const TOP = 56, GAP = 14, ROW_GAP = 44;

/** A free spot for a new box in its group's column: below the lowest box there, or where the column starts. */
export function nextSpot(fw: Framework, group: FrameworkGroup): { x: number; y: number } {
  const inCol = fw.boxes.filter((b) => b.group === group);
  if (inCol.length) return { x: COLUMN_X[group], y: Math.min(Math.max(...inCol.map((b) => b.y + boxHeight(b))) + GAP, MAX_Y - BOX_H) };
  const below = (gs: FrameworkGroup[]) => fw.boxes.filter((b) => gs.includes(b.group)).reduce((m, b) => Math.max(m, b.y + boxHeight(b)), 0);
  const main = fw.boxes.some((b) => b.group === "independent" || b.group === "dependent");
  if (group === "confounder") return { x: COLUMN_X.confounder, y: Math.min(main ? below(["independent", "dependent", "consequence"]) + ROW_GAP : TOP, MAX_Y - BOX_H) };
  if (group === "consequence") return { x: COLUMN_X.consequence, y: Math.min(fw.boxes.some((b) => b.group === "dependent") ? below(["dependent"]) + ROW_GAP : TOP, MAX_Y - BOX_H) };
  return { x: COLUMN_X[group], y: TOP };
}

/** Themes for grouping related variables that have no group of their own, tried in this order. Anything else goes in "Other factors". */
const THEMES: { id: string; label: string; re: RegExp }[] = [
  { id: "treatment", label: "Treatment", re: /medic|drug|steroid|inhal|insulin|\bdose|therap|treat|adheren|bronchodil|\bsaba\b|\blaba\b|\blama\b|\bics\b/ },
  { id: "clinical", label: "Clinical characteristics", re: /sever|stage|\bgold\b|duration|grade|onset|exacerbat|control|score|\bbmi\b|body mass|blood pressure|hba1c|glucose|fev|spirom|oxygen|spo2|admission|hospitali|dyspn|mmrc/ },
  { id: "comorbid", label: "Comorbidities", re: /hypertens|diabet|\bhiv\b|tubercul|\btb\b|asthma|cardiac|heart|renal|kidney|stroke|comorbid|cancer|anaemi|anemi|obes|dyslipid|sickle/ },
  { id: "lifestyle", label: "Lifestyle and environment", re: /smok|tobacco|cigar|pack.?year|alcohol|biomass|fuel|cooking|diet|exercise|physical activ|sleep|pollut|dust|fume/ },
  { id: "socio", label: "Sociodemographic factors", re: /\bage\b|\bsex\b|gender|educat|occupat|income|resid|marital|religi|ethnic|tribe|employ|district|rural|urban|household|wealth|insurance/ },
];
export const themeOf = (name: string) => THEMES.find((t) => t.re.test(name.toLowerCase())) ?? null;
/** Theme headings, offered as groups in the Variables list. */
export const THEME_LABELS = THEMES.map((t) => t.label);
const OUTCOMES_HEADING = "Outcomes";
const OTHER_HEADING = "Other factors";

/** The box a variable belongs in: its own group, else the theme its name suggests, else "Other factors". */
export const groupNameOf = (v: Pick<FrameworkVariable, "variable_name" | "variable_group">) =>
  oneLine(v.variable_group ?? "", MAX_LABEL) || themeOf(v.variable_name)?.label || OTHER_HEADING;

/** With consequences, the outcome moves to the middle and the consequences take the right-hand column, level with it. */
const WITH_CONSEQUENCES: Record<FrameworkGroup, number> = { independent: 20, confounder: 200, dependent: 380, consequence: 660 };

/**
 * Lays the boxes out the usual way: the factors stacked on the left, the outcome to their right, level with their middle, any
 * consequences to the right of the outcome, and confounder boxes below everything, so no box sits on an arrow between the others.
 */
export function tidyLayout(fw: Framework): Framework {
  const cols = fw.boxes.some((b) => b.group === "consequence") ? WITH_CONSEQUENCES : COLUMN_X;
  const pos = new Map<string, { x: number; y: number }>();
  const heightOf = (group: FrameworkGroup) => fw.boxes.filter((b) => b.group === group).reduce((n, b, i) => n + (i ? GAP : 0) + boxHeight(b), 0);
  const tallest = Math.max(heightOf("independent"), heightOf("dependent"), heightOf("consequence"));
  // Each main column is centred on the tallest one.
  const stack = (group: FrameworkGroup, top: number) => {
    let y = top;
    for (const b of fw.boxes.filter((x) => x.group === group).sort((a, c) => a.y - c.y)) {
      pos.set(b.id, { x: cols[group], y: Math.min(Math.round(y), MAX_Y - boxHeight(b)) });
      y += boxHeight(b) + GAP;
    }
    return y - GAP;
  };
  const bottoms = (["independent", "dependent", "consequence"] as const).map((g) => stack(g, TOP + (tallest - heightOf(g)) / 2));
  // Confounder boxes: one above the other, below the main row, so the main arrows pass above them.
  stack("confounder", Math.max(...bottoms) + ROW_GAP + 10);
  return { ...fw, boxes: fw.boxes.map((b) => ({ ...b, ...pos.get(b.id)! })) };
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
const itemOf = (v: FrameworkVariable): FrameworkItem =>
  ({ variable: v.variable_slug, label: oneLine(v.variable_name, MAX_LABEL), ...(v.role === "covariate" ? { confounder: true } : {}) });

/** Whether the variables of a box serve an objective the outcomes serve, so an arrow between them is supported. Unknown counts as yes. */
function sharesObjective(vs: FrameworkVariable[], outcomeRefs: Set<string>): boolean {
  if (!outcomeRefs.size) return true;
  return vs.some((v) => !v.objective_refs?.length || v.objective_refs.some((r) => outcomeRefs.has(r)));
}

/**
 * The first draft, drawn the usual way: exposures and confounders in one box per group on the left (the group the researcher gave
 * each variable, or a theme its name suggests), confounders marked inside their group, all outcomes in one box on the right, and one
 * arrow from each group to the outcomes where the group serves an objective the outcomes serve. Identifiers and other variables are
 * left out.
 */
export function draftFromVariables(variables: FrameworkVariable[], titles: Record<FrameworkGroup, string> = DEFAULT_TITLES): Framework {
  const fw: Framework = { boxes: [], arrows: [], titles: { ...titles } };
  const seen = new Set<string>();
  const usable = variables.filter((v) => {
    if (!groupOfRole(v.role) || !v.variable_name.trim() || seen.has(v.variable_slug)) return false;
    seen.add(v.variable_slug);
    return true;
  });
  const groups = new Map<string, FrameworkVariable[]>();
  for (const v of usable.filter((x) => x.role !== "outcome")) {
    const name = groupNameOf(v);
    const key = name.toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const heading = (key: string) => groupNameOf(groups.get(key)![0]);
  // "Other factors" goes last, after the named groups.
  const keys = [...groups.keys()].sort((a, b) => Number(a === OTHER_HEADING.toLowerCase()) - Number(b === OTHER_HEADING.toLowerCase()));
  const factorVars = new Map<string, FrameworkVariable[]>();
  keys.forEach((key, i) => {
    const vs = groups.get(key)!.slice(0, MAX_ITEMS);
    const id = boxId(`g_${i}_${key}`);
    factorVars.set(id, vs);
    fw.boxes.push({ id, label: heading(key), group: "independent", items: vs.map(itemOf), x: 0, y: 0 });
  });
  const outcomes = usable.filter((v) => v.role === "outcome").slice(0, MAX_ITEMS);
  if (outcomes.length) {
    const first = oneLine(outcomes[0].variable_group ?? "", MAX_LABEL);
    const shared = !!first && outcomes.every((o) => oneLine(o.variable_group ?? "", MAX_LABEL) === first);
    fw.boxes.push(outcomes.length > 1 || shared
      ? { id: "g_outcomes", label: shared ? first : OUTCOMES_HEADING, group: "dependent", items: outcomes.map(itemOf), x: 0, y: 0 }
      : { id: boxId(`v_${outcomes[0].variable_slug}`), variable: outcomes[0].variable_slug, label: oneLine(outcomes[0].variable_name, MAX_LABEL), group: "dependent", x: 0, y: 0 });
  }
  fw.boxes = fw.boxes.slice(0, MAX_BOXES);
  const laid = tidyLayout(fw);
  const out = laid.boxes.find((b) => b.group === "dependent");
  if (out) {
    const outcomeRefs = new Set(outcomes.flatMap((o) => o.objective_refs ?? []));
    for (const b of laid.boxes.filter((x) => x.group === "independent")) {
      const vs = factorVars.get(b.id) ?? [];
      if (!sharesObjective(vs, outcomeRefs)) continue;
      laid.arrows.push({ from: b.id, to: out.id, ...(vs.length && vs.every((v) => v.role === "covariate") ? { dashed: true } : {}) });
    }
  }
  return laid;
}

/** The variables a box stands for. */
export const boxVariables = (b: FrameworkBox): string[] => (b.items ? b.items.flatMap((i) => (i.variable ? [i.variable] : [])) : b.variable ? [b.variable] : []);

/**
 * Moves one variable (a box of its own, or one row of a grouped box) into another box, or out into a box of its own (`to` null).
 * A box of variables left with one becomes a plain box again; a box left empty goes, with its arrows.
 */
export function moveItem(fw: Framework, fromBox: string, index: number | null, to: string | null): Framework {
  const src = fw.boxes.find((b) => b.id === fromBox);
  if (!src || src.id === to) return fw;
  const asItem = (b: FrameworkBox): FrameworkItem => ({ label: b.label, ...(b.variable ? { variable: b.variable } : {}), ...(b.confounder ? { confounder: true } : {}) });
  const item: FrameworkItem | undefined = index === null ? (isGrouped(src) ? undefined : asItem(src)) : src.items?.[index];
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
    // A box of variables left with one becomes a plain box; a box of free lines keeps its heading.
    if (s.items!.length === 1 && s.items![0].variable) {
      const [only] = s.items!;
      delete s.items;
      s.label = only.label;
      s.variable = only.variable;
      if (only.confounder) s.confounder = true;
    }
  }
  if (target) {
    const t = boxes.find((b) => b.id === target.id)!;
    if (!t.items) {
      const first = asItem(t);
      const theme = themeOf(first.label);
      t.items = [first];
      t.label = t.group === "dependent" ? OUTCOMES_HEADING : theme && theme === themeOf(item.label) ? theme.label : "Related factors";
      delete t.variable;
      delete t.confounder;
    }
    t.items!.push(item);
  } else {
    const { confounder, ...rest } = item;
    boxes.push({ id: boxId(`b_${Math.random().toString(36).slice(2, 10)}`), ...rest, ...(confounder ? { confounder } : {}), group: src.group, ...nextSpot({ ...fw, boxes }, src.group) });
  }
  return resolveOverlaps({ ...fw, boxes, arrows }, to ?? undefined);
}

/**
 * Adds a variable where it belongs: an outcome into the outcome box; another variable into the box of its group (by heading), or a new
 * box for its group on the left, joined to the outcome.
 */
export function placeVariable(fw: Framework, v: FrameworkVariable): Framework {
  if (!groupOfRole(v.role) || fw.boxes.some((b) => boxVariables(b).includes(v.variable_slug))) return fw;
  const item = itemOf(v);
  const join = (box: FrameworkBox): Framework => {
    const boxes = fw.boxes.map((b) => {
      if (b.id !== box.id) return b;
      if (b.items) return { ...b, items: [...b.items, item] };
      const { variable, confounder, label, ...rest } = b;
      return { ...rest, label: b.group === "dependent" ? OUTCOMES_HEADING : groupNameOf(v), items: [{ label, ...(variable ? { variable } : {}), ...(confounder ? { confounder } : {}) }, item] };
    });
    return resolveOverlaps({ ...fw, boxes }, box.id);
  };
  if (v.role === "outcome") {
    const out = fw.boxes.find((b) => b.group === "dependent" && (b.items?.length ?? 1) < MAX_ITEMS);
    if (out) return join(out);
    const box: FrameworkBox = { id: boxId(`v_${v.variable_slug}`), variable: v.variable_slug, label: item.label, group: "dependent", ...nextSpot(fw, "dependent") };
    return resolveOverlaps({ ...fw, boxes: [...fw.boxes, box] }, box.id);
  }
  const name = groupNameOf(v);
  const same = fw.boxes.find((b) => (b.group === "independent" || b.group === "confounder") && b.items && b.label.toLowerCase() === name.toLowerCase() && b.items.length < MAX_ITEMS);
  if (same) return join(same);
  const id = boxId(`b_${Math.random().toString(36).slice(2, 10)}`);
  const box: FrameworkBox = { id, label: name, group: "independent", items: [item], ...nextSpot(fw, "independent") };
  const out = fw.boxes.find((b) => b.group === "dependent");
  return resolveOverlaps({ ...fw, boxes: [...fw.boxes, box], arrows: out ? [...fw.arrows, { from: id, to: out.id, ...(v.role === "covariate" ? { dashed: true } : {}) }] : fw.arrows }, id);
}

/** Variables with a role that belongs in the framework but no box yet, to offer for adding. */
export const variablesNotPlaced = (fw: Framework, variables: FrameworkVariable[]) =>
  variables.filter((v) => groupOfRole(v.role) && !fw.boxes.some((b) => boxVariables(b).includes(v.variable_slug)));

/** Variables in the framework that are no longer in the Variables list. */
export const variablesGone = (fw: Framework, variables: FrameworkVariable[]): { box: string; variable: string; label: string }[] => {
  const known = new Set(variables.map((v) => v.variable_slug));
  return fw.boxes.flatMap((b) => (b.items ?? [{ variable: b.variable, label: b.label }]).flatMap((i) => (i.variable && !known.has(i.variable) ? [{ box: b.id, variable: i.variable, label: i.label }] : [])));
};

/** Takes out the variables that are no longer in the Variables list; a box left with none goes, with its arrows. */
export function removeGone(fw: Framework, variables: FrameworkVariable[]): Framework {
  const known = new Set(variables.map((v) => v.variable_slug));
  const keep = (v?: string) => !v || known.has(v);
  const boxes = fw.boxes.flatMap((b): FrameworkBox[] => {
    if (!b.items) return keep(b.variable) ? [b] : [];
    const items = b.items.filter((i) => keep(i.variable));
    return items.length ? [{ ...b, items }] : [];
  });
  const ids = new Set(boxes.map((b) => b.id));
  return { ...fw, boxes, arrows: fw.arrows.filter((a) => ids.has(a.from) && ids.has(a.to)) };
}

/** Adds an arrow, or removes it when it is already there (tapping two boxes again undoes the link). */
export function toggleArrow(fw: Framework, from: string, to: string): Framework {
  if (from === to) return fw;
  const has = fw.arrows.some((a) => a.from === from && a.to === to);
  return { ...fw, arrows: has ? fw.arrows.filter((a) => !(a.from === from && a.to === to)) : [...fw.arrows, { from, to }] };
}

/** Changes one arrow's note or dashed line. */
export function updateArrow(fw: Framework, from: string, to: string, patch: { note?: string; dashed?: boolean }): Framework {
  return {
    ...fw,
    arrows: fw.arrows.map((a) => {
      if (a.from !== from || a.to !== to) return a;
      const next: FrameworkArrow = { ...a, ...patch };
      if (patch.note !== undefined) { const n = patch.note.replace(/\s+/g, " ").slice(0, MAX_NOTE); if (n.trim()) next.note = n; else delete next.note; }
      if (!next.dashed) delete next.dashed;
      return next;
    }),
  };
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

/** Where an arrow's note sits: a white label at the middle of the line. Shared by the screen and the exported image. */
export function arrowNote(fw: Framework, a: FrameworkArrow): { x: number; y: number; w: number; text: string } | null {
  if (!a.note) return null;
  const l = arrowLine(fw, a);
  if (!l) return null;
  return { x: (l.x1 + l.x2) / 2, y: (l.y1 + l.y2) / 2, w: a.note.length * 5.6 + 10, text: a.note };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Where a box's text goes: for a plain box its lines, for a grouped box its heading, rule and rows. Shared by screen and image. */
export function boxLayout(b: FrameworkBox): { height: number; head: { x: number; y: number; text: string }[]; rule: number | null; rows: { x: number; y: number; text: string }[] } {
  const height = boxHeight(b);
  if (!isGrouped(b)) {
    const lines = plainLines(b);
    const y0 = b.y + height / 2 - ((lines.length - 1) * LINE_H) / 2;
    return { height, head: lines.map((text, i) => ({ x: b.x + BOX_W / 2, y: y0 + i * LINE_H, text })), rule: null, rows: [] };
  }
  const head = headLines(b).map((text, i) => ({ x: b.x + BOX_W / 2, y: b.y + 16 + i * LINE_H, text }));
  const rule = b.y + headHeight(b) - 2;
  const rows: { x: number; y: number; text: string }[] = [];
  let y = rule + 4 + ROW_H / 2;
  for (const it of b.items!) {
    rowLines(b, it).forEach((text, i) => { rows.push({ x: b.x + (i ? 20 : 12), y, text }); y += ROW_H; });
  }
  return { height, head, rule, rows };
}

/**
 * Where each column's title goes: the main columns at the top, consequences just above their first box, and confounders under their
 * last box, since their arrows leave from the top.
 */
export function titlePlaces(fw: Framework): { group: FrameworkGroup; x: number; y: number }[] {
  return GROUPS.filter((g) => fw.boxes.some((b) => b.group === g)).map((g) => {
    const bs = fw.boxes.filter((b) => b.group === g);
    const x = Math.min(...bs.map((b) => b.x)) + BOX_W / 2;
    if (g === "independent" || g === "dependent") return { group: g, x, y: 30 };
    if (g === "confounder") return { group: g, x, y: Math.max(...bs.map((b) => b.y + boxHeight(b))) + 22 };
    return { group: g, x, y: Math.max(16, Math.min(...bs.map((b) => b.y)) - 12) };
  });
}

/** The framework as a standalone SVG, black on white, for documents and downloads. */
export function frameworkSvg(fw: Framework): string {
  const titles = titlePlaces(fw).map((t) => `<text x="${t.x}" y="${t.y}" text-anchor="middle" font-size="15" font-weight="bold">${esc(fw.titles[t.group])}</text>`);
  const arrows = fw.arrows.map((a) => {
    const l = arrowLine(fw, a);
    if (!l) return "";
    const line = `<line x1="${l.x1.toFixed(1)}" y1="${l.y1.toFixed(1)}" x2="${l.x2.toFixed(1)}" y2="${l.y2.toFixed(1)}" stroke="#000" stroke-width="1.6"${a.dashed ? ` stroke-dasharray="6 4"` : ""} marker-end="url(#arrow)"/>`;
    const n = arrowNote(fw, a);
    return n ? `${line}<rect x="${(n.x - n.w / 2).toFixed(1)}" y="${(n.y - 9).toFixed(1)}" width="${n.w.toFixed(1)}" height="18" rx="3" fill="#fff"/><text x="${n.x.toFixed(1)}" y="${n.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="11" font-style="italic">${esc(n.text)}</text>` : line;
  });
  const boxes = fw.boxes.map((b) => {
    const l = boxLayout(b);
    const dash = b.group === "consequence" ? ` stroke-dasharray="5 4"` : "";
    const rect = `<rect x="${b.x}" y="${b.y}" width="${BOX_W}" height="${l.height}" rx="6" fill="#fff" stroke="#000" stroke-width="1.4"${dash}/>`;
    if (l.rule === null) return rect + l.head.map((t) => `<text x="${t.x}" y="${t.y}" text-anchor="middle" dominant-baseline="middle" font-size="13">${esc(t.text)}</text>`).join("");
    return rect
      + l.head.map((t) => `<text x="${t.x}" y="${t.y}" text-anchor="middle" dominant-baseline="middle" font-size="13" font-weight="bold">${esc(t.text)}</text>`).join("")
      + `<line x1="${b.x + 8}" y1="${l.rule}" x2="${b.x + BOX_W - 8}" y2="${l.rule}" stroke="#000" stroke-width="0.6"/>`
      + l.rows.map((r) => `<text x="${r.x}" y="${r.y}" dominant-baseline="middle" font-size="12">${esc(r.text)}</text>`).join("");
  });
  const size = canvasSize(fw);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size.width} ${size.height}" width="${size.width}" height="${size.height}" font-family="Arial, Helvetica, sans-serif">`
    + `<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>`
    + `<rect width="100%" height="100%" fill="#fff"/>${titles.join("")}${arrows.join("")}${boxes.join("")}</svg>`;
}

/** The framework in words, for text documents: each group with its variables, then each arrow. Empty when there are no boxes. */
export function frameworkText(fw: Framework): string[] {
  if (!fw.boxes.length) return [];
  const item = (b: FrameworkBox, i: FrameworkItem) => shown(i.label, i.confounder, b.group);
  const describe = (b: FrameworkBox) => (isGrouped(b) ? `${b.label} (${b.items!.map((i) => item(b, i)).join(", ")})` : shown(b.label, b.confounder, b.group));
  const lines = GROUPS.filter((g) => fw.boxes.some((b) => b.group === g))
    .map((g) => `${fw.titles[g]}: ${fw.boxes.filter((b) => b.group === g).map(describe).join("; ")}.`);
  const name = (id: string) => fw.boxes.find((b) => b.id === id)?.label ?? "";
  if (fw.arrows.length) lines.push(`Expected relationships: ${fw.arrows.map((a) => `${name(a.from)} → ${name(a.to)}${a.note ? ` (${a.note})` : ""}`).join("; ")}.`);
  return lines;
}

/** A name inside a sentence: lower case at the start unless it is an acronym or a proper word ("HIV", "COPD medications" stay). */
const inSentence = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** "a", "a and b", "a, b and c". */
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/**
 * The framework as a short paragraph, the way a protocol explains the figure under it. Built only from what the researcher drew:
 * the boxes, their variables, the confounder marks, the arrows and their notes, and any consequences box. Nothing is added. Each
 * outcome box gets one sentence naming the groups with arrows to it; then the confounders; then each arrow's note; then the
 * consequences; then any other arrow. Empty when there are no boxes.
 */
export function frameworkNarrative(fw: Framework): string {
  if (!fw.boxes.length) return "";
  const byId = new Map(fw.boxes.map((b) => [b.id, b]));
  /** A box named with its variables, as "host factors (age, sex and occupation)". */
  const named = (b: FrameworkBox) => {
    const label = inSentence(b.label);
    if (!isGrouped(b)) return label;
    const items = b.items!.map((i) => inSentence(i.label)).filter((l) => l.toLowerCase() !== label.toLowerCase());
    return items.length ? `${label} (${andList(items)})` : label;
  };
  // A group heading reads as plural ("Host factors are"); a single variable as singular ("Diabetes is").
  const plural = (bs: FrameworkBox[]) => bs.length > 1 || bs.some(isGrouped);
  const used = new Set<string>();
  const sentences: string[] = [];
  for (const out of fw.boxes.filter((b) => b.group === "dependent")) {
    const into = fw.arrows.filter((a) => a.to === out.id && byId.get(a.from) && byId.get(a.from)!.group !== "confounder" && byId.get(a.from)!.group !== "consequence");
    if (!into.length) continue;
    into.forEach((a) => used.add(`${a.from}>${a.to}`));
    const from = into.map((a) => byId.get(a.from)!);
    sentences.push(`${capital(andList(from.map(named)))} ${plural(from) ? "are" : "is"} expected to be associated with ${named(out)}.`);
  }
  const confounders = [
    ...fw.boxes.filter((b) => b.group !== "confounder").flatMap((b) => (b.items ? b.items.filter((i) => i.confounder).map((i) => i.label) : b.confounder ? [b.label] : [])),
    ...fw.boxes.filter((b) => b.group === "confounder").flatMap((b) => (b.items ? b.items.map((i) => i.label) : [b.label])),
  ].map(inSentence);
  if (confounders.length) sentences.push(`${capital(andList(confounders))} ${confounders.length > 1 ? "are" : "is"} treated as ${confounders.length > 1 ? "confounders" : "a confounder"}.`);
  for (const a of fw.arrows.filter((x) => x.note)) {
    const f = byId.get(a.from), t = byId.get(a.to);
    if (f && t) sentences.push(`On the link from ${inSentence(f.label)} to ${inSentence(t.label)}: ${a.note!.trim().replace(/\.$/, "")}.`);
  }
  const cons = fw.boxes.filter((b) => b.group === "consequence");
  if (cons.length) {
    const lead = fw.arrows.filter((a) => cons.some((c) => c.id === a.to) && byId.get(a.from)?.group === "dependent");
    lead.forEach((a) => used.add(`${a.from}>${a.to}`));
    const what = andList(cons.flatMap((c) => (c.items ? c.items.map((i) => inSentence(i.label)) : [inSentence(c.label)])));
    const from = [...new Set(lead.map((a) => inSentence(byId.get(a.from)!.label)))];
    sentences.push(from.length
      ? `${capital(andList(from))} may lead to ${what}, which the study does not measure.`
      : `Possible consequences, which the study does not measure, are ${what}.`);
  }
  const rest = fw.arrows.filter((a) => !used.has(`${a.from}>${a.to}`) && byId.get(a.from)?.group !== "confounder" && byId.get(a.from) && byId.get(a.to));
  if (rest.length) sentences.push(`The diagram also links ${andList(rest.map((a) => `${inSentence(byId.get(a.from)!.label)} to ${inSentence(byId.get(a.to)!.label)}`))}.`);
  return sentences.join(" ");
}

/**
 * Keeps the framework in step with the Variables list: boxes that stand for a variable take its current name, and each variable is
 * marked as a confounder when its role is covariate (and unmarked when it is not). A box whose variable was deleted keeps its last name.
 */
export function withVariableNames(fw: Framework, variables: FrameworkVariable[]): Framework {
  const bySlug = new Map(variables.map((v) => [v.variable_slug, { name: oneLine(v.variable_name, MAX_LABEL), conf: v.role === "covariate" }]));
  let changed = false;
  const sync = <T extends { variable?: string; label: string; confounder?: boolean }>(x: T): T => {
    const v = x.variable ? bySlug.get(x.variable) : undefined;
    if (!v || !v.name || (v.name === x.label && !!x.confounder === v.conf)) return x;
    changed = true;
    const next = { ...x, label: v.name };
    if (v.conf) next.confounder = true; else delete next.confounder;
    return next;
  };
  const boxes = fw.boxes.map((b) => (b.items ? { ...b, items: b.items.map(sync) } : sync(b)));
  return changed ? { ...fw, boxes } : fw;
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
    if (!(["independent", "confounder", "dependent"] as string[]).includes(b.group)) return;
    const vs = b.variables.filter((s) => known.has(s) && !used.has(s)).slice(0, MAX_ITEMS).map((s) => known.get(s)!);
    if (!vs.length) return;
    vs.forEach((v) => used.add(v.variable_slug));
    const id = boxId(`ai_${i}`);
    idOf.set(i, id);
    const group = b.group as FrameworkGroup;
    const heading = oneLine(b.heading, MAX_LABEL);
    fw.boxes.push(vs.length === 1 || !heading
      ? { id, variable: vs[0].variable_slug, label: oneLine(vs[0].variable_name, MAX_LABEL), group, ...(vs[0].role === "covariate" ? { confounder: true } : {}), x: 0, y: 0 }
      : { id, label: heading, group, items: vs.map(itemOf), x: 0, y: 0 });
    // A box the AI gave several variables but no heading keeps only its first variable; the rest stay unplaced to add by hand.
    if (vs.length > 1 && !heading) vs.slice(1).forEach((v) => used.delete(v.variable_slug));
  });
  const pairs = new Set<string>();
  for (const a of draft.arrows.slice(0, MAX_ARROWS)) {
    const from = idOf.get(a.from), to = idOf.get(a.to);
    if (!from || !to || from === to || pairs.has(`${from}>${to}`)) continue;
    pairs.add(`${from}>${to}`);
    const src = fw.boxes.find((b) => b.id === from)!;
    fw.arrows.push({ from, to, ...(src.group === "confounder" ? { dashed: true } : {}) });
  }
  return tidyLayout(fw);
}

// The conceptual framework (reorganisation plan, PR 13): boxes for the study's variables in three labelled groups (independent
// variables, confounders and the dependent variable), joined by arrows. Drafted from the roles the variables already have, then
// arranged by the researcher. Stored in protocol_versions.conceptual_framework; drawn as SVG on screen and as an image in documents.

import type { VariableRole } from "./types";

export type FrameworkGroup = "independent" | "confounder" | "dependent";
export type FrameworkBox = {
  id: string;
  /** The protocol variable this box stands for (its slug); a box without one is free text, such as a grouped factor. */
  variable?: string;
  label: string;
  group: FrameworkGroup;
  x: number;
  y: number;
};
export type FrameworkArrow = { from: string; to: string };
export type Framework = { boxes: FrameworkBox[]; arrows: FrameworkArrow[]; titles: Record<FrameworkGroup, string> };

/** The canvas the positions are in. Boxes are BOX_W by BOX_H, positioned by their top-left corner. */
export const CANVAS = { width: 900, height: 560 } as const;
export const BOX_W = 200;
export const BOX_H = 52;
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
    out.boxes.push({
      id, label, group: x.group as FrameworkGroup,
      ...(typeof x.variable === "string" && x.variable.trim() ? { variable: x.variable.trim().slice(0, 100) } : {}),
      x: num(x.x, 0, CANVAS.width - BOX_W, 0), y: num(x.y, 0, CANVAS.height - BOX_H, 0),
    });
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
  const y = inCol.length ? Math.max(...inCol.map((b) => b.y)) + BOX_H + GAP : TOP;
  return { x: COLUMN_X[group], y: Math.min(y, CANVAS.height - BOX_H) };
}

/**
 * The first draft from the variables' roles: exposures on the left, confounders in the middle, outcomes on the right, each
 * exposure and confounder pointing to each outcome. Identifiers and other variables are left out.
 */
export function draftFromVariables(variables: FrameworkVariable[], titles: Record<FrameworkGroup, string> = DEFAULT_TITLES): Framework {
  const fw: Framework = { boxes: [], arrows: [], titles: { ...titles } };
  for (const v of variables) {
    const group = groupOfRole(v.role);
    if (!group || !v.variable_name.trim() || fw.boxes.length >= MAX_BOXES) continue;
    const id = `v_${v.variable_slug}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);
    if (fw.boxes.some((b) => b.id === id)) continue;
    fw.boxes.push({ id, variable: v.variable_slug, label: v.variable_name.trim().slice(0, MAX_LABEL), group, ...nextSpot(fw, group) });
  }
  const outcomes = fw.boxes.filter((b) => b.group === "dependent");
  for (const b of fw.boxes.filter((x) => x.group !== "dependent")) for (const o of outcomes) fw.arrows.push({ from: b.id, to: o.id });
  return fw;
}

/** Variables with a role that belongs in the framework but no box yet, to offer for adding. */
export const variablesNotPlaced = (fw: Framework, variables: FrameworkVariable[]) =>
  variables.filter((v) => groupOfRole(v.role) && !fw.boxes.some((b) => b.variable === v.variable_slug));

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
  const cx = b.x + BOX_W / 2, cy = b.y + BOX_H / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = Math.min(Math.abs((BOX_W / 2) / (dx || 1e-9)), Math.abs((BOX_H / 2) / (dy || 1e-9)));
  return { x: cx + dx * s, y: cy + dy * s };
}

export function arrowLine(fw: Framework, a: FrameworkArrow): { x1: number; y1: number; x2: number; y2: number } | null {
  const f = fw.boxes.find((b) => b.id === a.from), t = fw.boxes.find((b) => b.id === a.to);
  if (!f || !t) return null;
  const p = edgePoint(f, t.x + BOX_W / 2, t.y + BOX_H / 2), q = edgePoint(t, f.x + BOX_W / 2, f.y + BOX_H / 2);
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
    const lines = labelLines(b.label);
    const y0 = b.y + BOX_H / 2 - (lines.length - 1) * 8;
    return `<rect x="${b.x}" y="${b.y}" width="${BOX_W}" height="${BOX_H}" rx="6" fill="#fff" stroke="#000" stroke-width="1.4"/>`
      + lines.map((t, i) => `<text x="${b.x + BOX_W / 2}" y="${y0 + i * 16}" text-anchor="middle" dominant-baseline="middle" font-size="13">${esc(t)}</text>`).join("");
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS.width} ${CANVAS.height}" width="${CANVAS.width}" height="${CANVAS.height}" font-family="Arial, Helvetica, sans-serif">`
    + `<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000"/></marker></defs>`
    + `<rect width="100%" height="100%" fill="#fff"/>${titles.join("")}${arrows.join("")}${boxes.join("")}</svg>`;
}

/** The framework in words, for text documents: each group with its variables, then each arrow. Empty when there are no boxes. */
export function frameworkText(fw: Framework): string[] {
  if (!fw.boxes.length) return [];
  const lines = GROUPS.filter((g) => fw.boxes.some((b) => b.group === g))
    .map((g) => `${fw.titles[g]}: ${fw.boxes.filter((b) => b.group === g).map((b) => b.label).join("; ")}.`);
  const name = (id: string) => fw.boxes.find((b) => b.id === id)?.label ?? "";
  if (fw.arrows.length) lines.push(`Expected relationships: ${fw.arrows.map((a) => `${name(a.from)} → ${name(a.to)}`).join("; ")}.`);
  return lines;
}

/** Boxes that stand for a variable take its current name; a box whose variable was deleted keeps its last name. */
export function withVariableNames(fw: Framework, variables: FrameworkVariable[]): Framework {
  const names = new Map(variables.map((v) => [v.variable_slug, v.variable_name.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL)]));
  if (!fw.boxes.some((b) => b.variable && names.get(b.variable) && names.get(b.variable) !== b.label)) return fw;
  return { ...fw, boxes: fw.boxes.map((b) => (b.variable && names.get(b.variable) ? { ...b, label: names.get(b.variable)! } : b)) };
}

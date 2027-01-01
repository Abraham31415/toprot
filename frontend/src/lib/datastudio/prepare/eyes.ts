// Right and left eye columns that belong together: iop_re and iop_le, OD_cataract and OS_cataract, right_va and left_va, or labels such
// as "Cataract (right eye)". Found by fixed rules from names first, then labels. Pure, for tests.

import type { Dataset } from "../types";
import { describeColumns, words, type ColumnInfo } from "./columns";

/** What the two columns hold: yes/no answers, measurements, acuity written as text (6/18, CF, HM), or something else. */
export type PairKind = "yesno" | "number" | "acuity" | "other";
export type EyePair = { stem: string; label: string; right: string; left: string; kind: PairKind };

const FAMILIES: [string, string][] = [["re", "le"], ["od", "os"], ["right", "left"], ["rt", "lt"], ["r", "l"]];
/** Other parts of the body that come in pairs. Their columns are not eyes. */
const NOT_EYES = new Set(["ear", "ears", "hand", "hands", "leg", "legs", "foot", "feet", "breast", "kidney", "knee", "hip", "arm", "arms", "lung", "ovary", "testis", "shoulder", "ankle", "wrist", "elbow", "ventricle", "atrium", "ventricular", "atrial"]);

type Side = { side: 0 | 1; key: string; rest: string[] };

/** The eye a list of words names, and what is left without it. One-letter sides (r, l) count only first or last. */
function sideOf(w: string[]): Side | null {
  if (w.some((x) => NOT_EYES.has(x))) return null;
  for (const [f, pair] of FAMILIES.entries()) {
    const at = w.flatMap((x, i) => (pair.includes(x) ? [i] : []));
    if (at.length !== 1) continue;
    const i = at[0];
    if (pair[0].length === 1 && i !== 0 && i !== w.length - 1) continue;
    const rest = w.filter((x, k) => k !== i && x !== "eye" && x !== "eyes");
    return { side: pair.indexOf(w[i]) as 0 | 1, key: `${f}|${i === 0 ? "first" : i === w.length - 1 ? "last" : i}|${rest.join(" ")}`, rest };
  }
  return null;
}

function kindOf(a: ColumnInfo, b: ColumnInfo): PairKind {
  if (a.kind === "acuity" || b.kind === "acuity") return "acuity";
  return a.kind === b.kind && (a.kind === "yesno" || a.kind === "number") ? a.kind : "other";
}

/** A label without its eye: "Cataract (right eye)" becomes "Cataract". */
function plainLabel(label: string, name: string, rest: string[]): string {
  if (label === name) return rest.join(" ").replace(/^./, (c) => c.toUpperCase()) || "Eye";
  const t = label.replace(/\b(?:right|left)\s+eyes?\b/gi, "").replace(/\b(?:RE|LE|OD|OS|right|left|R|L|RT|LT)\b/g, "").replace(/\b(?:right|left)\b/gi, "")
    .replace(/\(\s*\)|\[\s*\]/g, "").replace(/\s+(?:in|of|for)\s*(?:the\s*)?$/i, "").replace(/\s{2,}/g, " ").replace(/^[\s,:;-]+|[\s,:;-]+$/g, "");
  return t ? t.replace(/^./, (c) => c.toUpperCase()) : rest.join(" ") || "Eye";
}

export function eyePairs(d: Dataset): EyePair[] {
  const info = describeColumns(d).filter((c) => c.kind !== "private" && c.kind !== "date" && c.kind !== "empty");
  const used = new Set<string>();
  const out: (EyePair & { at: number })[] = [];
  for (const source of ["name", "label"] as const) {
    const open = new Map<string, { c: ColumnInfo; s: Side }[]>();
    for (const c of info) {
      if (used.has(c.name) || (source === "label" && !c.variable.label)) continue;
      const s = sideOf(words(source === "name" ? c.name : c.label));
      if (s) open.set(s.key, [...(open.get(s.key) ?? []), { c, s }]);
    }
    for (const group of open.values()) {
      const right = group.filter((x) => x.s.side === 0), left = group.filter((x) => x.s.side === 1);
      if (right.length !== 1 || left.length !== 1) continue;
      const a = right[0], b = left[0];
      used.add(a.c.name); used.add(b.c.name);
      out.push({ stem: a.s.rest.join("_") || "eye", label: plainLabel(a.c.label, a.c.name, a.s.rest), right: a.c.name, left: b.c.name, kind: kindOf(a.c, b.c), at: Math.min(a.c.index, b.c.index) });
    }
  }
  return out.sort((x, y) => x.at - y.at).map(({ stem, label, right, left, kind }) => ({ stem, label, right, left, kind }));
}

/** Whether a higher number is the worse eye, for measurements where that is settled. Null: the person says. */
export function higherIsWorse(p: EyePair): boolean | null {
  const w = new Set([...p.stem.split("_"), ...words(p.label)]);
  if (["iop", "logmar", "cdr", "cupping"].some((x) => w.has(x)) || (w.has("cup") && w.has("disc"))) return true;
  if (["decimal", "rnfl"].some((x) => w.has(x))) return false;
  return null;
}

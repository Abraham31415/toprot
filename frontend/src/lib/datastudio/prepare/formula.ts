// Formulas checked against the data they will run on, and written in plain words. The words come from the formula itself, so what the
// person reads is what ToProt will calculate. Pure, for tests.

import { parseExpr, referencedVariables, type ExprNode } from "../expr";
import { DataError, type Dataset } from "../types";
import { describeColumns, yesExpr, type ColumnInfo } from "./columns";

const ORDER = new Set(["<", "<=", ">", ">="]), MATHS = new Set(["+", "-", "*", "/", "%", "^"]), SAME = new Set(["==", "!="]);
const NUMBER_FNS = new Set(["log", "ln", "log10", "exp", "sqrt", "abs", "round", "floor", "ceil", "min", "max", "sum", "mean", "rowmean", "rowsum", "cut"]);
const DATE_FNS = new Set(["year", "month", "day", "days_between", "age_years"]);

/**
 * Turns is_yes(column) and is_no(column) into the values that column really holds, so a formula never has to guess whether yes is
 * written 1, "Yes" or 2. Both are missing when the answer is.
 */
export function expandYesNo(src: string, d: Dataset): string {
  const info = new Map(describeColumns(d).map((c) => [c.name, c]));
  return src.replace(/\bis_(yes|no)\s*\(\s*(?:`([^`]+)`|([A-Za-z_][A-Za-z0-9_.]*))\s*\)/gi, (_, which: string, quoted?: string, bare?: string) => {
    const name = (quoted ?? bare)!, c = info.get(name);
    if (!c) throw new DataError(`There is no column called "${name}".`);
    if (!c.yesNo) throw new DataError(`"${name}" is not a yes/no column.`);
    const e = yesExpr(c);
    return which.toLowerCase() === "yes" ? (e.startsWith("1 -") ? `(${e})` : e) : `(1 - ${e.startsWith("1 -") ? `(${e})` : e})`;
  });
}

/**
 * Parses a formula and refuses one that would mislead: a column that is not in the data, an answer no row has, arithmetic on text, or
 * "greater than" between words. Returns the tree.
 */
export function checkedFormula(src: string, d: Dataset): ExprNode {
  const tree = parseExpr(src);
  const info = new Map(describeColumns(d).map((c) => [c.name, c]));
  for (const name of referencedVariables(tree)) if (!info.has(name)) throw new DataError(`There is no column called "${name}".`);
  const typeOf = (n: ExprNode) => (n.k === "var" ? info.get(n.name)!.variable.type : null);
  const text = (n: ExprNode, what: string) => { if (n.k === "var" && typeOf(n) === "string") throw new DataError(`"${n.name}" is text, so it cannot be ${what}.`); };
  const walk = (n: ExprNode): void => {
    if (n.k === "un") { if (n.op !== "!") text(n.a, "calculated with"); walk(n.a); }
    else if (n.k === "call") {
      if (NUMBER_FNS.has(n.fn)) for (const a of n.args) { text(a, "calculated with"); if (typeOf(a) === "date") throw new DataError(`"${(a as { name: string }).name}" is a date, so it cannot be calculated with directly.`); }
      if (DATE_FNS.has(n.fn)) for (const a of n.args) if (a.k === "var" && typeOf(a) !== "date") throw new DataError(`"${a.name}" is not stored as a date.`);
      n.args.forEach(walk);
    } else if (n.k === "bin") {
      if (MATHS.has(n.op)) for (const a of [n.a, n.b]) { text(a, "calculated with"); if (typeOf(a) === "date") throw new DataError("Dates are compared with days_between, not subtracted."); }
      if (ORDER.has(n.op)) for (const a of [n.a, n.b]) text(a, "put in order");
      if (SAME.has(n.op) || ORDER.has(n.op)) {
        for (const [v, l] of [[n.a, n.b], [n.b, n.a]] as const) {
          if (v.k !== "var" || (l.k !== "str" && l.k !== "num")) continue;
          const c = info.get(v.name)!;
          if (c.variable.type === "date" && !(l.k === "str" && /^\d{4}-\d{2}-\d{2}/.test(l.v))) throw new DataError(`"${v.name}" is a date, so compare it with a date such as "2026-01-31".`);
          if (c.variable.type === "numeric" && l.k === "str" && !Number.isFinite(Number(l.v))) throw new DataError(`"${l.v}" is not an answer in ${v.name}.`);
          // A category is only ever compared with an answer it has; a measurement may be compared with any number.
          if (SAME.has(n.op) && c.variable.type !== "date" && c.kind !== "number" && c.answers.length && !c.answers.some((a) => a.value === String(l.v))) throw new DataError(`"${l.v}" is not an answer in ${v.name}.`);
        }
      }
      walk(n.a); walk(n.b);
    }
  };
  walk(tree);
  return tree;
}

const SAID: Record<string, string> = { "==": "is", "!=": "is not", "<": "is below", "<=": "is at most", ">": "is above", ">=": "is at least", "+": "+", "-": "−", "*": "×", "/": "÷", "%": "modulo", "^": "to the power", or: "or", "||": "or", and: "and", "&&": "and" };
const LEVEL: Record<string, number> = { or: 1, "||": 1, and: 2, "&&": 2, "==": 3, "!=": 3, "<": 3, "<=": 3, ">": 3, ">=": 3, "+": 4, "-": 4, "*": 5, "/": 5, "%": 5, "^": 6 };
const DATE_SAID: Record<string, string> = { "<": "is before", "<=": "is on or before", ">": "is after", ">=": "is on or after" };

/** A formula in plain words, with each column by its label and each code by what it means. */
export function inWords(tree: ExprNode, d: Dataset): string {
  const info = new Map(describeColumns(d).map((c) => [c.name, c]));
  const name = (n: ExprNode) => (n.k === "var" ? info.get(n.name)?.label ?? n.name : "");
  const value = (c: ColumnInfo | undefined, raw: string | number) => c?.variable.valueLabels?.[String(raw)] ?? String(raw);
  const go = (n: ExprNode, outer: number): string => {
    switch (n.k) {
      case "num": return String(n.v);
      case "str": return n.v;
      case "var": return name(n);
      case "un": return n.op === "!" ? `not (${go(n.a, 0)})` : `${n.op === "-" ? "−" : ""}${go(n.a, 9)}`;
      case "bin": {
        const lvl = LEVEL[n.op];
        const v = n.a.k === "var" ? info.get(n.a.name) : undefined;
        const right = v && (n.b.k === "num" || n.b.k === "str") ? value(v, n.b.v) : go(n.b, lvl + 1);
        const said = v?.variable.type === "date" && DATE_SAID[n.op] ? DATE_SAID[n.op] : SAID[n.op];
        const s = `${go(n.a, lvl)} ${said} ${right}`;
        return lvl < outer ? `(${s})` : s;
      }
      case "call": {
        const a = n.args.map((x) => go(x, 0));
        switch (n.fn) {
          case "ifelse": return `${a[1]} if ${a[0]}, otherwise ${a[2]}`.replace(/^/, outer ? "(" : "").replace(/$/, outer ? ")" : "");
          case "is_missing": return `${a[0]} is blank`;
          case "coalesce": return n.args.length === 2 && n.args[1].k === "num" ? `${a[0]} (${a[1]} when blank)` : `the first filled of ${a.join(", ")}`;
          case "days_between": return `days from ${a[0]} to ${a[1]}`;
          case "age_years": return `age in whole years from ${a[0]} to ${a[1]}`;
          case "rowsum": return `the sum of ${a.join(", ")}, leaving out blanks`;
          case "rowmean": return `the mean of ${a.join(", ")}, leaving out blanks`;
          case "sum": case "mean": return `the ${n.fn} of ${a.join(", ")}`;
          case "max": return `the highest of ${a.join(", ")}`;
          case "min": return `the lowest of ${a.join(", ")}`;
          case "nmiss": return `how many of ${a.join(", ")} are blank`;
          case "number": return n.args[0].k === "str" && n.args[0].v === "" ? "blank" : `${a[0]} as a number`;
          case "round": return `${a[0]}, rounded${a[1] ? ` to ${a[1]} decimal${a[1] === "1" ? "" : "s"}` : ""}`;
          default: return `${n.fn}(${a.join(", ")})`;
        }
      }
    }
  };
  return go(tree, 0).replace(/^./, (c) => c.toUpperCase());
}

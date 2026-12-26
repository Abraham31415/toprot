import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ToolRunner } from "@/components/tools/tool-runner";
import { CALCULATORS } from "../registry";
import { numberInputAttrs, parseNumbers } from "../helpers";

// The browser checks a number input before the form is submitted, and a value it rejects stops Calculate with "Please enter a
// valid value" before any of our code runs. These tests apply the browser's rules (HTML constraint validation: min, max and step,
// where the step grid starts at min) to what the tools actually render, so an example value can never again be turned away.

/** A decimal string as an integer at a given number of decimal places, so the step check has no rounding error (browsers use decimals too). */
function scaled(text: string, places: number): bigint {
  const neg = text.trim().startsWith("-");
  const [whole, frac = ""] = text.trim().replace(/^[-+]/, "").split(".");
  const v = BigInt((whole || "0") + frac.padEnd(places, "0"));
  return neg ? -v : v;
}
const places = (text: string) => (text.split(".")[1] ?? "").length;

type Attrs = { min?: string; max?: string; step?: string; value: string };

/** Why the browser would reject this value, or null when it accepts it. */
function browserRejects(a: Attrs): string | null {
  if (a.value.trim() === "") return null;
  const v = Number(a.value);
  if (!Number.isFinite(v)) return "not a number";
  if (a.min !== undefined && v < Number(a.min)) return `below min ${a.min}`;
  if (a.max !== undefined && v > Number(a.max)) return `above max ${a.max}`;
  if (a.step === undefined || a.step === "any") return null;
  const base = a.min ?? a.value;
  const p = Math.max(places(a.value), places(base), places(a.step));
  return (scaled(a.value, p) - scaled(base, p)) % scaled(a.step, p) === BigInt(0) ? null : `off the step grid (min ${a.min}, step ${a.step})`;
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const fromAttrs = (f: Parameters<typeof numberInputAttrs>[0], value: string): Attrs => {
  const a = numberInputAttrs(f);
  return { min: a.min?.toString(), max: a.max?.toString(), step: String(a.step), value };
};

describe("number inputs the browser accepts", () => {
  it("every calculator's rendered inputs accept their example values, so Calculate runs on the defaults", () => {
    const rejected: string[] = [];
    for (const c of CALCULATORS) {
      const html = renderToStaticMarkup(createElement(ToolRunner, { slug: c.slug }));
      const form = html.match(/<form[^>]*>[\s\S]*?<\/form>/)?.[0] ?? "";
      for (const tag of form.match(/<input[^>]*type="number"[^>]*>/g) ?? []) {
        const why = browserRejects({ min: attr(tag, "min"), max: attr(tag, "max"), step: attr(tag, "step"), value: attr(tag, "value") ?? "" });
        if (why) rejected.push(`${c.slug} ${attr(tag, "id") ?? attr(tag, "aria-label")}=${attr(tag, "value")}: ${why}`);
      }
    }
    expect(rejected).toEqual([]);
  });

  it("every number field, shown or not, accepts its default and the calculator runs on the defaults", () => {
    for (const c of CALCULATORS) {
      for (const f of c.fields.filter((x) => x.kind === "number")) {
        expect(browserRejects(fromAttrs(f, f.default)), `${c.slug}.${f.id}=${f.default}`).toBeNull();
      }
      const raw = Object.fromEntries(c.fields.map((f) => [f.id, f.default]));
      const parsed = parseNumbers(c.fields, raw);
      expect("error" in parsed ? parsed.error : undefined, c.slug).toBeUndefined();
      if (!("error" in parsed)) expect(c.run(parsed.n, raw).error, c.slug).toBeUndefined();
    }
  });

  it("decimal fields accept any decimal in range, and whole-number fields any whole number in range", () => {
    for (const c of CALCULATORS) {
      for (const f of c.fields.filter((x) => x.kind === "number")) {
        const lo = f.min ?? 0;
        const hi = f.max ?? lo + 1000;
        if (f.integer) {
          const whole = String(Math.ceil(lo) + 1 <= hi ? Math.ceil(lo) + 1 : Math.ceil(lo));
          expect(browserRejects(fromAttrs(f, whole)), `${c.slug}.${f.id}=${whole}`).toBeNull();
        } else {
          // A value with three decimals between min and max, such as 0.123 or 12.345.
          const mid = (lo + hi) / 2;
          const value = mid.toFixed(3);
          if (Number(value) >= lo && Number(value) <= hi) expect(browserRejects(fromAttrs(f, value)), `${c.slug}.${f.id}=${value}`).toBeNull();
        }
      }
    }
  });

  it("whole-number fields turn away decimals with the field's name", () => {
    const c = CALCULATORS.find((x) => x.fields.some((f) => f.integer && f.kind === "number" && !f.showIf))!;
    const f = c.fields.find((x) => x.integer && x.kind === "number" && !x.showIf)!;
    const raw = { ...Object.fromEntries(c.fields.map((x) => [x.id, x.default])), [f.id]: "2.5" };
    expect(parseNumbers(c.fields, raw)).toEqual({ error: `${f.label} must be a whole number.` });
  });

  it("the old rule (a step grid starting at an odd min) is what turned the examples away", () => {
    expect(browserRejects({ min: "0.001", max: "0.999", step: "0.01", value: "0.5" })).toMatch(/step grid/);
    expect(browserRejects({ min: "0.001", max: "0.999", step: "any", value: "0.5" })).toBeNull();
  });
});

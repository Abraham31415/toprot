// The study budget appendix (20270316090000): items with a quantity and a unit cost, optionally grouped by category (personnel,
// participant compensation, supplies, transport...), in one currency. Stored in protocol_versions.budget as
// { currency, items: [{ category, item, quantity, unit_cost }], notes }. The protocol document sets it out as a table with each line's
// total, a subtotal for each category and the grand total.

export type BudgetItem = { category?: string; item: string; quantity: number | null; unit_cost: number | null };
export type Budget = { currency?: string; items?: BudgetItem[]; notes?: string };

export const MAX_BUDGET_ITEMS = 100;
export const BUDGET_CATEGORIES = ["Personnel", "Participant compensation", "Supplies and equipment", "Transport", "Data management", "Ethics and administration", "Dissemination", "Contingency"];

const one = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const amount = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1e12 ? Math.round(n * 100) / 100 : null;
};

/** The stored budget as a clean object. With `keepEmpty`, a line still being typed is kept. */
export function cleanBudget(raw: unknown, keepEmpty = false): Budget {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: Budget = {};
  const currency = one(r.currency, 12);
  if (currency) out.currency = currency;
  if (Array.isArray(r.items)) {
    const items: BudgetItem[] = [];
    for (const x of r.items) {
      if (!x || typeof x !== "object" || Array.isArray(x)) continue;
      const o = x as Record<string, unknown>;
      const item = one(o.item, 300), category = one(o.category, 100), quantity = amount(o.quantity), unit_cost = amount(o.unit_cost);
      if (!item && quantity === null && unit_cost === null && !keepEmpty) continue;
      items.push({ ...(category ? { category } : {}), item, quantity, unit_cost });
      if (items.length >= MAX_BUDGET_ITEMS) break;
    }
    if (items.length) out.items = items;
  }
  const notes = typeof r.notes === "string" ? r.notes.replace(/\r\n?/g, "\n").trim().slice(0, 10000) : "";
  if (notes) out.notes = notes;
  return out;
}

/** A line's total: quantity times unit cost, or the unit cost alone when no quantity is given. Null without a unit cost. */
export const lineTotal = (i: BudgetItem): number | null => (i.unit_cost === null ? null : Math.round((i.quantity ?? 1) * i.unit_cost * 100) / 100);

export const budgetTotal = (b: Budget): number => Math.round((b.items ?? []).reduce((n, i) => n + (lineTotal(i) ?? 0), 0) * 100) / 100;

export const money = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

/**
 * The budget as table rows: Item, Quantity, Unit cost, Total. With categories, each category's lines come under its name, in the
 * order the categories first appear, followed by its subtotal; lines with no category come first. The last row is the grand total.
 * `bold` marks the category names, subtotals and the total. Null when no line has a name.
 */
export function budgetRows(b: Budget): { cells: string[]; bold: boolean }[] | null {
  const items = (b.items ?? []).filter((i) => i.item);
  if (!items.length) return null;
  const line = (i: BudgetItem) => ({ cells: [i.item, i.quantity === null ? "" : money(i.quantity), i.unit_cost === null ? "" : money(i.unit_cost), lineTotal(i) === null ? "" : money(lineTotal(i)!)], bold: false });
  const rows: { cells: string[]; bold: boolean }[] = items.filter((i) => !i.category).map(line);
  const cats = [...new Set(items.map((i) => i.category).filter((c): c is string => !!c))];
  for (const c of cats) {
    const these = items.filter((i) => i.category === c);
    rows.push({ cells: [c, "", "", ""], bold: true }, ...these.map(line));
    if (cats.length > 1) rows.push({ cells: [`Subtotal, ${c.toLowerCase()}`, "", "", money(budgetTotal({ items: these }))], bold: true });
  }
  rows.push({ cells: ["Total", "", "", money(budgetTotal({ items }))], bold: true });
  return rows;
}

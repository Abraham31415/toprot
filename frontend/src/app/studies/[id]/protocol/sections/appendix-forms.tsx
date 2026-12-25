"use client";

import { useState, type InputHTMLAttributes } from "react";
import type { ProtocolVersionRow } from "@/lib/protocol/types";
import { BUDGET_CATEGORIES, MAX_BUDGET_ITEMS, budgetTotal, cleanBudget, lineTotal, money, type Budget, type BudgetItem } from "@/lib/protocol/budget";
import { MAX_ACTIVITIES, SUGGESTED_ACTIVITIES, cleanWorkPlan, monthOf, type Activity, type WorkPlan } from "@/lib/protocol/work-plan";
import { MAX_EXTRA_APPENDICES, cleanExtraAppendices, type ExtraAppendix } from "@/lib/protocol/extra-appendices";
import { Hint } from "@/components/ds/hint";
import { SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";
import { Fold } from "./front-matter-form";

const control = "min-w-0 rounded-lg border border-line bg-white px-2 py-2 text-sm text-navy outline-none focus:border-navy/35 disabled:opacity-60";
const linkButton = "self-start text-sm font-medium text-navy/75 hover:text-navy";
const remove = "rounded-lg border border-line px-2.5 py-2 text-navy/65 hover:bg-navy/5";

const num = (v: string): number | null => {
  const n = Number(v.replace(/,/g, ""));
  return v.trim() && Number.isFinite(n) && n >= 0 ? n : null;
};

/** A number box that keeps what is typed ("12." on the way to "12.5") and reports the number it reads as. */
function NumberInput({ value, onChange, ...rest }: { value: number | null; onChange: (n: number | null) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); if (num(text) !== value) setText(value === null ? "" : String(value)); }
  return <input {...rest} inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); onChange(num(e.target.value)); }} />;
}

/**
 * The protocol document's appendices of the researcher's own making (20270316090000): the study budget, the work plan and timeline,
 * and further appendices such as grading scales. Saved together.
 */
export function AppendixForms({ version, studyId, readOnly }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean }) {
  const [budget, setBudget] = useState<Budget>(() => cleanBudget(version.budget, true));
  const [plan, setPlan] = useState<WorkPlan>(() => cleanWorkPlan(version.work_plan, true));
  const [extras, setExtras] = useState<ExtraAppendix[]>(() => cleanExtraAppendices(version.extra_appendices, true));
  const patch = { budget: cleanBudget(budget), work_plan: cleanWorkPlan(plan), extra_appendices: cleanExtraAppendices(extras) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);

  const items = budget.items ?? [];
  const setItem = (i: number, p: Partial<BudgetItem>) => setBudget((b) => ({ ...b, items: (b.items ?? []).map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const activities = plan.activities ?? [];
  const setActivity = (i: number, p: Partial<Activity>) => setPlan((w) => ({ activities: (w.activities ?? []).map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const total = budgetTotal(patch.budget);
  const cur = budget.currency?.trim() || "";
  const firstMonth = monthOf(version.anticipated_start_date);
  const listId = `budget-categories-${version.id}`;

  return (
    <div className="flex flex-col gap-3">
      <Fold title="Study budget" summary={total ? `${cur} ${money(total)}`.trim() : ""}>
        <Hint><p>Each line&apos;s total is its quantity times its unit cost. Lines with a category are grouped under it, with a subtotal when there are several categories. The document shows the budget as a table, with your justification under it.</p></Hint>
        <label className="flex items-center gap-2 text-sm text-navy/85">
          <span className="font-medium">Currency</span>
          <input value={budget.currency ?? ""} disabled={readOnly} placeholder="e.g. UGX" maxLength={12} className={`${control} w-24`} onChange={(e) => setBudget((b) => ({ ...b, currency: e.target.value }))} />
        </label>
        <datalist id={listId}>{BUDGET_CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
        {items.map((it, i) => {
          const t = lineTotal(it);
          return (
            <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-2">
              <div className="flex gap-2">
                <input value={it.item} disabled={readOnly} aria-label={`Budget line ${i + 1} item`} placeholder="Item, e.g. Participant transport refund" className={`${control} flex-1`}
                  onChange={(e) => setItem(i, { item: e.target.value })} />
                {!readOnly && <button type="button" aria-label={`Remove budget line ${i + 1}`} className={remove} onClick={() => setBudget((b) => ({ ...b, items: (b.items ?? []).filter((_, j) => j !== i) }))}>×</button>}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <input value={it.category ?? ""} list={listId} disabled={readOnly} aria-label={`Budget line ${i + 1} category`} placeholder="Category (optional)" className={`${control} col-span-2 sm:col-span-1`}
                  onChange={(e) => setItem(i, { category: e.target.value })} />
                <NumberInput value={it.quantity} disabled={readOnly} aria-label={`Budget line ${i + 1} quantity`} placeholder="Quantity" className={control}
                  onChange={(n) => setItem(i, { quantity: n })} />
                <NumberInput value={it.unit_cost} disabled={readOnly} aria-label={`Budget line ${i + 1} unit cost`} placeholder="Unit cost" className={control}
                  onChange={(n) => setItem(i, { unit_cost: n })} />
                <span className="col-span-2 self-center text-right text-sm tabular-nums text-navy/75 sm:col-span-1">{t !== null ? money(t) : ""}</span>
              </div>
            </div>
          );
        })}
        {!readOnly && items.length < MAX_BUDGET_ITEMS && (
          <button type="button" className={linkButton} onClick={() => setBudget((b) => ({ ...b, items: [...(b.items ?? []), { item: "", quantity: null, unit_cost: null }] }))}>+ Add budget line</button>
        )}
        {total > 0 && <p className="text-right text-sm font-semibold tabular-nums text-navy">Total {cur} {money(total)}</p>}
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium text-navy/85">Budget justification</span>
          <textarea value={budget.notes ?? ""} disabled={readOnly} rows={3} placeholder="Why each main cost is needed, and who funds the study" className={`${control} resize-y px-3`}
            onChange={(e) => setBudget((b) => ({ ...b, notes: e.target.value }))} />
        </label>
      </Fold>

      <Fold title="Work plan and timeline" summary={patch.work_plan.activities?.length ? `${patch.work_plan.activities.length} activities` : ""}>
        <Hint><p>Give each activity the month it starts and ends. The document shows a chart with a column for each month, or a list of dates for a plan longer than 18 months.</p></Hint>
        {activities.map((a, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-2">
            <div className="flex gap-2">
              <input value={a.activity} list={`${listId}-acts`} disabled={readOnly} aria-label={`Activity ${i + 1}`} placeholder="Activity, e.g. Data collection" className={`${control} flex-1`}
                onChange={(e) => setActivity(i, { activity: e.target.value })} />
              {!readOnly && <button type="button" aria-label={`Remove activity ${i + 1}`} className={remove} onClick={() => setPlan((w) => ({ activities: (w.activities ?? []).filter((_, j) => j !== i) }))}>×</button>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-xs text-navy/70">Starts
                <input type="month" value={a.start} disabled={readOnly} className={control} onChange={(e) => setActivity(i, { start: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1 text-xs text-navy/70">Ends
                <input type="month" value={a.end} disabled={readOnly} className={control} onChange={(e) => setActivity(i, { end: e.target.value })} />
              </label>
            </div>
          </div>
        ))}
        <datalist id={`${listId}-acts`}>{SUGGESTED_ACTIVITIES.map((a) => <option key={a} value={a} />)}</datalist>
        {!readOnly && activities.length < MAX_ACTIVITIES && (
          <button type="button" className={linkButton}
            onClick={() => setPlan((w) => {
              const prev = (w.activities ?? []).at(-1);
              const start = prev?.end || firstMonth;
              return { activities: [...(w.activities ?? []), { activity: "", start, end: start }] };
            })}>+ Add activity</button>
        )}
      </Fold>

      <Fold title="Further appendices" summary={patch.extra_appendices.length ? `${patch.extra_appendices.length}` : ""}>
        <Hint><p>For example a grading scale or classification your study uses. Each comes after the standard appendices, under its own heading. Add a picture of a scale under its heading in Writing.</p></Hint>
        {extras.map((x, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-lg border border-line p-2">
            <div className="flex gap-2">
              <input value={x.title} disabled={readOnly} aria-label={`Appendix ${i + 1} title`} placeholder="Title, e.g. LOCS III grading" className={`${control} flex-1`}
                onChange={(e) => setExtras((l) => l.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)))} />
              {!readOnly && <button type="button" aria-label={`Remove appendix ${i + 1}`} className={remove} onClick={() => setExtras((l) => l.filter((_, j) => j !== i))}>×</button>}
            </div>
            <textarea value={x.text} disabled={readOnly} rows={3} aria-label={`Appendix ${i + 1} text`} placeholder="Its text" className={`${control} resize-y`}
              onChange={(e) => setExtras((l) => l.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))} />
          </div>
        ))}
        {!readOnly && extras.length < MAX_EXTRA_APPENDICES && (
          <button type="button" className={linkButton} onClick={() => setExtras((l) => [...l, { title: "", text: "" }])}>+ Add appendix</button>
        )}
      </Fold>

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

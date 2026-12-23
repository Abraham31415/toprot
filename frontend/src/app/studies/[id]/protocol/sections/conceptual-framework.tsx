"use client";

import { useParams } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { Hint } from "@/components/ds/hint";
import type { ProtocolVersionRow, VariableRow } from "@/lib/protocol/types";
import {
  BOX_H, BOX_W, GROUPS, arrowLine, canvasSize, cleanFramework, draftFromVariables, groupedLayout, isGrouped, labelLines,
  moveItem, nextSpot, removeBox, resolveOverlaps, tidyLayout, toggleArrow, variablesNotPlaced, withVariableNames,
  type Framework, type FrameworkBox, type FrameworkGroup, type FrameworkVariable,
} from "@/lib/protocol/framework";
import { frameworkPng } from "@/lib/protocol/framework-image";
import { SaveBar } from "./form-controls";
import { useProtocolLive } from "../protocol-context";
import { AiButton, AiError, AiLabel, AiModeSwitch } from "@/components/ai";
import type { AiMode } from "@/lib/ai/modes";
import { checkFramework, suggestFramework, type FrameworkCheckResult, type FrameworkSuggestResult } from "@/lib/protocol/framework-ai";
import { useSectionSave } from "./use-section-save";

const control = "min-w-0 rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-navy outline-none focus:border-navy/35";
const link = "font-medium text-cobalt hover:underline disabled:text-navy/40 disabled:no-underline";
const GROUP_NAME: Record<FrameworkGroup, string> = { independent: "Independent", confounder: "Confounder", dependent: "Dependent" };
const newId = () => `b_${Math.random().toString(36).slice(2, 10)}`;

/**
 * The conceptual framework builder (reorganisation plan, PR 13). Drafted from the variables' roles, with related variables sharing
 * one box; boxes are dragged to move them, or on a phone tapped: in Link mode, tap two boxes to join them with an arrow (tap the pair
 * again to remove it). In Move mode a tapped box can be renamed, and its variables moved to another box. Saved on its own.
 */
export function ConceptualFramework({ version, studyId, readOnly, variables }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean; variables: VariableRow[] }) {
  const [raw, setFw] = useState<Framework>(() => cleanFramework(version.conceptual_framework));
  const roleVars = useMemo(() => variables.map((v) => ({ variable_slug: v.variable_slug, variable_name: v.variable_name, role: v.role })), [variables]);
  // A box for a variable always shows the variable's current name, so renaming it in the Variables list renames the box.
  const fw = useMemo(() => withVariableNames(raw, roleVars), [raw, roleVars]);
  const patch = { conceptual_framework: cleanFramework(fw) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const [mode, setMode] = useState<"move" | "link">("move");
  const [selected, setSelected] = useState<string | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [freeLabel, setFreeLabel] = useState("");
  const [freeGroup, setFreeGroup] = useState<FrameworkGroup>("independent");
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean; sx: number; sy: number } | null>(null);
  const missing = variablesNotPlaced(fw, roleVars);
  const sel = fw.boxes.find((b) => b.id === selected) ?? null;
  const size = canvasSize(fw);
  const others = sel ? fw.boxes.filter((b) => b.id !== sel.id) : [];

  const toCanvas = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * size.width, y: ((e.clientY - r.top) / r.height) * size.height };
  };
  const tap = (id: string) => {
    if (mode === "link") {
      if (!linkFrom) { setLinkFrom(id); return; }
      if (linkFrom !== id) setFw((f) => toggleArrow(f, linkFrom, id));
      setLinkFrom(null);
      return;
    }
    setSelected((s) => (s === id ? null : id));
  };
  const onBoxDown = (e: React.PointerEvent, b: FrameworkBox) => {
    if (readOnly) return;
    e.stopPropagation();
    const p = toCanvas(e);
    drag.current = { id: b.id, dx: p.x - b.x, dy: p.y - b.y, moved: false, sx: p.x, sy: p.y };
    svg.current?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || mode !== "move") return;
    const p = toCanvas(e);
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 6) return;
    d.moved = true;
    const x = Math.round(Math.min(size.width - BOX_W, Math.max(0, p.x - d.dx)));
    // Dragging below the bottom edge makes the canvas taller, a little at a time.
    const y = Math.round(Math.max(0, Math.min(size.height + 40, p.y - d.dy)));
    setFw((f) => ({ ...f, boxes: f.boxes.map((b) => (b.id === d.id ? { ...b, x, y } : b)) }));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) tap(d.id);
    // A box dropped on another pushes the other down, so no two overlap.
    else if (d) setFw((f) => resolveOverlaps(f, d.id));
  };
  const addVariable = (slug: string) => {
    const v = roleVars.find((x) => x.variable_slug === slug);
    if (!v) return;
    const group = ({ exposure: "independent", covariate: "confounder", outcome: "dependent" } as Record<string, FrameworkGroup>)[v.role];
    setFw((f) => resolveOverlaps({ ...f, boxes: [...f.boxes, { id: newId(), variable: slug, label: v.variable_name.trim().slice(0, 80), group, ...nextSpot(f, group) }] }));
  };
  const addFree = () => {
    const label = freeLabel.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!label) return;
    setFw((f) => resolveOverlaps({ ...f, boxes: [...f.boxes, { id: newId(), label, group: freeGroup, ...nextSpot(f, freeGroup) }] }));
    setFreeLabel("");
  };
  const download = async () => {
    const blob = await frameworkPng(fw);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "conceptual-framework.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const move = (fromBox: string, index: number | null, to: string) => {
    if (!to) return;
    setFw((f) => moveItem(f, fromBox, index, to === "__own" ? null : to));
    // The box may be gone (its last variable moved out) or turned into a grouped box: select where the variable went.
    setSelected(to === "__own" ? null : to);
  };
  const titleXs = GROUPS.filter((g) => fw.boxes.some((b) => b.group === g)).map((g) => ({ g, x: Math.min(...fw.boxes.filter((b) => b.group === g).map((b) => b.x)) + BOX_W / 2 }));

  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-line pt-4">
      <div>
        <h3 className="text-base font-semibold text-navy">Conceptual framework</h3>
        <Hint className="mt-1">
          <p>Draft it from your variables&apos; roles: exposures become independent variables, covariates confounders, and outcomes the dependent variable. Related variables share one box, such as sociodemographic factors or comorbidities, with one arrow from each box to the outcomes.</p>
          <p>Drag a box to move it. On a phone, choose Link, then tap two boxes to join them; tap the same two again to remove the arrow. Tap a box in Move to rename it, move a variable to another box, or remove it.</p>
        </Hint>
      </div>

      {!readOnly && roleVars.some((v) => v.role === "exposure" || v.role === "covariate" || v.role === "outcome") && (
        <FrameworkAi fw={fw} variables={roleVars} onUse={(next) => { setFw(next); setSelected(null); setLinkFrom(null); }} />
      )}

      {!readOnly && fw.boxes.length === 0 && (
        <button type="button" disabled={!missing.length} onClick={() => setFw(draftFromVariables(roleVars, fw.titles))}
          className="self-start rounded-lg bg-cobalt px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          Draft from my variables
        </button>
      )}
      {!readOnly && fw.boxes.length === 0 && !missing.length && <p className="text-xs text-navy/60">Give your variables roles (exposure, covariate or outcome) first.</p>}

      {fw.boxes.length > 0 && (
        <>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Builder mode">
              {(["move", "link"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setLinkFrom(null); setSelected(null); }}
                  className={`rounded-md px-2.5 py-1 ${mode === m ? "bg-soft font-medium text-cobalt" : "text-navy hover:bg-soft/50"}`}>{m === "move" ? "Move" : "Link"}</button>
              ))}
              {mode === "link" && <span className="text-xs text-navy/60">{linkFrom ? "Now tap the box it points to." : "Tap the box the arrow starts from."}</span>}
            </div>
          )}
          <div className="w-full min-w-0">
          <svg ref={svg} viewBox={`0 0 ${size.width} ${size.height}`} width="100%" className="block h-auto w-full max-w-full touch-none select-none rounded-lg border border-line bg-white"
            onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }} role="img" aria-label="Conceptual framework diagram">
            <defs>
              <marker id="cf-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" className="fill-navy" /></marker>
            </defs>
            {titleXs.map(({ g, x }) => <text key={g} x={x} y={30} textAnchor="middle" className="fill-navy text-[15px] font-semibold">{fw.titles[g]}</text>)}
            {fw.arrows.map((a, i) => { const l = arrowLine(fw, a); return l && <line key={i} {...l} className="stroke-navy" strokeWidth={1.6} markerEnd="url(#cf-arrow)" />; })}
            {fw.boxes.map((b) => {
              const active = b.id === selected || b.id === linkFrom;
              const frame = active ? "fill-soft stroke-cobalt" : "fill-white stroke-navy";
              if (isGrouped(b)) {
                const l = groupedLayout(b);
                return (
                  <g key={b.id} onPointerDown={(e) => onBoxDown(e, b)} className={readOnly ? "" : "cursor-pointer"}>
                    <rect x={b.x} y={b.y} width={BOX_W} height={l.height} rx={6} className={frame} strokeWidth={active ? 2.5 : 1.4} />
                    <text x={l.head.x} y={l.head.y} textAnchor="middle" dominantBaseline="middle" className="fill-navy text-[13px] font-semibold">{l.head.text}</text>
                    <line x1={b.x + 8} y1={l.rule} x2={b.x + BOX_W - 8} y2={l.rule} className="stroke-navy/40" strokeWidth={0.8} />
                    {l.rows.map((r, i) => <text key={i} x={r.x} y={r.y} dominantBaseline="middle" className="fill-navy text-[12px]">{r.text}</text>)}
                  </g>
                );
              }
              const lines = labelLines(b.label);
              return (
                <g key={b.id} onPointerDown={(e) => onBoxDown(e, b)} className={readOnly ? "" : "cursor-pointer"}>
                  <rect x={b.x} y={b.y} width={BOX_W} height={BOX_H} rx={6} className={frame} strokeWidth={active ? 2.5 : 1.4} />
                  {lines.map((t, i) => <text key={i} x={b.x + BOX_W / 2} y={b.y + BOX_H / 2 - (lines.length - 1) * 8 + i * 16} textAnchor="middle" dominantBaseline="middle" className="fill-navy text-[13px]">{t}</text>)}
                </g>
              );
            })}
          </svg>
          </div>
        </>
      )}

      {!readOnly && sel && mode === "move" && (
        <div className="flex flex-col gap-2 rounded-lg border border-line p-2.5 text-sm" role="group" aria-label="Selected box">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-xs text-navy/75">
              {isGrouped(sel) ? "Box heading" : sel.variable ? "Variable (rename it in the list above)" : "Box text"}
              <input value={sel.label} readOnly={!isGrouped(sel) && !!sel.variable}
                onChange={(e) => setFw((f) => ({ ...f, boxes: f.boxes.map((b) => (b.id === sel.id ? { ...b, label: e.target.value.slice(0, 80) } : b)) }))} className={control} />
            </label>
            <select value={sel.group} aria-label="Group" className={control}
              onChange={(e) => setFw((f) => resolveOverlaps({ ...f, boxes: f.boxes.map((b) => (b.id === sel.id ? { ...b, group: e.target.value as FrameworkGroup, ...nextSpot({ ...f, boxes: f.boxes.filter((x) => x.id !== sel.id) }, e.target.value as FrameworkGroup) } : b)) }, sel.id))}>
              {GROUPS.map((g) => <option key={g} value={g}>{GROUP_NAME[g]}</option>)}
            </select>
            <button type="button" className={`${link} pb-2 text-red-700`} onClick={() => { setFw((f) => removeBox(f, sel.id)); setSelected(null); }}>Remove</button>
          </div>
          {isGrouped(sel) ? (
            <ul className="flex flex-col gap-1.5" aria-label="Variables in this box">
              {sel.items!.map((it, i) => (
                <li key={`${it.variable ?? it.label}-${i}`} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 basis-32 text-navy">{it.label}</span>
                  <select value="" aria-label={`Move ${it.label} to`} className={`${control} text-xs`} onChange={(e) => move(sel.id, i, e.target.value)}>
                    <option value="">Move to…</option>
                    {others.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                    <option value="__own">A box of its own</option>
                  </select>
                </li>
              ))}
            </ul>
          ) : others.length > 0 && (
            <label className="flex flex-wrap items-center gap-2 text-xs text-navy/75">
              Put it in the same box as
              <select value="" aria-label="Put it in the same box as" className={`${control} text-xs`} onChange={(e) => move(sel.id, null, e.target.value)}>
                <option value="">Choose a box…</option>
                {others.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {!readOnly && fw.boxes.length > 0 && (
        <div className="flex flex-col gap-2 text-xs">
          {missing.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-navy/60">Add:</span>
              {missing.map((v) => <button key={v.variable_slug} type="button" onClick={() => addVariable(v.variable_slug)} className="rounded-full border border-line px-2 py-0.5 text-navy hover:border-cobalt">{v.variable_name}</button>)}
            </div>
          )}
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); addFree(); }}>
            <input value={freeLabel} onChange={(e) => setFreeLabel(e.target.value)} placeholder="Another box" aria-label="Text for a new box" className={`${control} w-full sm:w-auto sm:flex-1`} />
            <select value={freeGroup} onChange={(e) => setFreeGroup(e.target.value as FrameworkGroup)} aria-label="Group for the new box" className={control}>
              {GROUPS.map((g) => <option key={g} value={g}>{GROUP_NAME[g]}</option>)}
            </select>
            <button type="submit" disabled={!freeLabel.trim()} className={link}>Add box</button>
          </form>
          <details>
            <summary className="cursor-pointer text-navy/70">Group titles</summary>
            <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {GROUPS.map((g) => (
                <input key={g} value={fw.titles[g]} aria-label={`${GROUP_NAME[g]} group title`} className={control}
                  onChange={(e) => setFw((f) => ({ ...f, titles: { ...f.titles, [g]: e.target.value.slice(0, 80) } }))} />
              ))}
            </div>
          </details>
          <div className="flex flex-wrap gap-4">
            <button type="button" className={link} onClick={() => void download()}>Download as an image</button>
            <button type="button" className={link} onClick={() => setFw((f) => tidyLayout(f))}>Tidy the layout</button>
            <button type="button" className={link} onClick={() => { setFw(draftFromVariables(roleVars, fw.titles)); setSelected(null); }}>Start again from my variables</button>
          </div>
        </div>
      )}

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

/** AI help: a suggested framework to use or ignore, and a check of the framework as drawn. Standard or Deep. */
function FrameworkAi({ fw, variables, onUse }: { fw: Framework; variables: { variable_slug: string; variable_name: string; role: FrameworkVariable["role"] }[]; onUse: (f: Framework) => void }) {
  const routeStudyId = useParams<{ id: string }>()?.id ?? null;
  const { snapshot } = useProtocolLive();
  const [mode, setMode] = useState<AiMode>("standard");
  const [which, setWhich] = useState<"suggest" | "check" | null>(null);
  const [pending, start] = useTransition();
  const [suggestion, setSuggestion] = useState<FrameworkSuggestResult | null>(null);
  const [check, setCheck] = useState<FrameworkCheckResult | null>(null);
  const [before, setBefore] = useState<Framework | null>(null);
  const busy = (w: "suggest" | "check") => pending && which === w;
  const runSuggest = () => { setWhich("suggest"); setCheck(null); start(async () => setSuggestion(await suggestFramework(snapshot, variables, fw.titles, crypto.randomUUID(), mode, routeStudyId))); };
  const runCheck = () => { setWhich("check"); setSuggestion(null); start(async () => setCheck(await checkFramework(snapshot, fw, variables, crypto.randomUUID(), mode, routeStudyId))); };
  const s = suggestion?.framework ? suggestion : null;
  const name = (f: Framework, id: string) => f.boxes.find((b) => b.id === id)?.label ?? "";
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <AiButton label={fw.boxes.length ? "Suggest a framework" : "Suggest with AI"} busyLabel="Suggesting..." busy={busy("suggest")} disabled={pending} onClick={runSuggest} />
        {fw.boxes.length > 0 && <AiButton label="Check" busyLabel="Checking..." busy={busy("check")} disabled={pending} onClick={runCheck} />}
        <AiModeSwitch value={mode} onChange={setMode} disabled={pending} />
      </div>
      {before && (
        <p className="text-xs text-navy/70">
          AI framework in use. <button type="button" className={link} onClick={() => { onUse(before); setBefore(null); }}>Undo</button>
        </p>
      )}
      {suggestion?.error && <AiError message={suggestion.error} />}
      {s && (
        <div className="rounded-lg border border-cobalt/25 bg-soft/40 p-3" role="region" aria-label="Suggested framework">
          <AiLabel note="A suggestion from AI using your objectives, design and variables. Nothing changes until you use it, and you can edit it after." />
          <ul className="mt-2 flex flex-col gap-1.5">
            {GROUPS.map((g) => s.framework.boxes.filter((b) => b.group === g).map((b) => (
              <li key={b.id} className="rounded-md border border-line bg-white px-2.5 py-1.5">
                <span className="text-xs font-medium text-cobalt-dark">{GROUP_NAME[g]}</span>{" "}
                <span className="font-medium text-navy">{b.label}</span>
                {b.items && <span className="text-navy/75">: {b.items.map((i) => i.label).join(", ")}</span>}
              </li>
            )))}
          </ul>
          {s.framework.arrows.length > 0 && (
            <p className="mt-2 text-xs text-navy/75">Arrows: {s.framework.arrows.map((a) => `${name(s.framework, a.from)} → ${name(s.framework, a.to)}`).join("; ")}.</p>
          )}
          {s.notes.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs text-navy/75">{s.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {s.unplaced.length > 0 && <p className="mt-2 text-xs text-navy/65">Left out: {s.unplaced.join(", ")}. You can add them after.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="rounded-lg bg-cobalt px-3 py-1.5 text-xs font-medium text-white hover:bg-cobalt-dark"
              onClick={() => { setBefore(fw.boxes.length ? fw : null); onUse(s.framework); setSuggestion(null); }}>
              {fw.boxes.length ? "Use this instead of mine" : "Use this framework"}
            </button>
            <button type="button" className="text-xs text-navy/65 hover:text-navy" onClick={() => setSuggestion(null)}>Dismiss</button>
          </div>
        </div>
      )}
      {check?.error && <AiError message={check.error} />}
      {check?.items && (
        <div className="rounded-lg border border-line p-3" role="region" aria-label="Framework check">
          <div className="flex items-start justify-between gap-3">
            <AiLabel note="AI findings to weigh, not a verdict. You decide what to change." />
            <button type="button" className="shrink-0 text-xs text-navy/65 hover:text-navy" onClick={() => setCheck(null)}>Dismiss</button>
          </div>
          {check.items.length === 0
            ? <p className="mt-2 text-navy/75">No specific problems found.</p>
            : <ul className="mt-2 flex flex-col gap-2">{check.items.map((it, i) => (
              <li key={i} className="rounded-md border border-line bg-white p-2.5"><p className="text-navy">{it.issue}</p>{it.fix && <p className="mt-1 text-xs text-navy/70">{it.fix}</p>}</li>
            ))}</ul>}
        </div>
      )}
    </div>
  );
}

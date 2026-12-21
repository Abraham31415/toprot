"use client";

import { useMemo, useRef, useState } from "react";
import { Hint } from "@/components/ds/hint";
import type { ProtocolVersionRow, VariableRow } from "@/lib/protocol/types";
import {
  BOX_H, BOX_W, CANVAS, GROUPS, arrowLine, cleanFramework, draftFromVariables, frameworkSvg, labelLines, nextSpot, removeBox, toggleArrow,
  variablesNotPlaced, withVariableNames, type Framework, type FrameworkBox, type FrameworkGroup,
} from "@/lib/protocol/framework";
import { SaveBar } from "./form-controls";
import { useSectionSave } from "./use-section-save";

const control = "min-w-0 rounded-lg border border-line bg-white px-2 py-1.5 text-sm text-navy outline-none focus:border-navy/35";
const link = "font-medium text-cobalt hover:underline disabled:text-navy/40 disabled:no-underline";
const GROUP_NAME: Record<FrameworkGroup, string> = { independent: "Independent", confounder: "Confounder", dependent: "Dependent" };
const newId = () => `b_${Math.random().toString(36).slice(2, 10)}`;

/**
 * The conceptual framework builder (reorganisation plan, PR 13). Drafted from the variables' roles; boxes are dragged to move them,
 * or on a phone tapped: in Link mode, tap two boxes to join them with an arrow (tap the pair again to remove it). Saved on its own.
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

  const toCanvas = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * CANVAS.width, y: ((e.clientY - r.top) / r.height) * CANVAS.height };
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
    const x = Math.round(Math.min(CANVAS.width - BOX_W, Math.max(0, p.x - d.dx)));
    const y = Math.round(Math.min(CANVAS.height - BOX_H, Math.max(0, p.y - d.dy)));
    setFw((f) => ({ ...f, boxes: f.boxes.map((b) => (b.id === d.id ? { ...b, x, y } : b)) }));
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved) tap(d.id);
  };
  const addVariable = (slug: string) => {
    const v = roleVars.find((x) => x.variable_slug === slug);
    if (!v) return;
    const group = ({ exposure: "independent", covariate: "confounder", outcome: "dependent" } as Record<string, FrameworkGroup>)[v.role];
    setFw((f) => ({ ...f, boxes: [...f.boxes, { id: newId(), variable: slug, label: v.variable_name.trim().slice(0, 80), group, ...nextSpot(f, group) }] }));
  };
  const addFree = () => {
    const label = freeLabel.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!label) return;
    setFw((f) => ({ ...f, boxes: [...f.boxes, { id: newId(), label, group: freeGroup, ...nextSpot(f, freeGroup) }] }));
    setFreeLabel("");
  };
  const download = () => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = CANVAS.width * 2; c.height = CANVAS.height * 2;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      const a = document.createElement("a");
      a.href = c.toDataURL("image/png");
      a.download = "conceptual-framework.png";
      a.click();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(frameworkSvg(fw))}`;
  };

  const titleXs = GROUPS.filter((g) => fw.boxes.some((b) => b.group === g)).map((g) => ({ g, x: Math.min(...fw.boxes.filter((b) => b.group === g).map((b) => b.x)) + BOX_W / 2 }));

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <div>
        <h3 className="text-base font-semibold text-navy">Conceptual framework</h3>
        <Hint className="mt-1">
          <p>Draft it from your variables&apos; roles: exposures become independent variables, covariates confounders, and outcomes the dependent variable, with arrows to the outcome.</p>
          <p>Drag a box to move it. On a phone, choose Link, then tap two boxes to join them; tap the same two again to remove the arrow. Tap a box in Move to rename, regroup or remove it.</p>
        </Hint>
      </div>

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
          <svg ref={svg} viewBox={`0 0 ${CANVAS.width} ${CANVAS.height}`} className="w-full touch-none select-none rounded-lg border border-line bg-white"
            onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }} role="img" aria-label="Conceptual framework diagram">
            <defs>
              <marker id="cf-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" className="fill-navy" /></marker>
            </defs>
            {titleXs.map(({ g, x }) => <text key={g} x={x} y={30} textAnchor="middle" className="fill-navy text-[15px] font-semibold">{fw.titles[g]}</text>)}
            {fw.arrows.map((a, i) => { const l = arrowLine(fw, a); return l && <line key={i} {...l} className="stroke-navy" strokeWidth={1.6} markerEnd="url(#cf-arrow)" />; })}
            {fw.boxes.map((b) => {
              const lines = labelLines(b.label);
              const active = b.id === selected || b.id === linkFrom;
              return (
                <g key={b.id} onPointerDown={(e) => onBoxDown(e, b)} className={readOnly ? "" : "cursor-pointer"}>
                  <rect x={b.x} y={b.y} width={BOX_W} height={BOX_H} rx={6} className={active ? "fill-soft stroke-cobalt" : "fill-white stroke-navy"} strokeWidth={active ? 2.5 : 1.4} />
                  {lines.map((t, i) => <text key={i} x={b.x + BOX_W / 2} y={b.y + BOX_H / 2 - (lines.length - 1) * 8 + i * 16} textAnchor="middle" dominantBaseline="middle" className="fill-navy text-[13px]">{t}</text>)}
                </g>
              );
            })}
          </svg>
        </>
      )}

      {!readOnly && sel && mode === "move" && (
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-navy/75">{sel.variable ? "Variable (rename it in the list above)" : "Box text"}
            <input value={sel.label} readOnly={!!sel.variable} onChange={(e) => setFw((f) => ({ ...f, boxes: f.boxes.map((b) => (b.id === sel.id ? { ...b, label: e.target.value.slice(0, 80) } : b)) }))} className={control} />
          </label>
          <select value={sel.group} aria-label="Group" className={control}
            onChange={(e) => setFw((f) => ({ ...f, boxes: f.boxes.map((b) => (b.id === sel.id ? { ...b, group: e.target.value as FrameworkGroup } : b)) }))}>
            {GROUPS.map((g) => <option key={g} value={g}>{GROUP_NAME[g]}</option>)}
          </select>
          <button type="button" className={`${link} pb-2 text-red-700`} onClick={() => { setFw((f) => removeBox(f, sel.id)); setSelected(null); }}>Remove</button>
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
            <input value={freeLabel} onChange={(e) => setFreeLabel(e.target.value)} placeholder="Another box, such as a group of factors" aria-label="Text for a new box" className={`${control} flex-1`} />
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
            <button type="button" className={link} onClick={download}>Download as an image</button>
            <button type="button" className={link} onClick={() => { setFw(draftFromVariables(roleVars, fw.titles)); setSelected(null); }}>Start again from my variables</button>
          </div>
        </div>
      )}

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

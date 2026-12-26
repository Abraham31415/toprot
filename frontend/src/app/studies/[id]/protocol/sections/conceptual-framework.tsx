"use client";

import { useParams } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { Hint } from "@/components/ds/hint";
import type { ProtocolVersionRow, VariableRow } from "@/lib/protocol/types";
import {
  BOX_W, GROUPS, MAX_NOTE, arrowLine, arrowNote, boxLayout, canvasSize, cleanFramework, draftFromVariables, isGrouped,
  moveItem, nextSpot, placeVariable, removeBox, removeGone, resolveOverlaps, tidyLayout, titlePlaces, toggleArrow, updateArrow,
  variablesGone, variablesNotPlaced, withVariableNames, type Framework, type FrameworkBox, type FrameworkGroup, type FrameworkVariable,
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
const GROUP_NAME: Record<FrameworkGroup, string> = { independent: "Independent", confounder: "Confounder", dependent: "Dependent", consequence: "Consequence (not measured)" };
const newId = () => `b_${Math.random().toString(36).slice(2, 10)}`;
const ZOOMS = [0.6, 0.8, 1, 1.2, 1.5];

/**
 * The conceptual framework builder (reorganisation plan, PR 13). Drafted from the variables' groups and roles the usual way: one box
 * per group on the left, the outcome on the right, one arrow per group. Boxes are dragged to move them, or on a phone tapped: in Link
 * mode, tap two boxes to join them with an arrow (tap the pair again to remove it). In Move mode a tapped box can be renamed, given
 * lines, and its variables moved to another box. Arrows take a note (an effect modifier) and a dashed line. Full screen with zoom
 * for phones. Saved on its own.
 */
export function ConceptualFramework({ version, studyId, readOnly, variables }: { version: ProtocolVersionRow; studyId: string; readOnly: boolean; variables: VariableRow[] }) {
  const [raw, setFw] = useState<Framework>(() => cleanFramework(version.conceptual_framework));
  const roleVars = useMemo<FrameworkVariable[]>(() => variables.map((v) => ({
    variable_slug: v.variable_slug, variable_name: v.variable_name, role: v.role, variable_group: v.variable_group ?? null, objective_refs: v.objective_refs ?? null,
  })), [variables]);
  // A box for a variable always shows the variable's current name and confounder mark, so editing the Variables list carries through.
  const fw = useMemo(() => withVariableNames(raw, roleVars), [raw, roleVars]);
  const patch = { conceptual_framework: cleanFramework(fw) };
  const { save, pending, savedAt, error, dirty } = useSectionSave(version.id, studyId, readOnly ? null : patch, version);
  const [mode, setMode] = useState<"move" | "link">("move");
  const [selected, setSelected] = useState<string | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [freeLabel, setFreeLabel] = useState("");
  const [freeGroup, setFreeGroup] = useState<FrameworkGroup>("independent");
  const [line, setLine] = useState("");
  const [undo, setUndo] = useState<{ fw: Framework; what: string } | null>(null);
  const [full, setFull] = useState(false);
  const [zoom, setZoom] = useState(1);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean; sx: number; sy: number } | null>(null);
  const missing = variablesNotPlaced(fw, roleVars);
  const gone = variablesGone(fw, roleVars);
  const sel = fw.boxes.find((b) => b.id === selected) ?? null;
  const size = canvasSize(fw);
  const others = sel ? fw.boxes.filter((b) => b.id !== sel.id) : [];
  const name = (id: string) => fw.boxes.find((b) => b.id === id)?.label ?? "";

  /** A change that replaces the whole framework, kept so it can be undone. */
  const replace = (next: Framework, what: string) => { setUndo({ fw, what }); setFw(next); setSelected(null); setLinkFrom(null); };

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
    setLine("");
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
    if (v) setFw((f) => placeVariable(f, v));
  };
  const addFree = () => {
    const label = freeLabel.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!label) return;
    setFw((f) => {
      const id = newId();
      const out = f.boxes.find((b) => b.group === "dependent");
      // A consequence follows from the outcome, so it gets its arrow from the outcome box.
      const arrows = freeGroup === "consequence" && out ? [...f.arrows, { from: out.id, to: id, dashed: true }] : f.arrows;
      const next = { ...f, boxes: [...f.boxes, { id, label, group: freeGroup, ...nextSpot(f, freeGroup) }], arrows };
      // The first consequence moves the outcome to the middle and takes the right-hand column, so the layout is drawn again.
      return freeGroup === "consequence" && !f.boxes.some((b) => b.group === "consequence") ? tidyLayout(next) : resolveOverlaps(next, id);
    });
    setFreeLabel("");
  };
  /** Adds a line of text to a box of its own words: a plain box becomes a heading with lines under it. */
  const addLine = (id: string) => {
    const text = line.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!text) return;
    setFw((f) => resolveOverlaps({ ...f, boxes: f.boxes.map((b) => (b.id !== id ? b : { ...b, items: [...(b.items ?? []), { label: text }].slice(0, 20) })) }, id));
    setLine("");
  };
  const removeLine = (id: string, index: number) =>
    setFw((f) => ({ ...f, boxes: f.boxes.map((b) => {
      if (b.id !== id || !b.items) return b;
      const items = b.items.filter((_, i) => i !== index);
      return items.length ? { ...b, items } : (({ items: _i, ...rest }) => { void _i; return rest; })(b);
    }) }));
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

  const diagram = (
    <svg ref={svg} viewBox={`0 0 ${size.width} ${size.height}`} width={full ? size.width * zoom : "100%"}
      className={`block select-none rounded-lg border border-line bg-white ${full ? "max-w-none" : "h-auto w-full max-w-full"}`}
      style={full ? { height: size.height * zoom } : undefined}
      onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }} role="img" aria-label="Conceptual framework diagram">
      <defs>
        <marker id="cf-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" className="fill-navy" /></marker>
      </defs>
      {titlePlaces(fw).map((t) => <text key={t.group} x={t.x} y={t.y} textAnchor="middle" className="fill-navy text-[15px] font-semibold">{fw.titles[t.group]}</text>)}
      {fw.arrows.map((a) => {
        const l = arrowLine(fw, a);
        if (!l) return null;
        const n = arrowNote(fw, a);
        return (
          <g key={`${a.from}>${a.to}`}>
            <line {...l} className="stroke-navy" strokeWidth={1.6} strokeDasharray={a.dashed ? "6 4" : undefined} markerEnd="url(#cf-arrow)" />
            {n && <><rect x={n.x - n.w / 2} y={n.y - 9} width={n.w} height={18} rx={3} className="fill-white" /><text x={n.x} y={n.y} textAnchor="middle" dominantBaseline="middle" className="fill-navy text-[11px] italic">{n.text}</text></>}
          </g>
        );
      })}
      {fw.boxes.map((b) => {
        const active = b.id === selected || b.id === linkFrom;
        const l = boxLayout(b);
        return (
          // Only a box stops the page from scrolling under a finger, so it can be dragged; the space around it scrolls as usual.
          <g key={b.id} onPointerDown={(e) => onBoxDown(e, b)} className={readOnly ? "" : "cursor-pointer"} style={readOnly ? undefined : { touchAction: "none" }}>
            <rect x={b.x} y={b.y} width={BOX_W} height={l.height} rx={6} className={active ? "fill-soft stroke-cobalt" : "fill-white stroke-navy"}
              strokeWidth={active ? 2.5 : 1.4} strokeDasharray={b.group === "consequence" ? "5 4" : undefined} />
            {l.head.map((t, i) => <text key={`h${i}`} x={t.x} y={t.y} textAnchor="middle" dominantBaseline="middle" className={`fill-navy text-[13px] ${l.rule === null ? "" : "font-semibold"}`}>{t.text}</text>)}
            {l.rule !== null && <line x1={b.x + 8} y1={l.rule} x2={b.x + BOX_W - 8} y2={l.rule} className="stroke-navy/40" strokeWidth={0.8} />}
            {l.rows.map((r, i) => <text key={`r${i}`} x={r.x} y={r.y} dominantBaseline="middle" className="fill-navy text-[12px]">{r.text}</text>)}
          </g>
        );
      })}
    </svg>
  );

  const modeBar = !readOnly && (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Builder mode">
      {(["move", "link"] as const).map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setLinkFrom(null); setSelected(null); }}
          className={`rounded-md px-2.5 py-1 ${mode === m ? "bg-soft font-medium text-cobalt" : "text-navy hover:bg-soft/50"}`}>{m === "move" ? "Move" : "Link"}</button>
      ))}
      {mode === "link" && <span className="text-xs text-navy/60">{linkFrom ? "Now tap the box it points to." : "Tap the box the arrow starts from."}</span>}
      {!full && (
        <button type="button" onClick={() => setFull(true)} className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-navy/75 hover:bg-soft/50">
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> Full screen
        </button>
      )}
    </div>
  );

  const selectedPanel = !readOnly && sel && mode === "move" && (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-white p-2.5 text-sm" role="group" aria-label="Selected box">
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
      {isGrouped(sel) && (
        <ul className="flex flex-col gap-1.5" aria-label="Lines in this box">
          {sel.items!.map((it, i) => (
            <li key={`${it.variable ?? it.label}-${i}`} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 basis-32 text-navy">{it.label}{it.confounder && sel.group !== "confounder" ? <span className="text-navy/55"> (confounder)</span> : null}</span>
              {it.variable ? (
                <select value="" aria-label={`Move ${it.label} to`} className={`${control} text-xs`} onChange={(e) => move(sel.id, i, e.target.value)}>
                  <option value="">Move to…</option>
                  {others.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                  <option value="__own">A box of its own</option>
                </select>
              ) : (
                <button type="button" className={`${link} text-xs`} onClick={() => removeLine(sel.id, i)}>Remove line</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!isGrouped(sel) && sel.variable && others.length > 0 && (
        <label className="flex flex-wrap items-center gap-2 text-xs text-navy/75">
          Put it in the same box as
          <select value="" aria-label="Put it in the same box as" className={`${control} text-xs`} onChange={(e) => move(sel.id, null, e.target.value)}>
            <option value="">Choose a box…</option>
            {others.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        </label>
      )}
      {(isGrouped(sel) || !sel.variable) && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); addLine(sel.id); }}>
          <input value={line} onChange={(e) => setLine(e.target.value)} placeholder="A line in this box, e.g. Blindness" aria-label="New line in this box" className={`${control} min-w-0 flex-1`} />
          <button type="submit" disabled={!line.trim()} className={`${link} text-xs`}>Add line</button>
        </form>
      )}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-line pt-4">
      <div>
        <h3 className="text-base font-semibold text-navy">Conceptual framework</h3>
        <Hint className="mt-1">
          <p>Drawn the usual way: one box per group of variables on the left, the outcome on the right, and an arrow from each group to the outcome. Give your variables a group in the list above (such as Host factors or COPD medications) and they share a box. Confounders stay in their group and are marked.</p>
          <p>An arrow is drawn only where a group serves an objective the outcome serves, when your variables are linked to objectives. Add a note to an arrow for an effect modifier, such as &quot;modified by age&quot;.</p>
          <p>Drag a box to move it. On a phone, use Full screen and zoom in. Choose Link, then tap two boxes to join them; tap the same two again to remove the arrow. Tap a box in Move to rename it, add lines, move a variable to another box, or remove it.</p>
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

      {undo && !readOnly && (
        <p className="text-xs text-navy/70" role="status">
          {undo.what} <button type="button" className={link} onClick={() => { setFw(undo.fw); setUndo(null); }}>Undo</button>
        </p>
      )}

      {fw.boxes.length > 0 && !full && (
        <>
          {modeBar}
          <div className="w-full min-w-0">{diagram}</div>
          {selectedPanel}
        </>
      )}

      {full && (
        <div role="dialog" aria-modal="true" aria-label="Conceptual framework, full screen" className="fixed inset-0 z-50 flex flex-col bg-white">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-sm">
            <span className="font-semibold text-navy">Conceptual framework</span>
            <span className="ml-auto inline-flex items-center gap-1" role="group" aria-label="Zoom">
              <button type="button" aria-label="Zoom out" disabled={zoom <= ZOOMS[0]} onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])} className="rounded-md border border-line p-1.5 text-navy disabled:opacity-40"><Minus className="h-4 w-4" aria-hidden="true" /></button>
              <span className="w-12 text-center text-xs text-navy/70">{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label="Zoom in" disabled={zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])} className="rounded-md border border-line p-1.5 text-navy disabled:opacity-40"><Plus className="h-4 w-4" aria-hidden="true" /></button>
            </span>
            <button type="button" onClick={() => { setFull(false); setSelected(null); setLinkFrom(null); }} className="rounded-lg bg-cobalt px-3 py-1.5 font-medium text-white">Done</button>
          </div>
          {modeBar && <div className="border-b border-line px-3 py-1.5">{modeBar}</div>}
          <div className="min-h-0 flex-1 overflow-auto p-3">{diagram}</div>
          {selectedPanel && <div className="max-h-[45vh] overflow-auto border-t border-line p-3">{selectedPanel}</div>}
        </div>
      )}

      {!readOnly && gone.length > 0 && (
        <p className="text-xs text-navy/75">
          No longer in your variables: {gone.map((g) => g.label).join(", ")}.{" "}
          <button type="button" className={link} onClick={() => setFw((f) => removeGone(f, roleVars))}>Take {gone.length === 1 ? "it" : "them"} out</button>
        </p>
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
          {fw.arrows.length > 0 && (
            <details>
              <summary className="cursor-pointer text-navy/70">Arrows ({fw.arrows.length})</summary>
              <ul className="mt-1 flex flex-col gap-2" aria-label="Arrows">
                {fw.arrows.map((a) => (
                  <li key={`${a.from}>${a.to}`} className="flex flex-col gap-1.5 rounded-md border border-line p-2">
                    <span className="text-sm text-navy">{name(a.from)} → {name(a.to)}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <input value={a.note ?? ""} maxLength={MAX_NOTE} placeholder="Note on the arrow, e.g. modified by age" aria-label={`Note on the arrow from ${name(a.from)} to ${name(a.to)}`}
                        onChange={(e) => setFw((f) => updateArrow(f, a.from, a.to, { note: e.target.value }))} className={`${control} min-w-0 flex-1 basis-48 text-xs`} />
                      <label className="inline-flex items-center gap-1 text-navy/75">
                        <input type="checkbox" checked={!!a.dashed} onChange={(e) => setFw((f) => updateArrow(f, a.from, a.to, { dashed: e.target.checked }))} /> Dashed
                      </label>
                      <button type="button" className={`${link} text-red-700`} onClick={() => setFw((f) => toggleArrow(f, a.from, a.to))}>Remove</button>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <details>
            <summary className="cursor-pointer text-navy/70">Group titles</summary>
            <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {GROUPS.map((g) => (
                <input key={g} value={fw.titles[g]} aria-label={`${GROUP_NAME[g]} group title`} className={control}
                  onChange={(e) => setFw((f) => ({ ...f, titles: { ...f.titles, [g]: e.target.value.slice(0, 80) } }))} />
              ))}
            </div>
          </details>
          <div className="flex flex-wrap gap-4">
            <button type="button" className={link} onClick={() => void download()}>Download as an image</button>
            <button type="button" className={link} onClick={() => replace(tidyLayout(fw), "Layout tidied.")}>Tidy the layout</button>
            <button type="button" className={link} onClick={() => replace(draftFromVariables(roleVars, fw.titles), "Drawn again from your variables.")}>Start again from my variables</button>
          </div>
        </div>
      )}

      <SaveBar onSave={save} pending={pending} savedAt={savedAt} error={error} dirty={dirty} auto disabled={readOnly} />
    </div>
  );
}

/** AI help: a suggested framework to use or ignore, and a check of the framework as drawn. Standard or Deep. */
function FrameworkAi({ fw, variables, onUse }: { fw: Framework; variables: FrameworkVariable[]; onUse: (f: Framework) => void }) {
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

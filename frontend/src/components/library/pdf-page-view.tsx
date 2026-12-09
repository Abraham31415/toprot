"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ExternalLink, Minus, Plus } from "lucide-react";
import { boxesFor, locateInItems, type PageBox, type PageTextItem } from "@/lib/pdf/page-highlights";

// The original PDF page, drawn in the browser with pdf.js (the build inside unpdf, loaded only when this view opens). Phones cannot
// show a PDF in an iframe, but they can all draw a canvas. Over the page sits pdf.js's text layer, invisible but selectable, so a passage can
// be highlighted from the page itself, and the user's saved highlights are drawn where their words are on the page.

type Pdfjs = typeof import("unpdf/pdfjs");
type PdfDoc = Awaited<ReturnType<Pdfjs["getDocument"]>["promise"]>;

export type PageHighlight = { id: string; quote: string; color: "yellow" | "green" | "blue" | "pink"; note: string | null };

const FILL: Record<PageHighlight["color"], string> = {
  yellow: "rgba(250, 204, 21, 0.4)", green: "rgba(74, 222, 128, 0.4)", blue: "rgba(96, 165, 250, 0.4)", pink: "rgba(244, 114, 182, 0.4)",
};
const ZOOMS = [1, 1.25, 1.5, 2, 3];
/** Canvas pixels are capped so a large page at high zoom does not exhaust a phone's memory. */
const MAX_CANVAS_PIXELS = 12_000_000;

let pdfjsPromise: Promise<Pdfjs> | null = null;
const loadPdfjs = () => (pdfjsPromise ??= import("unpdf/pdfjs"));

type Shown = { page: number; items: PageTextItem[]; box: PageBox; ascents: Record<string, number>; w: number; h: number };

/**
 * `loadFile` returns a short-lived signed link to the file, checked on the server (for the library, getOriginalUrl). Pass a stable function:
 * the file is loaded again whenever it changes.
 */
export function PdfPageView({ loadFile, page, highlights, selectionRef }: { loadFile: () => Promise<{ url: string } | { error: string }>; page: number; highlights: PageHighlight[]; selectionRef: RefObject<HTMLDivElement | null> }) {
  const outer = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(0);
  const [loaded, setLoaded] = useState<{ from: typeof loadFile; pdf: PdfDoc; url: string } | { from: typeof loadFile; error: string } | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Fit to the width available.
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth((w) => { const n = Math.floor(e.contentRect.width); return Math.abs(n - w) > 2 ? n : w; }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load the file once per document.
  useEffect(() => {
    let live = true;
    let loading: ReturnType<Pdfjs["getDocument"]> | null = null;
    (async () => {
      const r = await loadFile();
      if ("error" in r) throw new Error(r.error);
      const res = await fetch(r.url);
      if (!res.ok) throw new Error("The file could not be downloaded. Check your connection and try again.");
      const data = new Uint8Array(await res.arrayBuffer());
      const pdfjs = await loadPdfjs();
      if (!live) return;
      loading = pdfjs.getDocument({ data });
      const pdf = await loading.promise;
      if (live) setLoaded({ from: loadFile, pdf, url: r.url });
    })().catch((e: unknown) => {
      if (!live) return;
      const name = (e as { name?: string }).name;
      setLoaded({ from: loadFile, error: name === "PasswordException" ? "This PDF is password protected, so it cannot be shown." : e instanceof Error && !name?.endsWith("Exception") ? e.message : "This PDF could not be shown." });
    });
    return () => { live = false; void loading?.destroy(); };
  }, [loadFile]);

  const mine = loaded?.from === loadFile ? loaded : null;
  const pdf = mine && "pdf" in mine ? mine.pdf : null;

  // Draw the page. A new canvas and text layer are built off screen and swapped in when ready, so the old page stays until the new one is drawn
  // and a cancelled render never shares a canvas with the next one.
  useEffect(() => {
    if (!pdf || !width) return;
    let cancelled = false;
    let task: { cancel: () => void } | null = null;
    let layer: { cancel: () => void } | null = null;
    (async () => {
      const pdfjs = await loadPdfjs();
      const p = await pdf.getPage(page);
      if (cancelled) return;
      const base = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({ scale: (width / base.width) * (ZOOMS[zoom] ?? 1) });
      let ratio = Math.min(window.devicePixelRatio || 1, 2);
      if (viewport.width * viewport.height * ratio * ratio > MAX_CANVAS_PIXELS) ratio = Math.sqrt(MAX_CANVAS_PIXELS / (viewport.width * viewport.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.className = "block h-full w-full";
      canvas.setAttribute("aria-hidden", "true");
      const render = p.render({ canvas, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      task = render;
      const content = await p.getTextContent();
      if (cancelled) return;
      const textDiv = document.createElement("div");
      textDiv.className = "pdf-text-layer";
      textDiv.style.setProperty("--total-scale-factor", String(viewport.scale));
      const tl = new pdfjs.TextLayer({ textContentSource: content, container: textDiv, viewport });
      layer = tl;
      await Promise.all([render.promise, tl.render()]);
      if (cancelled) return;
      // As in pdf.js's own viewer: a block after the text, raised while selecting, so dragging past the last line does not select the whole page.
      const end = document.createElement("div");
      end.className = "endOfContent";
      textDiv.append(end);
      textDiv.addEventListener("pointerdown", () => textDiv.classList.add("selecting"));
      const wrap = selectionRef.current;
      const holder = wrap?.querySelector<HTMLDivElement>("[data-canvas]");
      const textHolder = wrap?.querySelector<HTMLDivElement>("[data-text]");
      if (!wrap || !holder || !textHolder) return;
      holder.replaceChildren(canvas);
      textHolder.replaceChildren(textDiv);
      const ascents: Record<string, number> = {};
      for (const [name, s] of Object.entries(content.styles ?? {})) if (typeof (s as { ascent?: unknown }).ascent === "number") ascents[name] = (s as { ascent: number }).ascent;
      const items = content.items.filter((i): i is typeof i & PageTextItem => "str" in i).map((i) => ({ str: i.str, transform: i.transform, width: i.width, fontName: i.fontName }));
      setRenderError(null);
      setShown({ page, items, box: viewport.rawDims as PageBox, ascents, w: Math.floor(viewport.width), h: Math.floor(viewport.height) });
    })().catch((e: unknown) => {
      if (cancelled || (e as { name?: string }).name === "RenderingCancelledException" || (e as { name?: string }).name === "AbortException") return;
      setRenderError(`Page ${page} could not be drawn.`);
    });
    return () => { cancelled = true; task?.cancel(); layer?.cancel(); };
  }, [pdf, page, width, zoom, selectionRef]);

  // Ends the selecting state of the text layer (see above) when the pointer is released anywhere.
  useEffect(() => {
    const up = () => selectionRef.current?.querySelector(".pdf-text-layer.selecting")?.classList.remove("selecting");
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  }, [selectionRef]);

  const boxes = useMemo(() => {
    if (!shown) return [];
    const strs = shown.items.map((i) => i.str);
    // Proportional widths, so a highlight that covers part of a line ends close to its last word.
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) ctx.font = "100px sans-serif";
    const measure = ctx ? (t: string) => ctx.measureText(t).width : undefined;
    return highlights.flatMap((h) => {
      const ranges = locateInItems(strs, h.quote);
      return ranges ? boxesFor(shown.items, ranges, shown.box, (f) => (f ? shown.ascents[f] ?? 0.8 : 0.8), measure).map((b, i) => ({ ...b, key: `${h.id}:${i}`, color: h.color, note: h.note })) : [];
    });
  }, [shown, highlights]);

  const error = mine && "error" in mine ? mine.error : renderError;
  const current = shown?.page === page;
  const noText = current && shown.items.every((i) => !i.str.trim());
  const placed = new Set(boxes.map((b) => b.key.split(":")[0]));
  const unplaced = current ? highlights.filter((h) => !placed.has(h.id)).length : 0;

  return (
    // The page's own width never widens the view (inline-size containment): a zoomed page scrolls inside it instead.
    <div className="w-full min-w-0 [contain:inline-size]">
      <div className="flex items-center justify-end gap-1 border-b border-line px-2 py-1.5">
        <span className="mr-auto text-xs text-navy/60">{!pdf && !error ? "Loading the PDF..." : current ? `Page ${page}` : pdf ? `Drawing page ${page}...` : ""}</span>
        <button type="button" onClick={() => setZoom((z) => Math.max(z - 1, 0))} disabled={zoom === 0} aria-label="Zoom out" className="rounded border border-navy/25 p-1 text-navy disabled:opacity-40"><Minus className="h-3.5 w-3.5" aria-hidden="true" /></button>
        <span className="w-12 text-center text-xs text-navy/70" aria-live="polite">{zoom === 0 ? "Fit" : `${Math.round(ZOOMS[zoom] * 100)}%`}</span>
        <button type="button" onClick={() => setZoom((z) => Math.min(z + 1, ZOOMS.length - 1))} disabled={zoom === ZOOMS.length - 1} aria-label="Zoom in" className="rounded border border-navy/25 p-1 text-navy disabled:opacity-40"><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>
      </div>
      <div ref={outer} className="overflow-x-auto bg-navy/5 p-0">
        {error ? <p role="alert" className="p-4 text-sm text-red-700">{error}</p> : (
          <div ref={selectionRef} className={`relative mx-auto bg-white shadow-sm ${current ? "" : "opacity-60"}`} style={shown ? { width: shown.w, height: shown.h } : { width: width || undefined, minHeight: 200 }} data-testid="pdf-page">
            <div data-canvas className="absolute inset-0" />
            <div className="pointer-events-none absolute inset-0" aria-hidden="true">
              {current && boxes.map((b) => <span key={b.key} title={b.note ?? undefined} className="absolute rounded-sm mix-blend-multiply" style={{ left: `${b.left}%`, top: `${b.top}%`, width: `${b.width}%`, height: `${b.height}%`, background: FILL[b.color] }} />)}
            </div>
            <div data-text className="absolute inset-0" />
          </div>
        )}
      </div>
      <div className="space-y-1 px-3 py-2 text-xs text-navy/60">
        {noText && <p>This page has no text layer (it is a scan or an image), so text cannot be selected here and highlights show only in the Text view.</p>}
        {!noText && unplaced > 0 && <p>{unplaced} highlight{unplaced === 1 ? "" : "s"} on this page could not be placed on the page image; {unplaced === 1 ? "it shows" : "they show"} in the Text view.</p>}
        <p>Select text on the page and use Highlight to save a passage.{mine && "url" in mine ? <> Trouble viewing? <a className="text-cobalt underline" href={mine.url} target="_blank" rel="noopener noreferrer">Open the file <ExternalLink className="inline h-3 w-3" aria-hidden="true" /></a> (link valid for 15 minutes).</> : null}</p>
      </div>
    </div>
  );
}

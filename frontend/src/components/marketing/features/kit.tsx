import type { ReactNode } from "react";
import { TONES, type Tone } from "@/components/ds/icons";
import type { FeaturePoint } from "@/lib/features/pages";

// Shared parts of the drawn visuals on the feature pages. A visual is HTML and SVG, drawn on the server from what the app's own code
// answers for one made-up study (lib/features/demo). That keeps it sharp at every size, and it cannot show something the app does not do.

/** One picture to a screen reader: the description is read out instead of the many small texts inside. Never put a control in it. */
export function Visual({ label, className = "", children }: { label: string; className?: string; children: ReactNode }) {
  return <div role="img" aria-label={label} className={`min-w-0 text-left text-ink ${className}`}>{children}</div>;
}

/** A white window or page, with an optional title bar. */
export function Sheet({ title, note, className = "", children }: { title?: ReactNode; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-raised ${className}`}>
      {title && (
        <div className="flex items-center justify-between gap-3 border-b border-line bg-canvas px-4 py-2.5">
          <span className="min-w-0 truncate text-[13px] font-semibold">{title}</span>
          {note && <span className="flex-none text-xs tabular-nums text-ink-muted">{note}</span>}
        </div>
      )}
      {children}
    </div>
  );
}

const RULED = "[background-image:linear-gradient(rgb(255_255_255/0.055)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.055)_1px,transparent_1px)] [background-size:32px_32px]";

/** The dark stage under a page's headline, ruled like graph paper. */
export function Stage({ children }: { children: ReactNode }) {
  return <div className={`-mx-4 bg-navy p-4 sm:mx-0 sm:rounded-frame sm:p-7 lg:p-10 ${RULED}`}>{children}</div>;
}

/** A full-width dark band, ruled like the stage. */
export function DarkBand({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  return <section aria-labelledby={labelledBy} className={`section-y bg-navy text-white ${RULED}`}>{children}</section>;
}

/** The ground of a panel: the tone's icon tile, and for gold a warmer one, which a large panel needs. */
export const GROUND = { ...Object.fromEntries(Object.entries(TONES).map(([k, t]) => [k, t.tile])), gold: "bg-gold/15" } as Record<Tone, string>;

const SPAN = { 5: "lg:col-span-5", 6: "lg:col-span-6", 7: "lg:col-span-7", 12: "lg:col-span-12" } as const;

/** Panels in working order, in a grid of twelve columns on wide screens and one under the other on small ones. */
export function PanelGrid({ children }: { children: ReactNode }) {
  return <ul className="-mb-12 grid gap-x-6 lg:-mb-16 lg:grid-cols-12">{children}</ul>;
}

/**
 * What the feature does, shown first and then said in one sentence. Panels in one row share its two lines, so their drawings end level.
 * A drawing shorter than its neighbour stands in the middle, or at the top with `top`, for switches that belong on one line.
 * `more` goes under the sentence: links, or details that open.
 */
export function Panel({ point, tone, span = 6, top = false, id, level, more, children }: {
  point: FeaturePoint; tone: Tone; span?: keyof typeof SPAN; top?: boolean; id?: string; level?: "h2" | "h3"; more?: ReactNode; children: ReactNode;
}) {
  return (
    <li id={id} className={`row-span-2 grid min-w-0 grid-cols-1 grid-rows-subgrid pb-12 lg:pb-16 ${SPAN[span]}`}>
      <div className={`-mx-4 flex min-w-0 flex-col ${top ? "" : "justify-center"} p-4 sm:mx-0 sm:rounded-frame sm:p-7 ${GROUND[tone]}`}>{children}</div>
      <PanelText point={point} level={level} more={more} className={`mt-5 ${span === 12 ? "lg:flex lg:items-baseline lg:gap-8" : ""}`} />
    </li>
  );
}

export function PanelText({ point, level: Heading = "h2", more, className = "" }: { point: FeaturePoint; level?: "h2" | "h3"; more?: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Heading className="flex-none text-xl font-semibold leading-snug tracking-[-0.01em] text-ink">{point.title}</Heading>
      <p className="type-body mt-1.5 max-w-xl">{point.text}</p>
      {more}
    </div>
  );
}

/** A page of a document, set in the type the app's documents use. */
export function Paper({ className = "", children }: { className?: string; children: ReactNode }) {
  return <div className={`min-w-0 rounded-control border border-line bg-surface text-[15px] leading-relaxed shadow-raised ${className}`} style={{ fontFamily: '"Times New Roman", Times, serif' }}>{children}</div>;
}

/** A small label in a visual. */
export function Tag({ tone = "plain", children }: { tone?: "plain" | "good" | "warn" | "bad" | "info"; children: ReactNode }) {
  const look = {
    plain: "border-line bg-canvas text-ink-soft", good: "border-success-line bg-success-bg text-success-ink", warn: "border-warning-line bg-warning-bg text-warning-ink",
    bad: "border-danger-line bg-danger-bg text-danger-ink", info: "border-info-line bg-info-bg text-info-ink",
  }[tone];
  return <span className={`inline-flex flex-none items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium leading-4 ${look}`}>{children}</span>;
}

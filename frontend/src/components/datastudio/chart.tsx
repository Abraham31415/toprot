// Publication-style SVG charts rendered from engine output (ChartData). Every mark is drawn from computed numbers; the SVG can be
// exported as vector (SVG) or rasterised (PNG) at any resolution. The chart has no state, so the public feature pages draw it on the
// server; the functions that save a chart need the browser.

import { forwardRef, type ReactNode } from "react";
import type { ChartData } from "@/lib/datastudio/engine/common";
import { DEFAULT_STYLE, PALETTES, logTicks, niceTicks, tickLabel, type ChartStyle } from "@/lib/datastudio/chart-style";

type Scale = { (v: number): number; ticks: number[] };
function linear(d0: number, d1: number, r0: number, r1: number, nice = true): Scale {
  const ticks = nice ? niceTicks(d0, d1) : [d0, d1];
  const lo = nice && ticks.length ? Math.min(d0, ticks[0]) : d0, hi = nice && ticks.length ? Math.max(d1, ticks[ticks.length - 1]) : d1;
  const f = ((v: number) => r0 + ((v - lo) / (hi - lo || 1)) * (r1 - r0)) as Scale;
  f.ticks = ticks.filter((t) => t >= lo - 1e-12 && t <= hi + 1e-12);
  return f;
}
function logScale(d0: number, d1: number, r0: number, r1: number): Scale {
  const lo = Math.log(d0), hi = Math.log(d1);
  const f = ((v: number) => r0 + ((Math.log(v) - lo) / (hi - lo || 1)) * (r1 - r0)) as Scale;
  f.ticks = logTicks(d0, d1);
  return f;
}
const ext = (v: number[]) => { const f = v.filter(Number.isFinite); return f.length ? [Math.min(...f), Math.max(...f)] : [0, 1]; };

function Frame({ s, x, y, children, xCats, legend }: { s: ChartStyle; x?: Scale; y?: Scale; children: ReactNode; xCats?: { label: string; at: number }[]; legend?: { name: string; color: string }[] }) {
  const m = margins(s, !!legend?.length);
  const fs = s.fontSize;
  return (
    <g fontFamily={s.fontFamily} fontSize={fs} fill="#222">
      {s.title && <text x={s.width / 2} y={fs * 1.6} textAnchor="middle" fontWeight="bold" fontSize={fs * 1.2}>{s.title}</text>}
      {y && y.ticks.map((t) => (
        <g key={`y${t}`}>
          {s.grid && <line x1={m.l} x2={s.width - m.r} y1={y(t)} y2={y(t)} stroke="#E3E3E3" strokeWidth={1} />}
          <text x={m.l - 6} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={fs * 0.9}>{tickLabel(t)}</text>
        </g>
      ))}
      {x && x.ticks.map((t) => (
        <g key={`x${t}`}>
          {s.grid && <line y1={m.t} y2={s.height - m.b} x1={x(t)} x2={x(t)} stroke="#EFEFEF" strokeWidth={1} />}
          <text x={x(t)} y={s.height - m.b + fs + 4} textAnchor="middle" fontSize={fs * 0.9}>{tickLabel(t)}</text>
        </g>
      ))}
      {xCats?.map((c) => <text key={c.label} x={c.at} y={s.height - m.b + fs + 4} textAnchor="middle" fontSize={fs * 0.9}>{c.label.length > 18 ? `${c.label.slice(0, 17)}…` : c.label}</text>)}
      <line x1={m.l} x2={m.l} y1={m.t} y2={s.height - m.b} stroke="#333" />
      <line x1={m.l} x2={s.width - m.r} y1={s.height - m.b} y2={s.height - m.b} stroke="#333" />
      {s.xLabel && <text x={(m.l + s.width - m.r) / 2} y={s.height - 8} textAnchor="middle">{s.xLabel}</text>}
      {s.yLabel && <text transform={`translate(${fs + 2}, ${(m.t + s.height - m.b) / 2}) rotate(-90)`} textAnchor="middle">{s.yLabel}</text>}
      {children}
      {s.showLegend && legend && legend.length > 1 && (
        <g transform={`translate(${s.width - m.r + 10}, ${m.t})`}>
          {legend.map((l, i) => (
            <g key={l.name} transform={`translate(0, ${i * (fs + 6)})`}>
              <rect width={fs} height={fs} fill={l.color} />
              <text x={fs + 5} y={fs / 2} dominantBaseline="middle" fontSize={fs * 0.9}>{l.name.length > 16 ? `${l.name.slice(0, 15)}…` : l.name}</text>
            </g>
          ))}
        </g>
      )}
    </g>
  );
}
const margins = (s: ChartStyle, legend: boolean) => ({ t: s.title ? s.fontSize * 3 : s.fontSize * 1.5, r: legend && s.showLegend ? 140 : 20, b: s.fontSize * 3.6, l: s.fontSize * 5 });

function body(chart: ChartData, s: ChartStyle): ReactNode {
  const m = margins(s, chart.kind === "bar" ? chart.series.length > 1 : chart.kind === "step" ? chart.series.length > 1 : false);
  const X0 = m.l, X1 = s.width - m.r, Y0 = s.height - m.b, Y1 = m.t;
  const col = (i: number) => PALETTES[s.palette].colors[i % PALETTES[s.palette].colors.length];
  const yDom = (lo: number, hi: number) => [s.yMin ?? lo, s.yMax ?? hi] as const;
  switch (chart.kind) {
    case "histogram": {
      const xs = linear(chart.bins[0]?.lo ?? 0, chart.bins[chart.bins.length - 1]?.hi ?? 1, X0, X1);
      const [a, b] = yDom(0, Math.max(...chart.bins.map((b2) => b2.count), 1));
      const ys = linear(a, b, Y0, Y1);
      const width = chart.bins.length ? chart.bins[0].hi - chart.bins[0].lo : 1;
      let curve: string | null = null;
      if (chart.normal && chart.normal.sd > 0) {
        const pts: string[] = [];
        const [lo, hi] = [chart.bins[0].lo, chart.bins[chart.bins.length - 1].hi];
        for (let k = 0; k <= 80; k++) { const xv = lo + ((hi - lo) * k) / 80; const dens = Math.exp(-0.5 * ((xv - chart.normal.mean) / chart.normal.sd) ** 2) / (chart.normal.sd * Math.sqrt(2 * Math.PI)); pts.push(`${xs(xv)},${ys(dens * chart.normal.n * width)}`); }
        curve = pts.join(" ");
      }
      return <Frame s={s} x={xs} y={ys}>{chart.bins.map((b2, i) => <rect key={i} x={xs(b2.lo)} y={ys(b2.count)} width={Math.max(0.5, xs(b2.hi) - xs(b2.lo) - 1)} height={Math.max(0, Y0 - ys(b2.count))} fill={col(0)} fillOpacity={0.75} stroke="#fff" />)}{curve && <polyline points={curve} fill="none" stroke={col(3)} strokeWidth={s.lineWidth} />}</Frame>;
    }
    case "box": {
      const all = chart.groups.flatMap((g) => [g.min, g.max]);
      const [lo, hi] = ext(all);
      const [a, b] = yDom(lo, hi);
      const ys = linear(a, b, Y0, Y1);
      const bw = (X1 - X0) / chart.groups.length;
      return (
        <Frame s={s} y={ys} xCats={chart.groups.map((g, i) => ({ label: g.label, at: X0 + bw * (i + 0.5) }))}>
          {chart.groups.map((g, i) => {
            const cx = X0 + bw * (i + 0.5), w = Math.min(60, bw * 0.5);
            return (
              <g key={i} stroke="#222" strokeWidth={s.lineWidth}>
                <line x1={cx} x2={cx} y1={ys(g.whiskerLo)} y2={ys(g.q1)} /><line x1={cx} x2={cx} y1={ys(g.q3)} y2={ys(g.whiskerHi)} />
                <line x1={cx - w / 4} x2={cx + w / 4} y1={ys(g.whiskerLo)} y2={ys(g.whiskerLo)} /><line x1={cx - w / 4} x2={cx + w / 4} y1={ys(g.whiskerHi)} y2={ys(g.whiskerHi)} />
                <rect x={cx - w / 2} y={ys(g.q3)} width={w} height={Math.max(1, ys(g.q1) - ys(g.q3))} fill={col(i)} fillOpacity={0.35} />
                <line x1={cx - w / 2} x2={cx + w / 2} y1={ys(g.median)} y2={ys(g.median)} strokeWidth={s.lineWidth * 2} />
                <path d={`M${cx - 4},${ys(g.mean)} l4,-4 l4,4 l-4,4 z`} fill="#fff" />
                {g.outliers.map((o, k) => <circle key={k} cx={cx} cy={ys(o)} r={s.markerSize} fill="none" />)}
              </g>
            );
          })}
        </Frame>
      );
    }
    case "means": {
      const [lo, hi] = ext(chart.groups.flatMap((g) => [g.lo, g.hi]));
      // An error-bar plot of means is about the intervals, so the axis fits them rather than starting at zero (unlike a bar chart).
      const pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.05 || 1;
      const [a, b] = yDom(lo - pad, hi + pad);
      const ys = linear(a, b, Y0, Y1);
      const bw = (X1 - X0) / chart.groups.length;
      return <Frame s={s} y={ys} xCats={chart.groups.map((g, i) => ({ label: g.label, at: X0 + bw * (i + 0.5) }))}>{chart.groups.map((g, i) => { const cx = X0 + bw * (i + 0.5); return <g key={i} stroke={col(i)} strokeWidth={s.lineWidth}><line x1={cx} x2={cx} y1={ys(g.lo)} y2={ys(g.hi)} /><line x1={cx - 8} x2={cx + 8} y1={ys(g.lo)} y2={ys(g.lo)} /><line x1={cx - 8} x2={cx + 8} y1={ys(g.hi)} y2={ys(g.hi)} /><circle cx={cx} cy={ys(g.mean)} r={s.markerSize + 2} fill={col(i)} /></g>; })}</Frame>;
    }
    case "bar": {
      const max = Math.max(...chart.series.flatMap((x) => x.values), 0);
      const [a, b] = yDom(0, max || 1);
      const ys = linear(a, b, Y0, Y1);
      const bw = (X1 - X0) / chart.categories.length, inner = (bw * 0.8) / chart.series.length;
      return <Frame s={s} y={ys} xCats={chart.categories.map((c, i) => ({ label: c, at: X0 + bw * (i + 0.5) }))} legend={chart.series.map((x, i) => ({ name: x.name, color: col(i) }))}>{chart.categories.map((_, i) => chart.series.map((se, k) => <rect key={`${i}-${k}`} x={X0 + bw * i + bw * 0.1 + inner * k} y={ys(se.values[i])} width={inner - 1} height={Math.max(0, Y0 - ys(se.values[i]))} fill={col(k)} />))}</Frame>;
    }
    case "scatter": {
      const [x0, x1] = ext(chart.points.map((p) => p[0])), [y0, y1] = ext(chart.points.map((p) => p[1]));
      const xs = linear(x0, x1, X0, X1);
      const [a, b] = yDom(y0, y1);
      const ys = linear(a, b, Y0, Y1);
      return (
        <Frame s={s} x={xs} y={ys}>
          {chart.refY !== undefined && <line x1={X0} x2={X1} y1={ys(chart.refY)} y2={ys(chart.refY)} stroke="#999" strokeDasharray="4 3" />}
          {chart.points.map((p, i) => <circle key={i} cx={xs(p[0])} cy={ys(p[1])} r={s.markerSize} fill={col(0)} fillOpacity={0.6} />)}
          {chart.line && <line x1={xs(x0)} x2={xs(x1)} y1={ys(chart.line.intercept + chart.line.slope * x0)} y2={ys(chart.line.intercept + chart.line.slope * x1)} stroke={col(3)} strokeWidth={s.lineWidth * 1.5} />}
        </Frame>
      );
    }
    case "qq": {
      const [lo, hi] = ext(chart.points.flat());
      const xs = linear(lo, hi, X0, X1), ys = linear(lo, hi, Y0, Y1);
      return <Frame s={{ ...s, xLabel: s.xLabel ?? "Theoretical quantile", yLabel: s.yLabel ?? "Standardised sample quantile" }} x={xs} y={ys}><line x1={xs(lo)} x2={xs(hi)} y1={ys(lo)} y2={ys(hi)} stroke="#999" strokeDasharray="4 3" />{chart.points.map((p, i) => <circle key={i} cx={xs(p[0])} cy={ys(p[1])} r={s.markerSize} fill={col(0)} fillOpacity={0.7} />)}</Frame>;
    }
    case "step": {
      const xmax = Math.max(...chart.series.flatMap((x) => [...x.points.map((p) => p[0]), ...(x.censored ?? []).map((c) => c[0])]), 1);
      const xs = linear(0, xmax, X0, X1), ys = linear(s.yMin ?? 0, s.yMax ?? 1, Y0, Y1);
      const path = (pts: [number, number][]) => pts.map((p, i) => (i === 0 ? `M${xs(p[0])},${ys(p[1])}` : `H${xs(p[0])}V${ys(p[1])}`)).join("") + `H${xs(xmax)}`;
      return (
        <Frame s={s} x={xs} y={ys} legend={chart.series.map((x, i) => ({ name: x.name, color: col(i) }))}>
          {chart.series.map((se, i) => (
            <g key={i}>
              {s.showCi && se.lower && <path d={path(se.lower)} fill="none" stroke={col(i)} strokeDasharray="3 3" strokeWidth={s.lineWidth * 0.7} opacity={0.7} />}
              {s.showCi && se.upper && <path d={path(se.upper)} fill="none" stroke={col(i)} strokeDasharray="3 3" strokeWidth={s.lineWidth * 0.7} opacity={0.7} />}
              <path d={path(se.points)} fill="none" stroke={col(i)} strokeWidth={s.lineWidth * 1.4} />
              {se.censored?.map((c, k) => <line key={k} x1={xs(c[0])} x2={xs(c[0])} y1={ys(c[1]) - 4} y2={ys(c[1]) + 4} stroke={col(i)} />)}
            </g>
          ))}
        </Frame>
      );
    }
    case "roc": {
      const xs = linear(0, 1, X0, X1), ys = linear(0, 1, Y0, Y1);
      return <Frame s={{ ...s, xLabel: s.xLabel ?? "1 - specificity", yLabel: s.yLabel ?? "Sensitivity" }} x={xs} y={ys}><line x1={xs(0)} x2={xs(1)} y1={ys(0)} y2={ys(1)} stroke="#999" strokeDasharray="4 3" /><polyline points={chart.points.map((p) => `${xs(p[0])},${ys(p[1])}`).join(" ")} fill="none" stroke={col(0)} strokeWidth={s.lineWidth * 1.5} /></Frame>;
    }
    case "forest": {
      if (richForest(chart)) return <MetaForest chart={chart} s={s} col={col(0)} />;
      const vals = chart.rows.flatMap((r) => [r.lo, r.hi, r.est]).filter((v) => Number.isFinite(v) && (!chart.log || v > 0));
      let [lo, hi] = ext([...vals, chart.ref]);
      if (chart.log) { lo = Math.max(lo, 1e-3); hi = Math.min(hi, 1e3); }
      const left = Math.min(260, s.width * 0.38);
      const xs = chart.log ? logScale(lo * 0.9, hi * 1.1, X0 + left, X1) : linear(lo, hi, X0 + left, X1);
      const rowH = Math.min(28, (Y0 - Y1) / Math.max(1, chart.rows.length));
      const clip = (v: number) => Math.max(X0 + left, Math.min(X1, xs(v)));
      return (
        <Frame s={{ ...s, yLabel: undefined }} x={xs}>
          <line x1={xs(chart.ref)} x2={xs(chart.ref)} y1={Y1} y2={Y0} stroke="#999" strokeDasharray="4 3" />
          {chart.rows.map((r, i) => {
            const cy = Y1 + rowH * (i + 0.5);
            return (
              <g key={i}>
                <text x={X0 + 4} y={cy} dominantBaseline="middle" fontSize={s.fontSize * 0.9}>{r.label.length > 34 ? `${r.label.slice(0, 33)}…` : r.label}</text>
                {Number.isFinite(r.lo) && Number.isFinite(r.hi) && <line x1={clip(r.lo)} x2={clip(r.hi)} y1={cy} y2={cy} stroke={col(0)} strokeWidth={s.lineWidth} />}
                {Number.isFinite(r.est) && <rect x={clip(r.est) - 4} y={cy - 4} width={8} height={8} fill={col(0)} />}
              </g>
            );
          })}
        </Frame>
      );
    }
    case "funnel": {
      // Each study's effect against its standard error (zero at the top), with the pooled line and the triangle where 95% of studies
      // would fall without small-study effects or heterogeneity (pseudo 95% limits, as metafor's funnel()).
      const maxSe = Math.max(...chart.points.map((p) => p.se), 1e-9) * 1.05;
      const tf = (v: number) => (chart.log ? Math.log(v) : v), inv = (v: number) => (chart.log ? Math.exp(v) : v);
      const c0 = tf(chart.center);
      const xsT = [...chart.points.map((p) => tf(p.x)), c0 - 1.96 * maxSe, c0 + 1.96 * maxSe];
      const [lo, hi] = ext(xsT);
      const xs = chart.log ? logScale(inv(lo), inv(hi), X0, X1) : linear(lo, hi, X0, X1);
      const ys = linear(0, maxSe, Y1, Y0, false);
      ys.ticks = niceTicks(0, maxSe).filter((t) => t <= maxSe);
      const tri = [[c0 - 1.96 * maxSe, maxSe], [c0, 0], [c0 + 1.96 * maxSe, maxSe]].map(([x, y]) => `${xs(inv(x))},${ys(y)}`).join(" ");
      return (
        <Frame s={{ ...s, xLabel: s.xLabel ?? chart.xLabel, yLabel: s.yLabel ?? "Standard error" }} x={xs} y={ys}>
          <polygon points={tri} fill="#F4F4F4" stroke="#999" strokeDasharray="4 3" />
          <line x1={xs(chart.center)} x2={xs(chart.center)} y1={ys(0)} y2={ys(maxSe)} stroke="#555" />
          {chart.points.map((p, i) => <circle key={i} cx={xs(p.x)} cy={ys(p.se)} r={s.markerSize + 1} fill={col(0)} fillOpacity={0.75}><title>{p.label}</title></circle>)}
        </Frame>
      );
    }
    case "heatmap": {
      const n = chart.labels.length, size = Math.min((X1 - X0) / n, (Y0 - Y1) / n);
      const color = (v: number | null) => { if (v === null) return "#F2F2F2"; const t = Math.max(-1, Math.min(1, v)); return t >= 0 ? `rgb(${Math.round(255 - 200 * t)},${Math.round(255 - 140 * t)},255)` : `rgb(255,${Math.round(255 + 140 * t)},${Math.round(255 + 200 * t)})`; };
      return (
        <g fontFamily={s.fontFamily} fontSize={s.fontSize * 0.85}>
          {s.title && <text x={s.width / 2} y={s.fontSize * 1.6} textAnchor="middle" fontWeight="bold" fontSize={s.fontSize * 1.2}>{s.title}</text>}
          {chart.values.map((row, i) => row.map((v, j) => (
            <g key={`${i}-${j}`}>
              <rect x={X0 + j * size} y={Y1 + i * size} width={size - 1} height={size - 1} fill={color(v)} />
              {size > 26 && <text x={X0 + j * size + size / 2} y={Y1 + i * size + size / 2} textAnchor="middle" dominantBaseline="middle">{v === null ? "" : v.toFixed(2)}</text>}
            </g>
          )))}
          {chart.labels.map((l, i) => <text key={`r${i}`} x={X0 - 4} y={Y1 + i * size + size / 2} textAnchor="end" dominantBaseline="middle">{l.slice(0, 14)}</text>)}
          {chart.labels.map((l, j) => <text key={`c${j}`} transform={`translate(${X0 + j * size + size / 2}, ${Y1 + n * size + 6}) rotate(40)`}>{l.slice(0, 14)}</text>)}
        </g>
      );
    }
    case "prevalence": return <Prevalence chart={chart} s={s} col={col} />;
    case "bland_altman": {
      const [x0, x1] = ext(chart.points.map((p) => p[0]));
      const [y0, y1] = ext([...chart.points.map((p) => p[1]), chart.loaLo, chart.loaHi]);
      const xs = linear(x0, x1, X0, X1), ys = linear(y0, y1, Y0, Y1);
      return (
        <Frame s={{ ...s, xLabel: s.xLabel ?? "Mean of the two methods", yLabel: s.yLabel ?? "Difference" }} x={xs} y={ys}>
          {chart.points.map((p, i) => <circle key={i} cx={xs(p[0])} cy={ys(p[1])} r={s.markerSize} fill={col(0)} fillOpacity={0.6} />)}
          <line x1={X0} x2={X1} y1={ys(chart.bias)} y2={ys(chart.bias)} stroke={col(3)} strokeWidth={s.lineWidth} />
          {[chart.loaLo, chart.loaHi].map((v, i) => <line key={i} x1={X0} x2={X1} y1={ys(v)} y2={ys(v)} stroke={col(3)} strokeDasharray="5 4" strokeWidth={s.lineWidth} />)}
        </Frame>
      );
    }
  }
}

type PrevalenceChart = Extract<ChartData, { kind: "prevalence" }>;
/** Layout of the several-yes/no chart: one row for each variable, tall enough for a mark per group. */
function prevalenceLayout(c: PrevalenceChart, s: ChartStyle) {
  const fs = s.fontSize, heat = c.display === "heatmap", k = heat ? 1 : c.groups.length;
  const rowH = heat ? Math.max(fs * 2.2, 24) : Math.max(fs * 1.9, k * (fs * 0.85) + 10);
  const top = (s.title ? fs * 3 : fs * 1.5) + (heat ? fs * 3 : 0);
  const bottom = heat ? fs * 1.5 : fs * 4.2;
  return { rowH, top, bottom, height: Math.round(top + rowH * c.items.length + bottom) };
}

/**
 * The percentage with each of several yes/no variables, one row each, as journals show findings by group: dots with Wilson 95% CIs (or
 * bars with the same intervals), one colour per group, or a heatmap with the percentage in each cell.
 */
function Prevalence({ chart, s, col }: { chart: PrevalenceChart; s: ChartStyle; col: (i: number) => string }) {
  const fs = s.fontSize, W = s.width, { rowH, top } = prevalenceLayout(chart, s);
  const legend = chart.groups.length > 1 && s.showLegend && chart.display !== "heatmap";
  const labelW = Math.min(220, W * 0.32), X0 = 8 + labelW, X1 = W - (legend ? 150 : 24);
  const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const chars = Math.max(8, Math.floor(labelW / (fs * 0.52)));
  const yRow = (i: number) => top + rowH * i;
  const itemLabels = chart.items.map((l, i) => <text key={`l${i}`} x={X0 - 8} y={yRow(i) + rowH / 2} textAnchor="end" dominantBaseline="middle">{cut(l, chars)}<title>{l}</title></text>);
  const pctText = (v: number) => `${v.toFixed(1)}%`;
  if (chart.display === "heatmap") {
    const k = chart.groups.length, cw = Math.max(36, Math.min(130, (W - X0 - 16) / k));
    const max = Math.max(...chart.groups.flatMap((g) => g.cells.map((c) => c?.pct ?? 0)), 1);
    const [r0, g0, b0] = hex(col(0));
    const fill = (v: number) => { const t = v / max; return `rgb(${Math.round(255 + (r0 - 255) * t)},${Math.round(255 + (g0 - 255) * t)},${Math.round(255 + (b0 - 255) * t)})`; };
    const dark = (v: number) => v / max > 0.55;
    return (
      <g fontFamily={s.fontFamily} fontSize={fs * 0.9} fill="#222">
        {s.title && <text x={W / 2} y={fs * 1.6} textAnchor="middle" fontWeight="bold" fontSize={fs * 1.2}>{s.title}</text>}
        {chart.groups.map((g, j) => {
          const m = splitN(g.name), x = X0 + cw * (j + 0.5) - 1;
          return (
            <g key={`h${j}`}>
              <text x={x} y={top - fs * (m.n ? 1.9 : 0.7)} textAnchor="middle" fontWeight="bold">{cut(m.label, Math.floor(cw / (fs * 0.5)))}<title>{g.name}</title></text>
              {m.n && <text x={x} y={top - fs * 0.7} textAnchor="middle" fontSize={fs * 0.8} fill="#555">{m.n}</text>}
            </g>
          );
        })}
        {itemLabels}
        {chart.items.map((_, i) => chart.groups.map((g, j) => {
          const c = g.cells[i];
          return (
            <g key={`${i}-${j}`}>
              <rect x={X0 + cw * j} y={yRow(i)} width={cw - 2} height={rowH - 2} fill={c ? fill(c.pct) : "#F2F2F2"} />
              <text x={X0 + cw * (j + 0.5) - 1} y={yRow(i) + rowH / 2} textAnchor="middle" dominantBaseline="middle" fill={c && dark(c.pct) ? "#fff" : "#222"}>{c ? pctText(c.pct) : "-"}</text>
            </g>
          );
        }))}
      </g>
    );
  }
  const hiAll = Math.max(...chart.groups.flatMap((g) => g.cells.map((c) => c?.hi ?? 0)), 1);
  const xs = linear(0, Math.min(100, s.yMax ?? hiAll), X0, X1);
  const axisY = top + rowH * chart.items.length, k = chart.groups.length, slot = (rowH - 8) / k;
  return (
    <g fontFamily={s.fontFamily} fontSize={fs * 0.9} fill="#222">
      {s.title && <text x={W / 2} y={fs * 1.6} textAnchor="middle" fontWeight="bold" fontSize={fs * 1.2}>{s.title}</text>}
      {xs.ticks.map((t) => (
        <g key={`x${t}`}>
          {s.grid && <line x1={xs(t)} x2={xs(t)} y1={top} y2={axisY} stroke="#EFEFEF" />}
          <line x1={xs(t)} x2={xs(t)} y1={axisY} y2={axisY + 4} stroke="#333" />
          <text x={xs(t)} y={axisY + fs + 4} textAnchor="middle">{tickLabel(t)}</text>
        </g>
      ))}
      {chart.items.map((_, i) => i % 2 === 1 && <rect key={`b${i}`} x={X0} y={yRow(i)} width={X1 - X0} height={rowH} fill="#F7F7F7" />)}
      {itemLabels}
      {chart.items.map((_, i) => chart.groups.map((g, j) => {
        const c = g.cells[i];
        if (!c) return null;
        const cy = yRow(i) + 4 + slot * (j + 0.5), color = col(j), cap = Math.min(4, slot / 2.5);
        return (
          <g key={`${i}-${j}`}>
            {chart.display === "bars" && <rect x={X0} y={cy - slot * 0.38} width={Math.max(0.5, xs(c.pct) - X0)} height={slot * 0.76} fill={color} fillOpacity={0.8} />}
            <g stroke={chart.display === "bars" ? "#333" : color} strokeWidth={s.lineWidth}>
              <line x1={xs(c.lo)} x2={xs(c.hi)} y1={cy} y2={cy} />
              <line x1={xs(c.lo)} x2={xs(c.lo)} y1={cy - cap} y2={cy + cap} /><line x1={xs(c.hi)} x2={xs(c.hi)} y1={cy - cap} y2={cy + cap} />
            </g>
            {chart.display !== "bars" && <circle cx={xs(c.pct)} cy={cy} r={Math.min(s.markerSize + 1.5, slot / 2)} fill={color} />}
            <title>{`${chart.items[i]}, ${g.name}: ${c.yes} of ${c.n} (${pctText(c.pct)}, 95% CI ${pctText(c.lo)} to ${pctText(c.hi)})`}</title>
          </g>
        );
      }))}
      <line x1={X0} x2={X0} y1={top} y2={axisY} stroke="#333" />
      <line x1={X0} x2={X1} y1={axisY} y2={axisY} stroke="#333" />
      <text x={(X0 + X1) / 2} y={axisY + fs * 2.6} textAnchor="middle">{s.xLabel ?? chart.xLabel}</text>
      {legend && (
        <g transform={`translate(${X1 + 14}, ${top})`}>
          {chart.groups.map((g, i) => {
            const m = splitN(g.name);
            return (
              <g key={g.name} transform={`translate(0, ${i * (fs * 2.2 + 6)})`}>
                <rect width={fs} height={fs} fill={col(i)} />
                <text x={fs + 5} y={fs / 2} dominantBaseline="middle">{cut(m.label, 22)}<title>{g.name}</title></text>
                {m.n && <text x={fs + 5} y={fs * 1.6} dominantBaseline="middle" fontSize={fs * 0.8} fill="#555">{m.n}</text>}
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
}
/** "Moderate persistent (n = 226)" as the group and its size, to set on two lines. */
const splitN = (name: string) => { const m = /^(.*) \((n = [\d,]+)\)$/.exec(name); return m ? { label: m[1], n: m[2] } : { label: name, n: "" }; };
const hex = (c: string): [number, number, number] => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c); return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 114, 178]; };

type ForestChart = Extract<ChartData, { kind: "forest" }>;
/** A meta-analysis forest plot (weights, study data, diamonds) rather than a plain list of coefficients. */
const richForest = (c: ForestChart) => c.rows.some((r) => r.kind || r.weight !== undefined || r.text);
const FOREST_ROW = 20;
/** Height a meta-analysis forest plot needs for its rows and notes. */
function forestHeight(c: ForestChart, s: ChartStyle): number {
  const top = (s.title ? s.fontSize * 3 : s.fontSize * 1.5) + FOREST_ROW;
  return Math.round(top + FOREST_ROW * c.rows.length + s.fontSize * 4.5 + (c.notes?.length ?? 0) * (s.fontSize + 4) + 8);
}

/**
 * Forest plot laid out as journals print them: the study label and its data on the left, the interval in the middle with a square sized
 * by weight, then the effect with its interval and the weight as text; pooled results as diamonds, a prediction interval as a bar, and
 * heterogeneity and tests underneath.
 */
function MetaForest({ chart, s, col }: { chart: ForestChart; s: ChartStyle; col: string }) {
  const fs = s.fontSize, W = s.width;
  const hasData = chart.rows.some((r) => r.data), hasW = chart.rows.some((r) => r.weight !== undefined);
  const labelW = Math.min(170, W * 0.27), dataW = hasData ? Math.min(90, W * 0.14) : 0, textW = Math.min(118, W * 0.19), weightW = hasW ? 44 : 0;
  const X0 = 6 + labelW + dataW + 6, X1 = W - textW - weightW - 10;
  const top = s.title ? fs * 3 : fs * 1.5;
  const yRow = (i: number) => top + FOREST_ROW * (i + 1.5);
  const axisY = top + FOREST_ROW * (chart.rows.length + 1) + 4;
  const vals = chart.rows.flatMap((r) => [r.lo, r.hi, r.est]).filter((v) => Number.isFinite(v) && (!chart.log || v > 0));
  let [lo, hi] = ext([...vals, chart.ref]);
  if (chart.log) { lo = Math.max(lo, 1e-3); hi = Math.min(hi, 1e3); }
  const xs = chart.log ? logScale(lo * 0.9, hi * 1.1, X0, X1) : linear(lo, hi, X0, X1);
  const clip = (v: number) => Math.max(X0, Math.min(X1, xs(v)));
  const maxW = Math.max(...chart.rows.filter((r) => (r.kind ?? "study") === "study").map((r) => r.weight ?? 0), 1e-9);
  const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const labelChars = Math.floor(labelW / (fs * 0.52));
  return (
    <g fontFamily={s.fontFamily} fontSize={fs * 0.9} fill="#222">
      {s.title && <text x={W / 2} y={fs * 1.6} textAnchor="middle" fontWeight="bold" fontSize={fs * 1.2}>{s.title}</text>}
      <g fontWeight="bold">
        <text x={6} y={top + FOREST_ROW * 0.6} dominantBaseline="middle">Study</text>
        {hasData && <text x={6 + labelW + dataW} y={top + FOREST_ROW * 0.6} textAnchor="end" dominantBaseline="middle">{chart.dataLabel ?? ""}</text>}
        <text x={X1 + 8 + textW} y={top + FOREST_ROW * 0.6} textAnchor="end" dominantBaseline="middle">{chart.effectLabel ?? ""}</text>
        {hasW && <text x={W - 6} y={top + FOREST_ROW * 0.6} textAnchor="end" dominantBaseline="middle">Weight</text>}
      </g>
      <line x1={6} x2={W - 6} y1={top + FOREST_ROW} y2={top + FOREST_ROW} stroke="#BBB" />
      <line x1={xs(chart.ref)} x2={xs(chart.ref)} y1={top + FOREST_ROW} y2={axisY} stroke="#999" strokeDasharray="4 3" />
      {chart.rows.map((r, i) => {
        const cy = yRow(i), kind = r.kind ?? "study", ok = Number.isFinite(r.est) && Number.isFinite(r.lo) && Number.isFinite(r.hi);
        const bold = kind === "pooled" || kind === "heading";
        return (
          <g key={i}>
            <text x={kind === "study" || kind === "pi" ? 12 : 6} y={cy} dominantBaseline="middle" fontWeight={bold ? "bold" : undefined} fontStyle={kind === "pi" ? "italic" : undefined}>{cut(r.label, kind === "heading" ? labelChars + Math.floor(dataW / (fs * 0.52)) : labelChars)}</text>
            {r.data && <text x={6 + labelW + dataW} y={cy} textAnchor="end" dominantBaseline="middle">{r.data}</text>}
            {kind === "study" && ok && (() => {
              const side = 3 + 9 * Math.sqrt((r.weight ?? maxW) / maxW);
              return (
                <>
                  <line x1={clip(r.lo)} x2={clip(r.hi)} y1={cy} y2={cy} stroke="#222" strokeWidth={1} />
                  <rect x={clip(r.est) - side / 2} y={cy - side / 2} width={side} height={side} fill={col} />
                </>
              );
            })()}
            {kind === "pooled" && ok && <polygon points={`${clip(r.lo)},${cy} ${clip(r.est)},${cy - 6} ${clip(r.hi)},${cy} ${clip(r.est)},${cy + 6}`} fill="#222" />}
            {kind === "pi" && ok && (
              <g stroke="#222"><line x1={clip(r.lo)} x2={clip(r.hi)} y1={cy} y2={cy} strokeWidth={2.5} /><line x1={clip(r.lo)} x2={clip(r.lo)} y1={cy - 4} y2={cy + 4} /><line x1={clip(r.hi)} x2={clip(r.hi)} y1={cy - 4} y2={cy + 4} /></g>
            )}
            {r.text && <text x={X1 + 8 + textW} y={cy} textAnchor="end" dominantBaseline="middle" fontWeight={kind === "pooled" ? "bold" : undefined}>{r.text}</text>}
            {r.weight !== undefined && <text x={W - 6} y={cy} textAnchor="end" dominantBaseline="middle" fontWeight={kind === "pooled" ? "bold" : undefined}>{`${r.weight.toFixed(1)}%`}</text>}
          </g>
        );
      })}
      <line x1={X0} x2={X1} y1={axisY} y2={axisY} stroke="#333" />
      {spacedTicks(xs, chart.ref).map((t) => (
        <g key={t}><line x1={xs(t)} x2={xs(t)} y1={axisY} y2={axisY + 4} stroke="#333" /><text x={xs(t)} y={axisY + fs + 4} textAnchor="middle">{tickLabel(t)}</text></g>
      ))}
      <text x={(X0 + X1) / 2} y={axisY + fs * 2.4 + 2} textAnchor="middle">{s.xLabel ?? chart.xLabel}</text>
      {chart.notes?.map((n, i) => <text key={i} x={6} y={axisY + fs * 3.8 + i * (fs + 4)} fontSize={fs * 0.85}>{n}</text>)}
    </g>
  );
}

/** Axis ticks at least 32 units apart, keeping the reference line's value and preferring round values (1, 10, 0.5, ...). */
function spacedTicks(xs: Scale, ref: number): number[] {
  const rank = (t: number) => { if (t === ref) return 0; const m = Math.abs(t) / 10 ** Math.floor(Math.log10(Math.abs(t) || 1)); return Math.abs(m - 1) < 1e-9 ? 1 : Math.abs(m - 5) < 1e-9 ? 2 : Math.abs(m - 2) < 1e-9 ? 3 : 4; };
  const kept: number[] = [];
  for (const t of [...new Set([...xs.ticks, ...(Number.isFinite(xs(ref)) ? [ref] : [])])].sort((a, b) => rank(a) - rank(b))) {
    if (kept.every((k) => Math.abs(xs(k) - xs(t)) >= 32)) kept.push(t);
  }
  return kept.sort((a, b) => a - b);
}

/** The chart as an <svg>. Forwarded ref gives the export functions the element. `untitled` leaves the title out of the drawing, for a place that already says it. */
export const Chart = forwardRef<SVGSVGElement, { chart: ChartData; style?: Partial<ChartStyle>; responsive?: boolean; untitled?: boolean }>(function Chart({ chart, style, responsive = true, untitled = false }, ref) {
  const s: ChartStyle = { ...DEFAULT_STYLE, title: chart.title, ...(chart.kind === "scatter" ? { xLabel: chart.xLabel, yLabel: chart.yLabel } : {}), ...(chart.kind === "step" ? { xLabel: chart.xLabel, yLabel: chart.yLabel } : {}), ...(chart.kind === "forest" ? { xLabel: chart.xLabel } : {}), ...(chart.kind === "funnel" ? { xLabel: chart.xLabel, yLabel: "Standard error" } : {}), ...((chart.kind === "box" || chart.kind === "bar" || chart.kind === "means") ? { yLabel: chart.yLabel } : {}), ...(chart.kind === "histogram" ? { xLabel: chart.variable, yLabel: "Count" } : {}), ...stripUndefined(style ?? {}) };
  if (untitled) s.title = undefined;
  // A meta-analysis forest plot grows with its rows, so the whole table fits however many studies there are.
  if (chart.kind === "forest" && richForest(chart)) s.height = Math.max(s.height, forestHeight(chart, s));
  // So does the chart of several yes/no variables, one row each.
  if (chart.kind === "prevalence") { const h = prevalenceLayout(chart, s).height; s.height = style?.height ? Math.max(style.height, h) : h; }
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${s.width} ${s.height}`} width={responsive ? "100%" : s.width} height={responsive ? undefined : s.height} role="img" aria-label={s.title ?? chart.title} style={{ maxWidth: s.width, background: "#fff" }}>
      <rect width={s.width} height={s.height} fill="#fff" />
      {body(chart, s)}
    </svg>
  );
});

function stripUndefined<T extends object>(o: T): Partial<T> { return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as Partial<T>; }

/** The height that keeps the chart's own proportions (a forest plot is as tall as its rows need), whatever height the caller assumed. */
export function fitHeight(el: SVGSVGElement, width: number, height: number): number {
  const vb = el.getAttribute("viewBox")?.split(/\s+/).map(Number);
  return vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? Math.round((width * vb[3]) / vb[2]) : height;
}

/** Serialises an SVG element to a standalone file. */
export function svgString(el: SVGSVGElement, width: number, height: number): string {
  height = fitHeight(el, width, height);
  const clone = el.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("width", String(width)); clone.setAttribute("height", String(height));
  clone.removeAttribute("style");
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
}

/** Rasterises the SVG to PNG at `scale` times its size (e.g. 300 dpi for a 96 dpi layout is scale 3.125). */
export async function pngBlob(el: SVGSVGElement, width: number, height: number, scale: number): Promise<Blob> {
  height = fitHeight(el, width, height);
  const svg = svgString(el, width, height);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("render failed")); img.src = url; });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}

export function download(name: string, data: Blob | string, type = "text/plain") {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name.replace(/[^\w.\- ]+/g, "_").slice(0, 120);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

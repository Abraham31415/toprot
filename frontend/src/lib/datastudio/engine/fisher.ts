// Fisher's exact test for a table with two columns and any number of rows (Fisher-Freeman-Halton). Working through every possible table
// is hopeless for more than a few rows, so this walks the network of Mehta and Patel (1983): one row at a time, keeping only how many
// events are used so far, and settling a whole branch as soon as all of it, or none of it, is at least as unlikely as the observed table.

const LF: number[] = [0];
const lnFact = (n: number) => { for (let i = LF.length; i <= n; i++) LF.push(LF[i - 1] + Math.log(i)); return LF[n]; };
const lnChoose = (n: number, k: number) => lnFact(n) - lnFact(k) - lnFact(n - k);

/** Two-sided p: the total probability of every table with these margins that is no more likely than this one. Null when it would take too long. */
export function fisherTwoColumns(table: [number, number][], maxWork = 4e6): number | null {
  const rows = table.filter(([a, b]) => a + b > 0);
  const A = rows.reduce((s, r) => s + r[0], 0), B = rows.reduce((s, r) => s + r[1], 0);
  if (rows.length < 2 || !A || !B) return 1;
  // The column with fewer people is the one counted through.
  const x = rows.map((r) => (A <= B ? r[0] : r[1])), n = rows.map((r) => r[0] + r[1]), m = Math.min(A, B), R = n.length;
  const left = new Array<number>(R + 1).fill(0);
  for (let k = R - 1; k >= 0; k--) left[k] = left[k + 1] + n[k];
  if (n.reduce((s, v) => s + Math.min(v, m) * m, 0) > maxWork * 4) return null;

  // The most and least likely way to finish from row k with s events still to place.
  const most: Float64Array[] = [], least: Float64Array[] = [];
  most[R] = new Float64Array(m + 1).fill(-Infinity); least[R] = new Float64Array(m + 1).fill(Infinity);
  most[R][0] = 0; least[R][0] = 0;
  for (let k = R - 1; k >= 0; k--) {
    most[k] = new Float64Array(m + 1).fill(-Infinity); least[k] = new Float64Array(m + 1).fill(Infinity);
    for (let s = 0; s <= Math.min(m, left[k]); s++) {
      for (let c = Math.max(0, s - left[k + 1]); c <= Math.min(n[k], s); c++) {
        const w = lnChoose(n[k], c);
        if (w + most[k + 1][s - c] > most[k][s]) most[k][s] = w + most[k + 1][s - c];
        if (w + least[k + 1][s - c] < least[k][s]) least[k][s] = w + least[k + 1][s - c];
      }
    }
  }
  const all = lnChoose(left[0], m);
  // Tables as likely as the observed one count too, whatever the rounding in the last digits (the same allowance R makes).
  const limit = x.reduce((s, c, k) => s + lnChoose(n[k], c), 0) + 1e-7;

  let p = 0, work = 0;
  let now = new Map<number, Map<string, [number, number]>>([[m, new Map([["0", [0, 1]]])]]);
  for (let k = 0; k < R; k++) {
    const next: typeof now = new Map();
    for (const [s, paths] of now) for (const [past, count] of paths.values()) {
      for (let c = Math.max(0, s - left[k + 1]); c <= Math.min(n[k], s); c++) {
        if (++work > maxWork) return null;
        const so = past + lnChoose(n[k], c), rest = s - c;
        if (so + most[k + 1][rest] <= limit) { p += count * Math.exp(so + lnChoose(left[k + 1], rest) - all); continue; }
        if (so + least[k + 1][rest] > limit) continue;
        let at = next.get(rest); if (!at) { at = new Map(); next.set(rest, at); }
        const key = so.toFixed(9), same = at.get(key);
        if (same) same[1] += count; else at.set(key, [so, count]);
      }
    }
    now = next;
  }
  return Math.min(1, p);
}

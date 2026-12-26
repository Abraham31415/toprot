// Reading a whole table for one project, past the 1,000 rows the database returns to one request.

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** The most rows read for one project. A review's records run to tens of thousands; this bounds a runaway read. */
export const ALL_ROWS_MAX = 200_000;

/**
 * Every row of a query, read 1,000 at a time (the most the database returns at once). The query must have a stable order (for
 * example by a unique column last), or rows can be skipped or read twice between pages.
 */
export async function allRows<T>(page: (from: number, to: number) => Page<T>, max = ALL_ROWS_MAX): Promise<{ data: T[]; error: unknown }> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await page(from, Math.min(from + 999, max - 1));
    if (error) return { data: out, error };
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { data: out, error: null };
}

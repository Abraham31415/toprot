export function slugify(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return base || "variable";
}

export function uniqueSlug(name: string, taken: Set<string>): string {
  const base = slugify(name);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

/**
 * The slug of each variable in a list. A variable that already has one keeps it, whatever its name now says, because the conceptual
 * framework, planned analyses, Data Studio and questionnaires link to variables by slug; renaming must not break those links. Only a
 * variable without a slug (a new row) gets one from its name, unique against every slug in the list. If two rows hold the same slug
 * (an older duplicate), the first keeps it and the other gets a new one. Rows without a name get "".
 */
export function assignSlugs(rows: { variable_name: string; variable_slug?: string | null }[]): string[] {
  const named = rows.map((r) => !!r.variable_name.trim());
  const out = rows.map(() => "");
  const taken = new Set<string>();
  rows.forEach((r, i) => {
    const s = (r.variable_slug ?? "").trim();
    if (named[i] && s && !taken.has(s)) { taken.add(s); out[i] = s; }
  });
  rows.forEach((r, i) => {
    if (!named[i] || out[i]) return;
    out[i] = uniqueSlug(r.variable_name, taken);
    taken.add(out[i]);
  });
  return out;
}

import { strToU8, zipSync } from "fflate";

// Builds the "publication package": a single ZIP of everything a researcher needs to hand over or archive a study.
// This file is pure (no database or network) so it can be tested; the route gathers the inputs.

export type PackageEntry = { path: string; data: string | Uint8Array; description: string };

/** A safe single path segment: letters, digits, spaces, dots, dashes and underscores only. */
export function safeSegment(name: string, fallback = "file", max = 80): string {
  const s = name.replace(/[^\p{L}\p{N}\s._-]/gu, "").trim().replace(/\s+/g, "_").replace(/^\.+/, "").slice(0, max);
  return s || fallback;
}

/** Makes every path unique by adding -2, -3 ... before the extension, so two files with the same name never overwrite each other. */
export function uniquePaths(entries: PackageEntry[]): PackageEntry[] {
  const seen = new Map<string, number>();
  return entries.map((e) => {
    const key = e.path.toLowerCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1) return e;
    const dot = e.path.lastIndexOf(".");
    const slash = e.path.lastIndexOf("/");
    const hasExt = dot > slash + 1;
    const path = hasExt ? `${e.path.slice(0, dot)}-${n}${e.path.slice(dot)}` : `${e.path}-${n}`;
    return { ...e, path };
  });
}

export function buildReadme(opts: { studyTitle: string; generatedAt: Date; entries: PackageEntry[]; notes: string[] }): string {
  const lines: string[] = [];
  lines.push(`Publication package: ${opts.studyTitle}`);
  lines.push(`Generated ${opts.generatedAt.toISOString().slice(0, 10)} by ToProt.`);
  lines.push("");
  lines.push("Contents");
  for (const e of opts.entries) lines.push(`- ${e.path}: ${e.description}`);
  if (opts.notes.length) {
    lines.push("");
    lines.push("Notes");
    for (const n of opts.notes) lines.push(`- ${n}`);
  }
  lines.push("");
  lines.push("This package is a convenience export. Check every file before submitting or sharing it.");
  return lines.join("\n") + "\n";
}

/** Zips the entries (plus a README.txt) into one archive. Entry order is kept. */
export function buildZip(opts: { studyTitle: string; entries: PackageEntry[]; notes?: string[]; now?: Date }): Uint8Array {
  const entries = uniquePaths(opts.entries);
  const readme = buildReadme({ studyTitle: opts.studyTitle, generatedAt: opts.now ?? new Date(), entries, notes: opts.notes ?? [] });
  const files: Record<string, Uint8Array> = { "README.txt": strToU8(readme) };
  for (const e of entries) files[e.path] = typeof e.data === "string" ? strToU8(e.data) : e.data;
  return zipSync(files, { level: 6 });
}

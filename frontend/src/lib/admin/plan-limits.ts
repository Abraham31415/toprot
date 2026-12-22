// The plan limits page (reorganisation plan, PR 27): which limit columns an administrator may change, how they are shown and entered.
// The database checks the same list and ranges again (admin_set_plan_limit).

export type LimitArea = "data_collection" | "data_studio" | "pdf_library";
export type LimitField = { column: string; label: string; unit: "count" | "mb" | "bool"; nullable?: boolean };

export const LIMIT_AREAS: { area: LimitArea; title: string; fields: LimitField[] }[] = [
  {
    area: "data_collection", title: "Data collection", fields: [
      { column: "max_open_forms", label: "Open forms at once", unit: "count", nullable: true },
      { column: "max_responses_per_month", label: "Responses a month", unit: "count" },
      { column: "max_storage_bytes", label: "Storage (MB)", unit: "mb" },
      { column: "team_tools", label: "Team tools (several collectors, assigning, cross-checking)", unit: "bool" },
      { column: "live_datasets", label: "Live datasets and merging rounds", unit: "bool" },
    ],
  },
  {
    area: "data_studio", title: "Data Studio", fields: [
      { column: "max_datasets_per_project", label: "Datasets per project", unit: "count" },
      { column: "max_rows", label: "Rows per dataset", unit: "count" },
      { column: "max_columns", label: "Variables per dataset", unit: "count" },
      { column: "max_upload_bytes", label: "Largest upload (MB)", unit: "mb" },
      { column: "max_project_storage_bytes", label: "Storage per project (MB)", unit: "mb" },
      { column: "max_versions_per_dataset", label: "Versions per dataset", unit: "count" },
      { column: "max_analyses_per_day", label: "Analyses a day", unit: "count" },
    ],
  },
  {
    area: "pdf_library", title: "PDF library", fields: [
      { column: "max_documents", label: "PDFs", unit: "count" },
      { column: "max_storage_bytes", label: "Storage (MB)", unit: "mb" },
      { column: "max_file_bytes", label: "Largest file (MB, at most 50)", unit: "mb" },
    ],
  },
];

export const fieldOf = (area: string, column: string): LimitField | undefined => LIMIT_AREAS.find((a) => a.area === area)?.fields.find((f) => f.column === column);

/** A stored value in the page's units, for the form. */
export function shownValue(f: LimitField, v: unknown): string {
  if (v === null || v === undefined) return f.nullable ? "" : "";
  if (f.unit === "bool") return v === true ? "1" : "0";
  if (f.unit === "mb") return String(Math.round(Number(v) / 1048576));
  return String(v);
}

/** What the administrator typed, in stored units: a number, null for "no limit" where allowed, or an error. */
export function storedValue(f: LimitField, raw: string): { value: number | null } | { error: string } {
  const t = raw.trim();
  if (!t) return f.nullable ? { value: null } : { error: `Enter a value for ${f.label.toLowerCase()}.` };
  if (f.unit === "bool") return t === "1" || t === "0" ? { value: Number(t) } : { error: "Choose yes or no." };
  const n = Number(t);
  if (!Number.isInteger(n) || n < 0) return { error: `${f.label}: enter a whole number of 0 or more.` };
  return { value: f.unit === "mb" ? n * 1048576 : n };
}

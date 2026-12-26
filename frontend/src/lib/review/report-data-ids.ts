// The review's report tables, as Writing and the downloads name them. Kept apart from report-data.ts, which reads the database.

export type ReviewTable = { title: string; columns: string[]; rows: (string | number | null)[][]; notes?: string[] };
export type ReviewTableId = "included" | "excluded" | "sof";
export const REVIEW_TABLES: readonly { id: ReviewTableId; label: string }[] = [
  { id: "included", label: "Characteristics of included studies" },
  { id: "excluded", label: "Studies excluded at full text, with reasons" },
  { id: "sof", label: "Summary of findings (GRADE)" },
];
export const isReviewTableId = (x: unknown): x is ReviewTableId => x === "included" || x === "excluded" || x === "sof";

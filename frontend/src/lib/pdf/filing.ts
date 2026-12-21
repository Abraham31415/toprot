import type { createClient } from "@/lib/supabase/server";

// Library papers filed under projects (reorganisation plan, PR 8). A PDF is filed under one or more projects in pdf_document_projects,
// each filing with its own reference link and sharing choice. Before that table's migration (20270111090000) a PDF had one link, kept
// on pdf_documents; these readers fall back to it, so nothing breaks while the migration waits to be applied.

type Client = Awaited<ReturnType<typeof createClient>>;

export type Filing = { documentId: string; studyId: string; referenceId: string | null; shared: boolean };

type Row = { document_id: string; study_id: string; reference_id: string | null; shared_with_project: boolean };
const toFiling = (r: Row): Filing => ({ documentId: r.document_id, studyId: r.study_id, referenceId: r.reference_id, shared: r.shared_with_project === true });

/** Whether an error says the filing table is not there yet. */
const missing = (e: { message?: string; code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /pdf_document_projects/.test(e.message ?? ""));

/**
 * The PDFs filed under a project that the caller can read (row-level security decides: their own, or ones shared with the project).
 * `withReference` keeps only filings linked to one of the project's references.
 */
export async function filingsForStudy(db: Client, studyId: string, opts: { withReference?: boolean; limit?: number } = {}): Promise<Filing[]> {
  const limit = opts.limit ?? 500;
  let q = db.from("pdf_document_projects").select("document_id, study_id, reference_id, shared_with_project").eq("study_id", studyId);
  if (opts.withReference) q = q.not("reference_id", "is", null);
  const { data, error } = await q.limit(limit);
  if (!missing(error)) return ((data ?? []) as Row[]).map(toFiling);
  let legacy = db.from("pdf_documents").select("id, study_id, reference_id, shared_with_project").eq("study_id", studyId);
  if (opts.withReference) legacy = legacy.not("reference_id", "is", null);
  const { data: old } = await legacy.limit(limit);
  return ((old ?? []) as { id: string; study_id: string; reference_id: string | null; shared_with_project: boolean }[])
    .map((d) => toFiling({ document_id: d.id, study_id: d.study_id, reference_id: d.reference_id, shared_with_project: d.shared_with_project }));
}

/** Every project each of these PDFs is filed under (that the caller can see), by PDF id. */
export async function filingsForDocuments(db: Client, documentIds: string[]): Promise<Map<string, Filing[]>> {
  const out = new Map<string, Filing[]>();
  if (!documentIds.length) return out;
  const add = (f: Filing) => { const list = out.get(f.documentId) ?? []; list.push(f); out.set(f.documentId, list); };
  for (let i = 0; i < documentIds.length; i += 200) {
    const ids = documentIds.slice(i, i + 200);
    const { data, error } = await db.from("pdf_document_projects").select("document_id, study_id, reference_id, shared_with_project").in("document_id", ids).order("added_at");
    if (missing(error)) {
      const { data: old } = await db.from("pdf_documents").select("id, study_id, reference_id, shared_with_project").in("id", ids).not("study_id", "is", null);
      for (const d of (old ?? []) as { id: string; study_id: string; reference_id: string | null; shared_with_project: boolean }[]) {
        add(toFiling({ document_id: d.id, study_id: d.study_id, reference_id: d.reference_id, shared_with_project: d.shared_with_project }));
      }
      continue;
    }
    for (const r of (data ?? []) as Row[]) add(toFiling(r));
  }
  return out;
}

/** The PDFs filed against one reference of a project, readable by the caller. */
export async function filingsForReference(db: Client, referenceId: string): Promise<Filing[]> {
  const { data, error } = await db.from("pdf_document_projects").select("document_id, study_id, reference_id, shared_with_project").eq("reference_id", referenceId).limit(20);
  if (!missing(error)) return ((data ?? []) as Row[]).map(toFiling);
  const { data: old } = await db.from("pdf_documents").select("id, study_id, reference_id, shared_with_project").eq("reference_id", referenceId).limit(20);
  return ((old ?? []) as { id: string; study_id: string; reference_id: string | null; shared_with_project: boolean }[])
    .map((d) => toFiling({ document_id: d.id, study_id: d.study_id, reference_id: d.reference_id, shared_with_project: d.shared_with_project }));
}

/**
 * The filing a passage of this PDF goes to in an evidence table: the one for `preferStudy` if named, otherwise the first project it was
 * filed under with a reference. Null when no filing has a reference (or the named project has none).
 */
export function evidenceFiling(filings: Filing[], preferStudy?: string | null): Filing | null {
  const linked = filings.filter((f) => f.referenceId);
  if (preferStudy) return linked.find((f) => f.studyId === preferStudy) ?? null;
  return linked[0] ?? null;
}

/**
 * Every filing the caller can see, a page at a time: all of their own PDFs' filings, and filings other people shared with a project they
 * are on. Null before the filing migration, so the caller can fall back to the old single link.
 */
export async function visibleFilings(db: Client, cap = 20_000): Promise<Filing[] | null> {
  const out: Filing[] = [];
  const PAGE = 1000;
  for (let from = 0; from < cap; from += PAGE) {
    const { data, error } = await db.from("pdf_document_projects").select("document_id, study_id, reference_id, shared_with_project")
      .order("added_at").order("document_id").order("study_id").range(from, Math.min(from + PAGE, cap) - 1);
    if (missing(error)) return null;
    out.push(...((data ?? []) as Row[]).map(toFiling));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

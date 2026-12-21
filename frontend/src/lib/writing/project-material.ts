import type { requireProject } from "@/lib/collab/access";
import { filingsForStudy } from "@/lib/pdf/filing";
import { embeddingsEnabled, embedTexts } from "@/lib/pdf/embed";
import { evidenceRefFor } from "@/lib/evidence/model";
import { rowToRef, type RefRow } from "@/lib/refs/convert";
import { rankByWordsAndMeaning } from "./rank";

// A project's own papers as material for the AI writing tools: the Writing editor and the protocol's Background (reorganisation plan,
// PR 11). Server only; read with the user's session, so row-level security decides what is seen.

type Db = Extract<Awaited<ReturnType<typeof requireProject>>, { ok: true }>["supabase"];

export type ProjectRef = { id: string; label: string; title: string; abstract: string; doi: string | null; pmid: string | null; pages: string | null };

/** The project's saved references (its own and those linked from a team library), with abstracts. */
export async function projectReferences(db: Db, studyId: string): Promise<ProjectRef[]> {
  const [{ data: own }, linked] = await Promise.all([
    db.from("study_references").select("*").eq("study_id", studyId).limit(500),
    db.rpc("study_linked_references", { p_study: studyId }),
  ]);
  const rows = [
    ...((own ?? []) as (RefRow & { id: string })[]),
    ...(((linked.data as unknown[] | null) ?? []) as (RefRow & { link_id: string })[]).map((r) => ({ ...r, id: r.link_id })),
  ];
  return rows.map((row) => {
    const e = evidenceRefFor(row);
    return { id: row.id, label: e.label || e.title, title: e.title, abstract: (rowToRef(row).abstract ?? "").trim(), doi: row.doi ?? null, pmid: row.pmid ?? null, pages: row.pages ?? null };
  });
}

/** Saved references with an abstract, ranked against `query` by words and, when embeddings are configured, by meaning. */
export async function rankRefs(query: string, refs: ProjectRef[], opts: { limit: number; minWords?: number; fill?: boolean }): Promise<ProjectRef[]> {
  const items = refs.filter((r) => r.abstract).map((r) => ({ id: r.id, text: `${r.title}\n${r.abstract}`, r }));
  const ranked = await rankByWordsAndMeaning(query, items, { ...opts, embed: embeddingsEnabled() ? embedTexts : null });
  return ranked.map((x) => x.item.r);
}

/** Ready PDFs filed under this project that the user can read, with the saved reference each is linked to (if any). */
export async function projectPdfs(db: Db, studyId: string): Promise<{ id: string; title: string; referenceId: string | null; pageCount: number | null }[]> {
  // Filed under this project (lib/pdf/filing.ts), so a paper filed under several projects is found in each.
  const filed = await filingsForStudy(db, studyId, { limit: 500 });
  const refOf = new Map(filed.map((f) => [f.documentId, f.referenceId]));
  if (!refOf.size) return [];
  const { data } = await db.from("pdf_documents").select("id, title, page_count").in("id", [...refOf.keys()]).eq("status", "ready").limit(100);
  return ((data ?? []) as { id: string; title: string; page_count: number | null }[]).map((d) => ({ id: d.id, title: d.title, referenceId: refOf.get(d.id) ?? null, pageCount: d.page_count ?? null }));
}

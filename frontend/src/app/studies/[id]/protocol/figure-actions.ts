"use server";

import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { UNTRUSTED_SYSTEM_NOTICE, runAiOperation } from "@/lib/ai";
import { callStructured } from "@/lib/ai/structured";
import { paperFrom } from "@/lib/assistant/data";
import { rankWorks } from "@/lib/literature/rank-results";
import { envFromProcess, searchAll } from "@/lib/literature/search";
import { hybridPassages } from "@/lib/pdf/retrieve";
import { FIGURES_SYSTEM, FiguresSchema, buildFiguresUser, neededFields, verifyFigures, type Figure, type FigurePaper } from "@/lib/protocol/figures";
import { SIZE_METHODS, type SizeMethod } from "@/lib/protocol/objective-sample-size";
import { projectPdfs, projectReferences, rankRefs } from "@/lib/writing/project-material";

// "Find published figures" for one objective's sample size (lib/protocol/figures.ts): from the project's saved references and PDFs, or
// from papers a database search finds. Metered as "sample_size_figures", which only the paid plans have; the credit ledger enforces it.
// Nothing is written here: the researcher picks a figure and the section saves it as usual.

export type FiguresResponse = { ok: true; figures: Figure[]; dropped: number; read: number; credits: number } | { ok: false; error: string };

const SAVED_REFS = 12, PASSAGES = 8, FOUND = 15;
const MAX_CHARS = 60_000;
const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
/** A paper with no digit in it has no figure to give. */
const hasNumber = (s: string) => /\d/.test(s);

export async function findFigures(
  studyId: string,
  input: { method: string; objective: string; question?: string | null; from: "saved" | "databases"; words?: string },
  idempotencyKey: string,
): Promise<FiguresResponse> {
  const method = SIZE_METHODS.find((m) => m.id === input?.method)?.id as SizeMethod | undefined;
  const objective = line(input?.objective, 600), question = line(input?.question, 400);
  if (!isUuid(studyId) || !method || !objective || (input.from !== "saved" && input.from !== "databases") || typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 100) return { ok: false, error: "Invalid request." };
  const a = await requireProject(studyId, "write");
  if (!a.ok) return { ok: false, error: a.error };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "AI help is not configured yet (the ANTHROPIC_API_KEY environment variable is missing)." };
  const fields = neededFields(method);
  const [{ data: study }, { data: version }] = await Promise.all([
    a.supabase.from("studies").select("title").eq("id", studyId).maybeSingle(),
    a.supabase.from("protocol_versions").select("study_design").eq("study_id", studyId).order("version_number", { ascending: false }).limit(1).maybeSingle(),
  ]);

  let found: Omit<FigurePaper, "n">[];
  if (input.from === "saved") {
    const query = `${objective} ${question} ${fields.map((f) => f.ask).join(" ")}`;
    const [refs, pdfs] = await Promise.all([projectReferences(a.supabase, studyId), projectPdfs(a.supabase, studyId)]);
    // Only PDFs linked to a saved reference, so a figure taken from one can be cited.
    const linked = pdfs.filter((p) => p.referenceId && refs.some((r) => r.id === p.referenceId));
    const [ranked, passages] = await Promise.all([rankRefs(query, refs, { limit: SAVED_REFS, fill: true }), linked.length ? hybridPassages(a.supabase, query, linked.map((p) => p.id), PASSAGES) : []]);
    const yearOf = (label: string) => Number(/\b(?:19|20)\d{2}\b/.exec(label)?.[0]) || null;
    const linkOf = (r: { doi: string | null; pmid: string | null }) => (r.doi ? `https://doi.org/${r.doi}` : r.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/` : null);
    found = [
      ...passages.flatMap((p) => { const r = refs.find((x) => x.id === linked.find((d) => d.id === p.document_id)?.referenceId); return r ? [{ label: r.label, title: r.title, text: p.text, page: p.page, year: yearOf(r.label), link: linkOf(r), refId: r.id, record: null }] : []; }),
      ...ranked.map((r) => ({ label: r.label, title: r.title, text: r.abstract, year: yearOf(r.label), link: linkOf(r), refId: r.id, record: null })),
    ];
    if (!found.length) return { ok: false, error: "This project has no saved papers with an abstract or a readable PDF yet. Search the databases instead." };
  } else {
    const words = line(input.words, 200);
    if (words.length < 3) return { ok: false, error: "Type a few words to search for." };
    try {
      const about = `${words} ${line(study?.title, 200)}`;
      const r = await searchAll({ keywords: words, page: 1, excludeRetracted: true }, ["pubmed", "europepmc", "openalex"], { ...envFromProcess(), rank: (_s, works) => rankWorks(about, works) });
      found = r.works.map(paperFrom).filter((p) => p !== null).slice(0, FOUND).map((p) => ({ label: p.label, title: p.title, text: p.abstract, year: p.year, link: p.link, refId: null, record: p.record }));
    } catch { return { ok: false, error: "The databases could not be searched right now. Try again in a minute." }; }
    if (!found.length) return { ok: false, error: "No papers with an abstract matched. Try fewer or different words." };
  }

  const papers: FigurePaper[] = [];
  let used = 0;
  for (const p of found) {
    if (!hasNumber(p.text) || used + p.text.length > MAX_CHARS) continue;
    used += p.text.length;
    papers.push({ ...p, n: papers.length + 1 });
  }
  if (!papers.length) return { ok: true, figures: [], dropped: 0, read: 0, credits: 0 };

  const system = FIGURES_SYSTEM + UNTRUSTED_SYSTEM_NOTICE;
  const user = buildFiguresUser({ objective, question, title: line(study?.title, 300), design: line(version?.study_design, 200) }, fields, papers);
  const client = new Anthropic();
  const outcome = await runAiOperation({
    db: createAdminClient(), userId: a.userId, feature: "sample_size_figures", idempotencyKey, studyId,
    inputChars: system.length + user.length, untrustedText: user, timeoutMs: 90_000,
    call: async ({ model, maxOutputTokens, signal }) => {
      const r = await callStructured(client, { model, maxTokens: maxOutputTokens, system, user, schema: FiguresSchema, effort: "medium", signal });
      return { value: verifyFigures(r.value, papers, fields), usage: r.usage };
    },
  });
  if (!outcome.ok) return { ok: false, error: outcome.message };
  return { ok: true, ...outcome.value, read: new Set(papers.map((p) => p.refId ?? p.title)).size, credits: outcome.chargedCredits };
}

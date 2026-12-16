import { NextResponse, type NextRequest } from "next/server";
import { requireProject } from "@/lib/collab/access";
import { isUuid } from "@/lib/collab/roles";
import { limitRequest } from "@/lib/rate-limit";
import { rowToRef, toCslItem, type RefRow } from "@/lib/refs/convert";
import { writeBibtex } from "@/lib/refs/bibtex";
import { writeRis } from "@/lib/refs/ris";
import { OUTPUT_LABELS, type OutputType } from "@/lib/protocol/outputs";
import { buildZip, safeSegment, type PackageEntry } from "@/lib/package/build";
import { collectDataStudio } from "@/lib/package/datastudio";
import { collectManuscripts, MAX_MANUSCRIPTS, type ManuscriptRow } from "@/lib/package/manuscripts";
import { collectQuestionnaires, type QuestionnaireVersionRow } from "@/lib/package/questionnaires";
import { loadStyleServer } from "@/lib/csl/load-server";
import { audit, loadVersionData, projectLimits, usage, type VersionRow } from "@/lib/datastudio/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_OUTPUT_FILES = 40;

/** The publication package for one study: a single ZIP. Anyone who can read the study can download what they can already see. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = limitRequest(req, "study-package", { limit: 6, windowMs: 60_000 });
  if (limited) return limited;

  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "Not found." }, { status: 404, headers: NO_STORE });
  const access = await requireProject(id, "read");
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers: NO_STORE });
  const { supabase, userId } = access;
  const includeData = new URL(req.url).searchParams.get("data") === "1";

  const entries: PackageEntry[] = [];
  const notes: string[] = [];

  const { data: study } = await supabase.from("studies").select("id, title").eq("id", id).single();
  if (!study) return NextResponse.json({ error: "Not found." }, { status: 404, headers: NO_STORE });
  const title = study.title || "Study";

  // References, from the study's own list and any linked from other projects the reader can see.
  const [{ data: own }, { data: linked }] = await Promise.all([
    supabase.from("study_references").select("*").eq("study_id", id).order("display_order", { ascending: true }),
    supabase.rpc("study_linked_references", { p_study: id }),
  ]);
  const rows = [...((own ?? []) as RefRow[]), ...(((linked ?? []) as RefRow[]))];
  if (rows.length) {
    const refs = rows.map(rowToRef);
    entries.push({ path: "references/references.ris", data: writeRis(refs), description: `References in RIS format (${refs.length})` });
    entries.push({ path: "references/references.bib", data: writeBibtex(refs), description: `References in BibTeX format (${refs.length})` });
  } else {
    notes.push("This study has no saved references.");
  }

  // Manuscripts as Word files, formatted with each manuscript's saved citation style. Linked references are cited by their link id.
  try {
    const { data: ms } = await supabase
      .from("manuscripts").select("id, title, style_id, content").eq("study_id", id).order("updated_at", { ascending: false }).limit(MAX_MANUSCRIPTS + 1);
    const items = [
      ...((own ?? []) as (RefRow & { id: string })[]).map((r) => toCslItem(rowToRef(r), r.id)),
      ...((linked ?? []) as (RefRow & { link_id: string })[]).map((r) => toCslItem(rowToRef(r), r.link_id)),
    ];
    const out = await collectManuscripts({
      manuscripts: (ms ?? []) as ManuscriptRow[],
      items,
      loadStyle: (sid) => loadStyleServer(sid),
      loadFigure: async (p) => {
        const { data: blob, error } = await supabase.storage.from("manuscript-figures").download(p);
        return error || !blob ? null : new Uint8Array(await blob.arrayBuffer());
      },
    });
    entries.push(...out.entries);
    notes.push(...out.notes);
  } catch (err) {
    console.error(JSON.stringify({ evt: "package_manuscripts_failed", err: err instanceof Error ? err.message.slice(0, 200) : "unknown" }));
    notes.push("Manuscripts could not be read and were left out.");
  }

  // Saved questionnaires: the latest version of each, as a Word form, an XLSForm and a codebook.
  try {
    const { data: qv } = await supabase
      .from("study_questionnaire_versions")
      .select("questionnaire_id, title, version_number, definition, created_at")
      .eq("study_id", id)
      .order("created_at", { ascending: false })
      .limit(200);
    const out = await collectQuestionnaires((qv ?? []) as QuestionnaireVersionRow[]);
    entries.push(...out.entries);
    notes.push(...out.notes);
  } catch (err) {
    console.error(JSON.stringify({ evt: "package_questionnaires_failed", err: err instanceof Error ? err.message.slice(0, 200) : "unknown" }));
    notes.push("Saved questionnaires could not be read and were left out.");
  }

  // The most recent generated document of each type, across all protocol versions of the study.
  const { data: versions } = await supabase.from("protocol_versions").select("id, version_number").eq("study_id", id);
  const versionNo = new Map((versions ?? []).map((v) => [v.id as string, v.version_number as number]));
  const ids = [...versionNo.keys()];
  if (ids.length) {
    const { data: outs } = await supabase
      .from("generated_outputs")
      .select("protocol_version_id, output_type, file_path, file_format, generated_at")
      .in("protocol_version_id", ids)
      .order("generated_at", { ascending: false })
      .limit(200);
    const latest = new Map<string, NonNullable<typeof outs>[number]>();
    for (const o of outs ?? []) if (!latest.has(o.output_type)) latest.set(o.output_type, o);
    let count = 0;
    for (const o of latest.values()) {
      if (count >= MAX_OUTPUT_FILES) break;
      const { data: blob, error } = await supabase.storage.from("protocol-outputs").download(o.file_path);
      const label = OUTPUT_LABELS[o.output_type as OutputType] ?? o.output_type;
      if (error || !blob) { notes.push(`${label} could not be read and was left out.`); continue; }
      const v = versionNo.get(o.protocol_version_id);
      entries.push({
        path: `protocol/${safeSegment(o.output_type)}.${safeSegment(o.file_format, "bin", 8)}`,
        data: new Uint8Array(await blob.arrayBuffer()),
        description: `${label}${v ? ` (protocol version ${v})` : ""}`,
      });
      count += 1;
    }
    if (!latest.size) notes.push("No protocol documents have been generated yet.");
  } else {
    notes.push("This study has no protocol version yet, so there are no protocol documents.");
  }

  // Data Studio: saved analyses always; the datasets themselves only when asked for. A failure here never blocks the rest.
  try {
    const limits = await projectLimits(id);
    const ds = await collectDataStudio({
      db: supabase as never,
      studyId: id,
      includeData,
      exports: limits.exports,
      loadData: (v) => loadVersionData(v as unknown as VersionRow),
      record: async (format, what) => {
        await usage(id, userId, "export", { method: `${format}:${what}`.slice(0, 60) });
        await audit(id, userId, "ds_export", { format, what });
      },
    });
    entries.push(...ds.entries);
    notes.push(...ds.notes);
  } catch (err) {
    console.error(JSON.stringify({ evt: "package_datastudio_failed", err: err instanceof Error ? err.message.slice(0, 200) : "unknown" }));
    notes.push("Data Studio files could not be read and were left out.");
  }

  if (!entries.length) {
    return NextResponse.json({ error: "There is nothing to include yet. Save references, write a manuscript, save a questionnaire or generate a protocol document first." }, { status: 409, headers: NO_STORE });
  }

  const zip = buildZip({ studyTitle: title, entries, notes });
  const name = `${safeSegment(title, "study", 60)}_package.zip`;
  // Sent as a stream in small pieces: a single large buffer can hit the platform's response size limit.
  const CHUNK = 64 * 1024;
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= zip.byteLength) { controller.close(); return; }
      controller.enqueue(zip.subarray(offset, offset + CHUNK));
      offset += CHUNK;
    },
  });
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name}"`,
      ...NO_STORE,
    },
  });
}

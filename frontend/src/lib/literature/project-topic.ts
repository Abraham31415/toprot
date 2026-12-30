import { requireProject } from "@/lib/collab/access";
import type { ProjectTopic } from "./rank-results";

// Server only. What a project is about, read from its title, research question and objectives, for ordering the searches run from it.
// Null when the caller cannot read the project, so the search is ordered as for anyone else.

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export async function projectTopic(studyId: string): Promise<ProjectTopic | null> {
  try {
    const a = await requireProject(studyId, "read");
    if (!a.ok) return null;
    const [{ data: study }, { data: version }] = await Promise.all([
      a.supabase.from("studies").select("title").eq("id", studyId).maybeSingle(),
      a.supabase.from("protocol_versions").select("id, research_question").eq("study_id", studyId).order("version_number", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const title = clip(study?.title, 300);
    if (!title) return null;
    const { data: objectives } = version ? await a.supabase.from("protocol_objectives").select("description").eq("protocol_version_id", version.id).limit(8) : { data: null };
    return { title, words: [clip(version?.research_question, 500), ...(objectives ?? []).map((o) => clip(o.description, 300))].filter(Boolean).join(" ") };
  } catch {
    return null;
  }
}

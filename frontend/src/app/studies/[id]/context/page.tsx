import { notFound, redirect } from "next/navigation";
import { StudyNav } from "@/components/study-nav";
import { requireProject } from "@/lib/collab/access";
import { CONTEXT_PROMPT_CHARS } from "@/lib/assistant/project-context";
import { ContextEditor } from "./context-editor";

export const metadata = { title: "Project context" };

export default async function ContextPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = await requireProject(id, "read");
  if (!a.ok) { if (a.status === 401) redirect("/login"); notFound(); }
  const db = a.supabase;
  const [{ data: study }, { data: ctx }] = await Promise.all([
    db.from("studies").select("id, title").eq("id", id).single(),
    db.from("project_contexts").select("body, revision, updated_by, updated_at").eq("study_id", id).maybeSingle(),
  ]);
  if (!study) notFound();
  const { data: editor } = ctx?.updated_by ? await db.from("profiles").select("full_name").eq("id", ctx.updated_by).maybeSingle() : { data: null };

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-4xl px-6 py-10">
        <StudyNav studyId={id} active="context" />
        <h1 className="text-xl font-semibold text-navy">Project context</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <p className="mt-3 max-w-3xl text-sm text-navy/65">
          Background every member of this project can read: aims, setting, definitions, decisions and abbreviations. Owners and editors can
          change it. When you ask the AI assistant about this project, it reads the first {CONTEXT_PROMPT_CHARS.toLocaleString("en-GB")} characters
          as background.
        </p>
        {ctx && <p className="type-caption mt-2">Last saved {new Date(ctx.updated_at as string).toLocaleString("en-GB")}{editor?.full_name ? ` by ${editor.full_name}` : ""}.</p>}
        <ContextEditor studyId={id} body={(ctx?.body as string | undefined) ?? ""} revision={(ctx?.revision as number | undefined) ?? 0} canWrite={a.canWrite} />
      </main>
    </div>
  );
}

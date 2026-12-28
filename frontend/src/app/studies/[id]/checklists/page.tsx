import { redirect, notFound } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { createClient } from "@/lib/supabase/server";
import { StudyNav } from "@/components/study-nav";
import { roleOf } from "@/lib/collab/access";
import { can } from "@/lib/collab/roles";
import { checklistsFor, getChecklist, isItemStatus, suggestChecklist, type ItemStatus } from "@/lib/checklists/data";
import { ChecklistEditor, type SavedRow } from "./checklist-editor";
import { outline, type Doc } from "@/lib/writing/doc";
import { Hint } from "@/components/ds/hint";

export const metadata = { title: "Reporting checklists" };

export default async function ChecklistsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ c?: string }> }) {
  const { id: studyId } = await params;
  const { c } = await searchParams;
  const supabase = await createClient();
  // The profile and the project row do not depend on each other, so they load together.
  const [profile, { data: study }] = await Promise.all([getCurrentProfile(), supabase.from("studies").select("id, title").eq("id", studyId).single()]);
  if (!profile) redirect("/login");
  if (!study) notFound();

  const [{ data: version }, { data: rows }, role, { data: manuscripts }] = await Promise.all([
    supabase.from("protocol_versions").select("study_design").eq("study_id", studyId).order("version_number", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("reporting_checklist_items").select("checklist, item_key, status, location, note, updated_at").eq("study_id", studyId),
    roleOf(supabase, studyId),
    supabase.from("manuscripts").select("title, content").eq("study_id", studyId).order("updated_at", { ascending: false }).limit(10),
  ]);
  // Headings of the study's manuscripts, offered when marking where an item is reported.
  const many = (manuscripts ?? []).length > 1;
  const headings = [...new Set((manuscripts ?? []).flatMap((m) => outline(m.content as Doc).map((h) => (many ? `${m.title as string}: ${h.text}` : h.text).slice(0, 200)).filter((t) => t.trim())))].slice(0, 300);
  const suggested = suggestChecklist(version?.study_design as string | null);
  const started = new Set((rows ?? []).map((r) => r.checklist as string));
  const offered = checklistsFor(started);
  const chosen = offered.find((k) => k.id === c) ?? offered.find((k) => k.id === suggested) ?? offered[0];
  const replacement = chosen.supersededBy ? getChecklist(chosen.supersededBy) : undefined;
  const saved: SavedRow[] = (rows ?? [])
    .filter((r) => r.checklist === chosen.id && isItemStatus(r.status))
    .map((r) => ({ key: r.item_key as string, status: r.status as ItemStatus, location: (r.location as string) ?? "", note: (r.note as string) ?? "" }));

  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-5xl px-6 py-10">
        <StudyNav studyId={study.id} active="checklists" />
        <h1 className="text-xl font-semibold text-navy">Reporting checklists</h1>
        <p className="mt-1 text-sm text-navy/65">{study.title}</p>
        <Hint className="mt-2" label="About these checklists">
          <p>Item numbers match the official checklist; read its full wording there before you mark an item.</p>
          {suggested && <p>The suggested checklist comes from the study design in your protocol (&quot;{String(version?.study_design)}&quot;). Choose another if it fits better.</p>}
        </Hint>
        <nav aria-label="Checklists" className="mt-5 flex flex-wrap gap-2">
          {offered.map((k) => (
            <a key={k.id} href={`/studies/${study.id}/checklists?c=${k.id}`} aria-current={k.id === chosen.id ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-sm ${k.id === chosen.id ? "border-cobalt bg-cobalt text-white" : "border-line bg-white text-navy hover:border-cobalt"}`}>
              {k.name}{k.id === suggested ? " (suggested)" : ""}{started.has(k.id) && k.id !== chosen.id ? " ·" : ""}
            </a>
          ))}
        </nav>
        {replacement && (
          <p className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-navy">
            {chosen.name} has been replaced by {replacement.fullName}. Your marks here are kept, and the item numbers are those of the
            2010 statement. For a new report, use <a href={`/studies/${study.id}/checklists?c=${replacement.id}`} className="text-primary underline">{replacement.name}</a>; its items are numbered differently, so mark them afresh.
          </p>
        )}
        <ChecklistEditor studyId={study.id} checklistId={chosen.id} saved={saved} canWrite={can(role, "write")} headings={headings} />
      </main>
    </div>
  );
}

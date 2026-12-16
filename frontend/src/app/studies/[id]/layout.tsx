import { Suspense, type ReactNode } from "react";
import { Breadcrumbs } from "@/components/ds/breadcrumbs";
import { StudyHeaderRow } from "@/components/study-header-row";
import { ShareProjectDialog } from "@/components/collab/share-project-dialog";
import { DeleteProjectDialog } from "@/components/collab/delete-project";
import { createClient } from "@/lib/supabase/server";
import { roleOf } from "@/lib/collab/access";
import { ROLE_LABEL } from "@/lib/collab/roles";

/** Title, access label, Share button and (for the owner) Delete. Its three lookups do not depend on each other, so they run together. */
async function StudyHeader({ id }: { id: string }) {
  const supabase = await createClient();
  const [{ data: study }, role, { count }] = await Promise.all([
    supabase.from("studies").select("title").eq("id", id).single(),
    roleOf(supabase, id),
    supabase.from("project_memberships").select("user_id", { count: "exact", head: true }).eq("study_id", id),
  ]);
  const shownRole = study ? role : null;
  return (
    <>
      <div className="min-w-0 flex-1">
        <Breadcrumbs
          items={[
            { label: "Dashboard", href: "/dashboard" },
            { label: study?.title ?? "Study", href: `/studies/${id}/protocol` },
          ]}
        />
      </div>
      {shownRole && (
        <div className="flex items-center gap-2">
          {shownRole !== "owner" && <span className="rounded-full bg-surface-soft px-2.5 py-0.5 text-xs font-medium text-ink">{ROLE_LABEL[shownRole]} access</span>}
          <ShareProjectDialog studyId={id} role={shownRole} memberCount={count ?? 0} />
          {shownRole === "owner" && study && <DeleteProjectDialog studyId={id} title={study.title} memberCount={count ?? 0} />}
        </div>
      )}
    </>
  );
}

/** Shown while the header loads: the trail's shape without the project title, so the row does not jump. */
function StudyHeaderFallback() {
  return (
    <div className="min-w-0 flex-1">
      <Breadcrumbs items={[{ label: "Dashboard", href: "/dashboard" }, { label: "…" }]} />
    </div>
  );
}

// The header streams in on its own, so opening a project shows the page's loading screen at once instead of waiting here.
export default async function StudyLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      <StudyHeaderRow>
        <Suspense fallback={<StudyHeaderFallback />}>
          <StudyHeader id={id} />
        </Suspense>
      </StudyHeaderRow>
      {children}
    </>
  );
}

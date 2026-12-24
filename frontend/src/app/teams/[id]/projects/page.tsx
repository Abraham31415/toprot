import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/profile";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTeam, teamCan } from "@/lib/collab/teams";
import { ROLE_LABEL } from "@/lib/collab/roles";
import { ProjectPeople } from "./project-tools";
import { NewProjectPanel } from "@/app/dashboard/new-study-form";

export const metadata: Metadata = { title: "Team projects", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TeamProjectsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ design?: string | string[] }> }) {
  const { id } = await params;
  // A design the Study Design Assistant sent back; the new project form checks it is in the design list.
  const { design } = await searchParams;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const t = await getTeam(createAdminClient(), user.id, id);
  if (!t.ok) redirect("/teams");
  const o = t.overview;
  const candidates = o.members.filter((m) => m.user_id !== user.id).map((m) => ({ id: m.user_id, name: m.full_name || "Unnamed", seat: m.seat_type }));
  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-ink-soft">Team members can see that a project exists, its status and how many people are on it. Only the people added to it can open it: its owner, or the team&apos;s owner or an administrator, adds them. You can also move one of your own projects here from its overview page.</p>
      {teamCan(o.your_role, "create_project") && <NewProjectPanel teamId={id} suggestedDesign={typeof design === "string" ? design : undefined} />}
      {o.projects.length === 0 ? <p className="text-sm text-ink-soft">No team projects yet.</p> : (
        <ul className="divide-y divide-line rounded-card border border-line bg-surface">
          {o.projects.map((p) => (
            <li key={p.id} className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-ink">{p.your_role ? <Link href={`/studies/${p.id}`} className="hover:underline">{p.title}</Link> : p.title}</p>
                  <p className="text-sm text-ink-soft">Owner: {p.owner || "Unnamed"}. {p.people} {p.people === 1 ? "person" : "people"}. {p.status}.</p>
                </div>
                <span className="rounded-full bg-surface-soft px-2.5 py-0.5 text-xs font-medium">{p.your_role ? `Your role: ${ROLE_LABEL[p.your_role]}` : "No access"}</span>
              </div>
              {(p.owner_id === user.id || o.your_role === "owner" || o.your_role === "administrator") && <ProjectPeople teamId={id} studyId={p.id} isProjectOwner={p.owner_id === user.id} isTeamOwner={o.your_role === "owner"} candidates={candidates.filter((c) => c.id !== p.owner_id)} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

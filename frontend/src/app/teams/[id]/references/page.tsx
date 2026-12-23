import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/profile";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getLibrary, getTeam, teamCan } from "@/lib/collab/teams";
import { listWritableStudies } from "@/lib/collab/access";
import { LibraryPanel } from "./library-panel";

export const metadata: Metadata = { title: "Team references", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TeamReferencesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const db = createAdminClient();
  const t = await getTeam(db, user.id, id);
  if (!t.ok || !teamCan(t.overview.your_role, "view_dashboard")) redirect(`/teams/${id}/projects`);
  const [library, writable] = await Promise.all([getLibrary(db, user.id, id), listWritableStudies()]);
  return <LibraryPanel teamId={id} userId={user.id} isAdmin={t.overview.your_role === "owner" || t.overview.your_role === "administrator"} library={library} projects={writable} />;
}

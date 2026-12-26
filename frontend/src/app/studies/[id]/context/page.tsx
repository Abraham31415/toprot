import { redirect } from "next/navigation";

// The Project context tab was removed: its aims, setting, abbreviations and definitions live in the protocol builder, and any text a
// project had was copied into its Discussion (supabase/migrations/20270317090000_project_context_to_discussion.sql). Old links land there.
export default async function ContextPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/studies/${id}/discussion`);
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatBytes, getDocuments, getTeam, teamCan } from "@/lib/collab/teams";
import { DocumentsPanel } from "./documents-panel";

export const metadata: Metadata = { title: "Team documents", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function DocumentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const db = createAdminClient();
  const t = await getTeam(db, user.id, id);
  if (!t.ok) redirect("/teams");
  const docs = await getDocuments(db, user.id, id);
  const st = t.overview.stats;
  const limit = st.storage_limit_bytes ?? t.overview.entitlements.max_storage_mb * 1048576;
  const storage = `${st.storage_scope === "shared" ? "Team storage in use" : "Storage in use"}: ${formatBytes(st.storage_bytes)} of ${formatBytes(limit)}`;
  return <DocumentsPanel teamId={id} userId={user.id} role={t.overview.your_role} canUpload={teamCan(t.overview.your_role, "upload_documents")} docs={docs} storage={storage} />;
}

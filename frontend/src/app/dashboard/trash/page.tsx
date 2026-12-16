import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Container, EmptyState, Hint, PageHeader } from "@/components/ds";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSessionUser } from "@/lib/supabase/profile";
import { TrashList, type TrashedProject } from "./trash-list";

export const metadata: Metadata = { title: "Trash", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TrashPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const { data } = await createAdminClient().rpc("study_trash_list", { p_actor: user.id });
  const projects = (Array.isArray(data) ? data : []) as TrashedProject[];

  return (
    <Container width="default">
      <PageHeader title="Trash" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Trash" }]} />
      <div className="flex flex-col gap-4 pb-16">
        <Hint label="How Trash works">
          Deleted projects stay here for 30 days, closed to everyone. Restore one to open it again with everything in it, and with the same people.
          After 30 days a project is deleted for good. Projects in Trash do not count towards your plan&apos;s project limit.
        </Hint>
        {projects.length === 0
          ? <EmptyState icon={Trash2} title="Trash is empty" description="Projects you move to Trash appear here." />
          : <TrashList projects={projects} />}
      </div>
    </Container>
  );
}

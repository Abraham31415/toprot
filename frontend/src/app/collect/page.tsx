import type { Metadata } from "next";
import { getSessionUser } from "@/lib/supabase/profile";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { Container, EmptyState, PageHeader } from "@/components/ds";
import { progressText, type MyForm } from "@/lib/data-collection/collectors";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Data collection", robots: { index: false } };
export const dynamic = "force-dynamic";

// The forms a data collector enters data on, across the projects that invited them.
export default async function CollectPage() {
  const supabase = await createClient();
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fcollect");
  const { data } = await supabase.rpc("dc_my_collection");
  const forms = (data ?? []) as MyForm[];
  return (
    <Container width="default">
      <PageHeader title="Data collection" eyebrow="Collector" lead="Forms you were asked to collect data on." />
      <div className="pb-16">
        {forms.length === 0 ? (
          <EmptyState icon={ClipboardList} title="No forms yet" description="When a research team invites you as a data collector and assigns you a form, it appears here." />
        ) : (
          <ul className="divide-y divide-line rounded-card border border-line bg-surface">
            {forms.map((f) => (
              <li key={f.form_id}>
                <Link href={`/collect/${f.form_id}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-hover">
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">{f.title}</span>
                    <span className="block text-sm text-ink-soft">{f.project} · {progressText(f.entered, f.target)}{f.second_waiting > 0 ? ` · ${f.second_waiting} to enter a second time` : ""}</span>
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${f.paused || f.status !== "open" ? "bg-surface-soft text-ink-soft" : "bg-primary/10 text-primary"}`}>
                    {f.paused ? "Paused" : f.status === "open" ? "Open" : "Closed"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Container>
  );
}

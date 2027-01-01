import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/profile";
import { AssistantView } from "@/components/assistant/assistant-view";
import { cleanQuestion } from "@/lib/assistant/free-question";
import { literatureAccess } from "@/lib/assistant/literature-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { listThreads, loadProjectOptions } from "./actions";

export const metadata = { title: "AI research assistant" };
// A request may run several model passes and tool calls; give it time (each request also has its own shorter cap).
export const maxDuration = 120;

/** `ask` is a question typed on the public page (app/ask/route.ts). It is put in the box and not sent. */
export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ ask?: string | string[] }> }) {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  const [threads, options, access, { ask }] = await Promise.all([listThreads(), loadProjectOptions(), literatureAccess(createAdminClient(), profile.id), searchParams]);
  return (
    <div className="min-h-screen bg-paper">
      <main className="mx-auto max-w-6xl px-3 py-6 sm:px-6">
        <h1 className="text-xl font-semibold text-navy">AI research assistant</h1>
        <div className="mt-5"><AssistantView initialThreads={threads} options={options} literature={access.state} initialQuestion={cleanQuestion(ask, 1000)} /></div>
      </main>
    </div>
  );
}

import Link from "next/link";
import { Badge } from "./ui";
import { BLOCK_REASONS, type Priority } from "@/lib/leads/types";

// Small pieces shared by the lead pages.

const TABS = [["/admin/leads", "Leads"], ["/admin/leads/find", "Find"], ["/admin/leads/import", "Import"], ["/admin/leads/checks", "Checks"], ["/admin/leads/drafts", "Drafts"], ["/admin/leads/campaigns", "Campaigns"], ["/admin/leads/results", "Results"], ["/admin/leads/settings", "Sources and rules"]] as const;

export function LeadTabs({ current }: { current: string }) {
  return (
    <nav aria-label="Lead engine" className="mt-4 flex flex-wrap gap-2">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={current === href ? "page" : undefined}
          className={`rounded-full border px-3 py-1 text-xs font-medium ${current === href ? "border-primary bg-primary text-white" : "border-line-strong bg-surface text-ink hover:border-primary"}`}>{label}</Link>
      ))}
    </nav>
  );
}

export function PriorityBadge({ priority, score }: { priority: Priority; score: number }) {
  const tone = priority === "high" ? "success" : priority === "medium" ? "info" : priority === "low" ? "neutral" : "danger";
  return <Badge tone={tone}>{score}</Badge>;
}

export function ContactBadge({ reason }: { reason: string | null }) {
  return reason ? <Badge tone={reason === "excluded" || reason === "suppressed" ? "danger" : "warning"}>{BLOCK_REASONS[reason] ?? reason}</Badge> : <Badge tone="success">Can be contacted</Badge>;
}

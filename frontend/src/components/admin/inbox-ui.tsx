import { Badge } from "./ui";

// Shapes returned by the support inbox functions, and how a sent email's delivery is shown.

export type ThreadRow = {
  id: string; subject: string; contact_email: string; contact_name: string | null; user_id: string | null; status: string; unread: boolean;
  message_count: number; last_message_at: string; last_direction: "in" | "out" | null; mailbox: string | null; snippet: string | null; last_delivery: string | null;
};
export type ThreadList = { total: number; rows: ThreadRow[]; counts: { open: number; closed: number; spam: number; unread: number } };

export function deliveryBadge(status: string | null) {
  if (status === "provider_accepted") return <Badge tone="success">Sent</Badge>;
  if (status === "failed") return <Badge tone="danger">Not sent</Badge>;
  if (status === "not_configured") return <Badge tone="warning">Not sent: email not set up</Badge>;
  if (status === "sending") return <Badge tone="neutral">Sending (unconfirmed)</Badge>;
  return null;
}

export type ThreadMessage = {
  id: string; direction: "in" | "out"; from_email: string; from_name: string | null; to_email: string; subject: string; body: string;
  attachments: { name: string; type: string; size: number }[]; truncated: boolean; created_at: string;
  delivery_status: string | null; delivery_error: string | null; sent_by_email: string | null;
};
export type ThreadDetail = {
  thread: { id: string; subject: string; contact_email: string; contact_name: string | null; mailbox: string | null; status: "open" | "closed" | "spam"; created_at: string; last_message_at: string; message_count: number };
  user: { id: string; email: string; name: string | null } | null;
  messages: ThreadMessage[];
};

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

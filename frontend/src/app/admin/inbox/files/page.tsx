import Link from "next/link";
import { Paperclip } from "lucide-react";
import { fileSize } from "@/components/admin/inbox-ui";
import { DeleteFileButton, FileUploadForm } from "@/components/admin/inbox-forms";
import { Badge, Notice, PageTitle, Section, Table } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/auth";
import { dateTime } from "@/lib/admin/format";
import { loadReport } from "@/lib/admin/load";
import { adminTimeZone } from "@/lib/admin/range";
import { ALLOWED_EXTENSIONS, type StoredFile } from "@/lib/support/files";

export const metadata = { title: "Files for emails" };

// Files kept for attaching to emails from the inbox and the admin inbox connector. Each is checked once after upload (type from its
// first bytes, size and SHA-256), and checked again against that SHA-256 when an email carrying it is sent.
export default async function SupportFilesPage() {
  const s = await requireAdmin();
  const tz = adminTimeZone();
  const r = await loadReport<StoredFile[] | null>(s, "admin_support_files", { p_limit: 200 });
  const files = r.data ?? [];
  const readOnly = s.role === "viewer";

  return (
    <>
      <p className="type-support"><Link href="/admin/inbox" className="text-primary hover:underline">Inbox</Link> / Files for emails</p>
      <PageTitle title="Files for emails" lead="Files you can attach to a reply or a new email, here or through the admin inbox connector. Up to 5 files and 15 MB per email." />
      {r.error && <Notice tone={r.setup ? "setup" : "danger"} title="Files could not be loaded">{r.setup ? "Run the SQL in migration 20270307090000_support_email_files.sql in Supabase, then reload." : r.error}</Notice>}
      {!readOnly && (
        <Section title="Add a file">
          <div className="max-w-xl"><FileUploadForm accept={ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(",")} /></div>
        </Section>
      )}
      <Section title="Files">
        <Table caption="Files for emails" head={["File", "Added", ""]} empty="No files yet."
          rows={files.map((f) => [
            <span key="n" className="flex min-w-0 items-start gap-1.5"><Paperclip className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
              <span className="min-w-0 break-words"><span className="font-medium text-ink">{f.name}</span>
                <span className="block text-xs text-ink-muted">{f.size ? fileSize(f.size) : "Waiting for upload"} · {f.source === "connector" ? "from the connector" : "from the console"}</span></span></span>,
            <span key="d" className="flex flex-col gap-1"><span>{dateTime(f.created_at, tz)}</span>{f.status === "pending" && <Badge tone="warning">Not checked yet</Badge>}</span>,
            readOnly ? null : <DeleteFileButton key="x" id={f.id} name={f.name} />,
          ])} />
      </Section>
    </>
  );
}

import { FileCode, FileSpreadsheet, FileText, Library, type LucideIcon } from "lucide-react";

// Plain icons beside buttons and labels that name an outside app or its file type (Word, Excel, Kobo/ODK XLSForm, REDCap,
// Stata, Zotero). Most of these companies do not let other apps show their logos, so ToProt uses a neutral symbol for the kind
// of file or library instead. Decorative: the name always sits beside the icon.

export type ServiceKind = "word" | "spreadsheet" | "script" | "zotero";

const ICONS: Record<ServiceKind, LucideIcon> = { word: FileText, spreadsheet: FileSpreadsheet, script: FileCode, zotero: Library };

export function ServiceIcon({ kind, className = "h-3.5 w-3.5" }: { kind: ServiceKind; className?: string }) {
  const Icon = ICONS[kind];
  return <Icon className={`flex-none ${className}`} aria-hidden="true" />;
}

/** The icon for a file format described in words, such as "Word (.docx)" or "CSV (REDCap data dictionary)"; null when none fits. */
export function formatKind(format: string): ServiceKind | null {
  if (/stata|do-file|\.do\b|python|\.py\b|r script|\.r\b/i.test(format)) return "script";
  if (/word|\.docx/i.test(format)) return "word";
  if (/excel|xlsx|xlsform|csv|redcap|kobo|odk/i.test(format)) return "spreadsheet";
  return null;
}

import type { ExportFormat } from "@/app/studies/[id]/data/actions";
import { createAdminClient } from "@/lib/supabase/admin";

// Export events for the admin Data collection page (reorganisation plan, PR 26): only the area and the format, never what was exported.

export type ExportArea = "data_studio" | "questionnaire";
/** The files of the Questionnaire Builder (recordToolExport() in app/tools/actions.ts). */
type QuestionnaireFormat = "xlsform" | "redcap" | "codebook" | "docx";

/**
 * Every format that is counted. ExportFormat is what Data Studio's authorizeExport() takes: a new format there that is missing here fails
 * the type check, instead of being left out of the count without a word.
 */
const COUNTED: Record<ExportFormat | QuestionnaireFormat, true> = {
  csv: true, svg: true, png: true, python: true, xlsx: true, dta: true, sav: true, r: true, do: true,
  xlsform: true, redcap: true, codebook: true, docx: true,
};
const FORMATS = new Set(Object.keys(COUNTED));

export async function recordExport(userId: string | null, area: ExportArea, format: string): Promise<void> {
  if (!FORMATS.has(format)) return;
  try {
    await createAdminClient().from("product_events").insert({ event: "export", user_id: userId, authenticated: !!userId, props: { area, format } });
  } catch { /* Counting must never stop an export. */ }
}

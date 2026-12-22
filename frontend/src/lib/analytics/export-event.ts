import { createAdminClient } from "@/lib/supabase/admin";

// Export events for the admin Data collection page (reorganisation plan, PR 26): only the area and the format, never what was exported.

export type ExportArea = "data_studio" | "questionnaire";
const FORMATS = new Set(["csv", "svg", "png", "python", "xlsform", "redcap", "codebook", "docx"]);

export async function recordExport(userId: string | null, area: ExportArea, format: string): Promise<void> {
  if (!FORMATS.has(format)) return;
  try {
    await createAdminClient().from("product_events").insert({ event: "export", user_id: userId, authenticated: !!userId, props: { area, format } });
  } catch { /* Counting must never stop an export. */ }
}

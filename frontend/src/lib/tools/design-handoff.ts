import type { DesignAnswers, DesignId } from "@/lib/builders/designs";

/**
 * The Study Design Assistant can be opened from a study design picker and hand its best-fitting design back. The picker's page is sent
 * as `?return=`, and the assistant links back to it with `?design=`. The picker only pre-selects the design: nothing is saved until the
 * person creates the project or confirms the change.
 */

export const DESIGN_ASSISTANT_PATH = "/tools/study-design-assistant";

/** Pages that have a design picker. A return path must start with one of these, so the link can never lead off the site. */
const RETURN_PREFIXES = ["/dashboard?", "/teams/", "/studies/"];

/** The dashboard holding a project title (lib/protocol/start-title.ts), with its query as URLSearchParams writes it. */
const TITLED = /^\/dashboard\?title=[A-Za-z0-9*\-._+%&=]*$/;

/** The return path if it is one of our picker pages, otherwise null. */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (TITLED.test(raw)) return raw.length <= 2000 ? raw : null;
  if (raw.length > 200) return null;
  // Only letters, digits and the characters a path and a simple query need, so no scheme, host, space or backslash gets through.
  if (!/^[A-Za-z0-9/_\-?=&]+$/.test(raw) || raw.startsWith("//")) return null;
  if (raw !== "/dashboard" && !RETURN_PREFIXES.some((p) => raw.startsWith(p))) return null;
  return raw;
}

/** The link to the assistant from a picker on `returnPath`. */
export function designAssistantHref(returnPath: string): string {
  return `${DESIGN_ASSISTANT_PATH}?return=${encodeURIComponent(returnPath)}`;
}

/** The picker's page with the suggested design added, keeping any query it already had. */
export function returnWithDesign(returnPath: string, design: string): string {
  const [path, query = ""] = returnPath.split("?");
  const params = new URLSearchParams(query);
  params.set("design", design);
  return `${path}?${params.toString()}`;
}

/** The design in the picker's list (STUDY_DESIGN_OPTIONS) that matches the assistant's broader design. A test checks each is listed. */
export function listedDesignFor(id: DesignId, a: Pick<DesignAnswers, "aim" | "followup">): string {
  switch (id) {
    case "cross-sectional": return a.aim === "describe" ? "Descriptive cross-sectional study" : "Analytical cross-sectional study";
    case "case-control": return "Case-control study";
    case "cohort": return a.followup === "short" ? "Retrospective cohort study" : "Prospective cohort study";
    case "rct": return "Randomised controlled trial (parallel group)";
    case "diagnostic": return "Diagnostic accuracy study";
    case "qualitative": return "Qualitative descriptive study";
    case "mixed": return "Convergent parallel mixed-methods study";
    case "review": return "Systematic review";
  }
}

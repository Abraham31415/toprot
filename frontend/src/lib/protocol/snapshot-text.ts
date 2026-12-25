import { countryName, siteRegion } from "./sites";
import { designDetailLines } from "./design-details";
import type { QualitySnapshot } from "./quality";

// The protocol so far as plain lines for an AI prompt: shared by the field suggestions and the methods help.

/** With two or more sites: each site's country and planned participants, so methods text can describe recruitment per site. */
function siteSizeLines(s: QualitySnapshot): string[] {
  const sites = (s.sites ?? []).filter((x) => x.name);
  if (sites.length < 2) return [];
  return ["Study sites:", ...sites.map((x) => `  - ${x.name}${x.country ? ` (${countryName(x.country)})` : ""}${x.sample_size ? `: ${x.sample_size} planned participants` : ""}`)];
}

export function protocolSnapshotText(s: QualitySnapshot): string {
  const v = (x: string | undefined) => (x && x.trim() ? x.trim() : "(not written yet)");
  const lines = [
    `Study title: ${v(s.study_title)}`,
    `Study design: ${v(s.study_design)}`,
    `Site: ${v(s.site)}`,
    ...(s.sites?.[0]?.country ? [`Country and region of the first site: ${countryName(s.sites[0].country)}, ${siteRegion(s.sites[0])}`] : []),
    ...siteSizeLines(s),
    `Research question: ${v(s.research_question)}`,
    "Objectives:",
    ...(s.objectives.filter((o) => o.description.trim()).length
      ? s.objectives.filter((o) => o.description.trim()).map((o) => `  - [${o.objective_type === "primary" ? "general/primary" : "specific/secondary"}] ${o.description}`)
      : ["  (none yet)"]),
    `Target population: ${v(s.target_population)}`,
    `Setting: ${v(s.setting)}`,
    `Inclusion criteria: ${s.inclusion_criteria.filter((c) => c.trim()).join("; ") || "(none yet)"}`,
    `Exclusion criteria: ${s.exclusion_criteria.filter((c) => c.trim()).join("; ") || "(none yet)"}`,
    "Variables:",
    ...(s.variables.filter((x) => x.variable_name.trim()).length
      ? s.variables.filter((x) => x.variable_name.trim()).map((x) => `  - ${x.variable_name} (${x.variable_type}, ${x.role}${x.unit ? `, ${x.unit}` : ""})`)
      : ["  (none yet)"]),
    `Statistical methods: ${v(s.statistical_methods)}`,
    // Earlier drafts only: the builder no longer asks for a separate primary analysis or data sources.
    ...(s.primary_analysis?.trim() ? [`Primary analysis: ${s.primary_analysis}`] : []),
    `Sample size design: ${s.sample_size_inputs?.design_type ?? "(not chosen)"}`,
    `Calculated sample size: ${s.calculated_sample_size ?? "(not calculated)"}`,
    `Data collection methods: ${v(s.data_collection_methods)}`,
    ...(s.data_sources?.trim() ? [`Data sources: ${s.data_sources}`] : []),
    `Data management plan: ${v(s.data_management_plan)}`,
    `Ethical approval body: ${v(s.ethical_approval_body)}`,
    `Consent process: ${v(s.consent_process)}`,
    ...designDetailLines(s.study_design, s.design_details),
  ];
  return lines.join("\n");
}

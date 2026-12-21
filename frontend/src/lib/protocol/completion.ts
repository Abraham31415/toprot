import { visibleSections, type QualitySnapshot, type SectionKey } from "./quality";
import { fieldsForDesign, needsSampleSizeCalculation } from "./design-details";
import { BACKGROUND_FIELDS } from "./background";

// Protocol completion tracking. "Complete" means the required fields of a section are filled
// in. It says nothing about whether the content is good; the quality checks cover consistency.

export interface SectionCompletion {
  key: SectionKey;
  filled: number;
  total: number;
  complete: boolean;
  /** Human-readable list of what is still missing in this section. */
  missing: string[];
}

export interface ProtocolCompletion {
  sections: SectionCompletion[];
  filled: number;
  total: number;
  /** Whole-number percentage of required items filled, 0 to 100. */
  percent: number;
  completeSections: number;
}

const has = (s: string | null | undefined) => !!s && s.trim().length > 0;

type Item = [label: string, done: boolean];

function itemsFor(key: SectionKey, s: QualitySnapshot): Item[] {
  switch (key) {
    case "identity":
      return [
        ["study title", has(s.study_title)],
        ["study design", has(s.study_design)],
      ];
    case "background":
      // The four parts every protocol states; the burden figures and the scope are optional.
      return BACKGROUND_FIELDS.filter((f) => f.required).map((f): Item => [f.label.toLowerCase(), has(s.background?.[f.key])]);
    case "objectives":
      return [
        ["research question", has(s.research_question)],
        ["at least one objective", s.objectives.some((o) => has(o.description))],
      ];
    case "population":
      return [
        ["target population", has(s.target_population)],
        ["setting", has(s.setting)],
        ["at least one inclusion criterion", s.inclusion_criteria.some(has)],
      ];
    case "design": {
      // Only the fields this design needs, and of those only the ones marked required. No design chosen yet: one item, choosing it.
      const fields = fieldsForDesign(s.study_design);
      if (!fields.length) return [["a study design (chosen in Study identity)", false]];
      return fields.filter((f) => f.required).map((f): Item => [f.label.toLowerCase(), has(s.design_details?.[f.key])]);
    }
    case "variables":
      return [["at least one variable", s.variables.some((v) => has(v.variable_name))]];
    case "statistics":
      return [
        ["statistical methods", has(s.statistical_methods)],
        ["primary analysis", has(s.primary_analysis)],
      ];
    case "sample_size":
      // Qualitative studies, case reports and reviews do not calculate a sample size; the section is then optional.
      if (!needsSampleSizeCalculation(s.study_design)) return [];
      return [["a calculated sample size", s.calculated_sample_size !== null && s.calculated_sample_size !== undefined]];
    case "data_collection":
      return [
        ["data collection methods", has(s.data_collection_methods)],
        ["data sources", has(s.data_sources)],
        ["data management plan", has(s.data_management_plan)],
      ];
    case "ethics":
      return [
        ["ethical approval body", has(s.ethical_approval_body)],
        ["consent process", has(s.consent_process)],
      ];
  }
}

export function computeCompletion(snapshot: QualitySnapshot): ProtocolCompletion {
  // Only the sections this design uses count; a case report is not marked incomplete for having no statistical plan.
  const sections = visibleSections(snapshot.study_design).map((key): SectionCompletion => {
    const items = itemsFor(key, snapshot);
    const filled = items.filter(([, done]) => done).length;
    return {
      key,
      filled,
      total: items.length,
      complete: filled === items.length,
      missing: items.filter(([, done]) => !done).map(([label]) => label),
    };
  });
  const filled = sections.reduce((n, s) => n + s.filled, 0);
  const total = sections.reduce((n, s) => n + s.total, 0);
  return {
    sections,
    filled,
    total,
    percent: total === 0 ? 0 : Math.round((filled / total) * 100),
    completeSections: sections.filter((s) => s.complete).length,
  };
}

/**
 * Suggested values for the protocol builder's searchable dropdowns. Every field that uses these still accepts free text,
 * so a value missing here is never blocked: the lists save typing and keep wording consistent, nothing more.
 */

import type { DesignType } from "./sample-size";

export type OptionGroup = { group: string; options: readonly string[] };

export const STUDY_DESIGN_OPTIONS: readonly OptionGroup[] = [
  {
    group: "Observational: descriptive",
    options: [
      "Descriptive cross-sectional study",
      "Case report",
      "Case series",
      "Ecological study",
      "Audit / service evaluation",
    ],
  },
  {
    group: "Observational: analytical",
    options: [
      "Analytical cross-sectional study",
      "Prospective cohort study",
      "Retrospective cohort study",
      "Ambidirectional cohort study",
      "Case-control study",
      "Nested case-control study",
      "Case-cohort study",
      "Case-crossover study",
      "Longitudinal (panel) study",
    ],
  },
  {
    group: "Experimental",
    options: [
      "Randomised controlled trial (parallel group)",
      "Cluster randomised controlled trial",
      "Crossover randomised controlled trial",
      "Factorial randomised controlled trial",
      "Non-inferiority randomised controlled trial",
      "Equivalence randomised controlled trial",
      "Stepped-wedge cluster randomised trial",
      "Pilot / feasibility trial",
      "Quasi-experimental study (non-randomised controlled)",
      "Before-and-after (pre-post) study",
      "Interrupted time series",
      "Single-arm trial",
    ],
  },
  {
    group: "Diagnostic and prognostic",
    options: [
      "Diagnostic accuracy study",
      "Prognostic / prediction model development study",
      "Prediction model validation study",
      "Screening study",
      "Method comparison (agreement) study",
    ],
  },
  {
    group: "Qualitative",
    options: [
      "Qualitative descriptive study",
      "Phenomenological study",
      "Grounded theory study",
      "Ethnographic study",
      "Qualitative case study",
      "Narrative inquiry",
    ],
  },
  {
    group: "Mixed methods",
    options: [
      "Convergent parallel mixed-methods study",
      "Explanatory sequential mixed-methods study",
      "Exploratory sequential mixed-methods study",
      "Embedded mixed-methods study",
    ],
  },
  {
    group: "Secondary data",
    options: [
      "Secondary data analysis",
      "Retrospective record review",
    ],
  },
  {
    group: "Evidence synthesis and other",
    options: [
      "Systematic review",
      "Systematic review and meta-analysis",
      "Scoping review",
      "Narrative review",
      "Economic evaluation (cost-effectiveness)",
      "Validation study of a questionnaire / tool",
      "Implementation research",
      "Laboratory-based study",
    ],
  },
];

// Study sites are searched worldwide (lib/protocol/sites.ts, reorganisation plan PR 9). These Ugandan hospitals are offered as well only
// for a site in Uganda, since the worldwide registry does not list every hospital there.
export const UGANDA_SITE_OPTIONS: readonly OptionGroup[] = [
  {
    group: "National referral hospitals and institutes (Uganda)",
    options: [
      "Mulago National Referral Hospital",
      "Kiruddu National Referral Hospital",
      "Kawempe National Referral Hospital",
      "Mulago Specialised Women and Neonatal Hospital",
      "Butabika National Referral Mental Hospital",
      "Uganda Heart Institute",
      "Uganda Cancer Institute",
      "Makerere University Lung Institute",
      "Infectious Diseases Institute, Makerere University",
    ],
  },
  {
    group: "Regional referral hospitals (Uganda)",
    options: [
      "Arua Regional Referral Hospital",
      "Entebbe Regional Referral Hospital",
      "Fort Portal Regional Referral Hospital",
      "Gulu Regional Referral Hospital",
      "Hoima Regional Referral Hospital",
      "Jinja Regional Referral Hospital",
      "Kabale Regional Referral Hospital",
      "Lira Regional Referral Hospital",
      "Masaka Regional Referral Hospital",
      "Mbale Regional Referral Hospital",
      "Mbarara Regional Referral Hospital",
      "Moroto Regional Referral Hospital",
      "Mubende Regional Referral Hospital",
      "Naguru Regional Referral Hospital",
      "Soroti Regional Referral Hospital",
    ],
  },
  {
    group: "Private not-for-profit and other hospitals (Uganda)",
    options: [
      "Mengo Hospital",
      "St. Francis Hospital Nsambya",
      "Lubaga Hospital",
      "St. Mary's Hospital Lacor",
      "Kibuli Muslim Hospital",
      "Ruharo Mission Hospital (Ruharo Eye Centre)",
      "Kagando Hospital",
      "Kuluva Hospital",
      "CoRSU Rehabilitation Hospital",
    ],
  },
];

/** The units and settings within a site, with no country attached (the Setting field). */
export const SETTING_UNIT_OPTIONS: readonly OptionGroup[] = [
  {
    group: "Hospital units and clinics",
    options: [
      "Eye clinic",
      "Outpatient department",
      "Medical wards",
      "Surgical wards",
      "Paediatric wards",
      "Neonatal intensive care unit (NICU)",
      "Intensive care unit (ICU)",
      "Antenatal clinic",
      "HIV clinic",
      "Diabetes clinic",
      "Chest / pulmonology clinic",
      "Emergency department",
      "Community / household setting",
      "Primary / secondary schools",
    ],
  },
];

/** Ethics committees offered as suggestions only when a study site is in Uganda; any other committee is typed (and remembered). */
export const UGANDA_ETHICS_OPTIONS: readonly OptionGroup[] = [
  {
    group: "Research ethics committees (Uganda)",
    options: [
      "Makerere University School of Medicine Research and Ethics Committee (SOMREC)",
      "Makerere University School of Health Sciences Research and Ethics Committee (SHSREC)",
      "Makerere University School of Biomedical Sciences Research and Ethics Committee",
      "Makerere University School of Public Health Research and Ethics Committee",
      "Mulago Hospital Research and Ethics Committee",
      "Mbarara University of Science and Technology Research Ethics Committee (MUST REC)",
      "Gulu University Research Ethics Committee",
      "Lacor Hospital Institutional Research and Ethics Committee",
      "Mengo Hospital Research Ethics Committee",
      "Uganda Virus Research Institute Research and Ethics Committee",
      "Kampala International University Research Ethics Committee",
    ],
  },
  {
    group: "National registration",
    options: ["Uganda National Council for Science and Technology (UNCST)"],
  },
];

export const ANALYSIS_SOFTWARE_OPTIONS: readonly OptionGroup[] = [
  {
    group: "Statistical",
    options: ["Stata", "R", "SPSS", "SAS", "Python", "Epi Info", "EpiData", "GraphPad Prism", "MedCalc", "jamovi", "JASP", "Microsoft Excel"],
  },
  { group: "Qualitative", options: ["NVivo", "ATLAS.ti", "MAXQDA", "Dedoose"] },
  { group: "Evidence synthesis", options: ["RevMan", "Covidence", "Rayyan"] },
];

export const SIGNIFICANCE_OPTIONS: readonly OptionGroup[] = [
  { group: "Common choices", options: ["0.05", "0.01", "0.10", "0.001"] },
];

const TRIAL_DESIGN = /trial|randomi[sz]ed|rct|experimental|quasi|pre-post|before-and-after|interrupted time/i;

/**
 * Trials name objectives primary and secondary; most observational protocols, including those reviewed by East African RECs, use
 * general and specific. The stored value is the same either way (primary = general, secondary = specific); only the wording changes.
 */
export function objectiveLabels(studyDesign: string): { primary: string; secondary: string } {
  return TRIAL_DESIGN.test(studyDesign)
    ? { primary: "Primary", secondary: "Secondary" }
    : { primary: "General", secondary: "Specific" };
}

/**
 * The sample-size formula that usually fits a study design, used only to preselect the calculator when nothing has been
 * calculated yet. Returns null when there is no safe default (the person then chooses).
 */
export function sampleSizeDesignFor(studyDesign: string): DesignType | null {
  const d = studyDesign.toLowerCase();
  if (!d.trim()) return null;
  if (/diagnostic|screening|sensitivity/.test(d)) return "sensitivity_specificity";
  if (/cohort/.test(d)) return "cohort_rr";
  if (/analytical cross-sectional|analytic cross-sectional/.test(d)) return "cross_sectional_or";
  if (/cross-sectional|cross sectional|prevalence|descriptive/.test(d)) return "single_proportion";
  if (/pre-post|before-and-after|crossover/.test(d)) return "paired_means";
  if (/randomi[sz]ed|trial/.test(d)) return "two_proportions";
  return null;
}

import { METHODS } from "@/lib/datastudio/engine/registry";
import { SOURCE_INFO, SOURCE_ORDER } from "@/lib/literature/types";
import { STUDY_DESIGN_OPTIONS } from "@/lib/protocol/options";
import { CALCULATORS } from "@/lib/tools/registry";
import { JOURNALS } from "@/lib/writing/journals";

// The numbers on the homepage. Each is counted from the lists the app itself works from, so adding a calculator or a method changes the
// page too. The list of citation styles is too long to load for one number, so its length is written here, and
// lib/features/__tests__/first-screen.test.ts compares it with the list.

/** The databases ToProt searches itself: the Literature page's, and the trial register a systematic review searches (lib/review/trial-register.ts). */
export const DATABASES = [...SOURCE_ORDER.map((s) => SOURCE_INFO[s].name), "ClinicalTrials.gov"];

export const NUMBERS = {
  databases: DATABASES.length,
  /** Calculators and planners that open without an account. */
  freeTools: CALCULATORS.filter((c) => !c.requiresAccount).length,
  designs: STUDY_DESIGN_OPTIONS.flatMap((g) => g.options).length,
  methods: METHODS.length,
  styles: 10_869,
  /** Journals whose style, limits and extra sections the manuscript is checked against. */
  journals: JOURNALS.length,
};

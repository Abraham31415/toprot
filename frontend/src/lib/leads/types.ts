// Shared names for the lead engine. The database checks the same lists (supabase/migrations/20270102090000_lead_engine.sql).

export const POSITIONS = {
  masters_student: "Master's student",
  phd_candidate: "PhD student or candidate",
  early_career_researcher: "Early-career researcher",
  research_assistant: "Research assistant or associate",
  lecturer_supervisor: "Lecturer or supervisor",
  biomedical_researcher: "Biomedical researcher",
  public_health_researcher: "Public health researcher",
  other: "Other or unknown",
} as const;
export type Position = keyof typeof POSITIONS;

export const BASES = {
  consent: "Consent",
  legitimate_interest: "Legitimate interest",
  existing_relationship: "Existing relationship",
} as const;
export type Basis = keyof typeof BASES;

export const SOURCE_KINDS = {
  csv: "CSV list",
  provider: "Authorized data provider",
  api: "Official API",
  form: "Sign-up or consent form",
  referral: "Referral",
  other: "Other",
} as const;
export type SourceKind = keyof typeof SOURCE_KINDS;

export const FACT_KINDS = { verified: "Verified (has a link)", reported: "Reported by the source", inferred: "Inferred by software" } as const;
export type FactKind = keyof typeof FACT_KINDS;
export const FACT_CATEGORIES = { publication: "Publication", project: "Research project", interest: "Research interest", role: "Role", other: "Other" } as const;
export type FactCategory = keyof typeof FACT_CATEGORIES;

export const VERIFICATION = { unverified: "Not checked", valid: "Valid", invalid: "Invalid", risky: "Risky", unknown: "Unknown" } as const;
export type Verification = keyof typeof VERIFICATION;

export const BLOCK_REASONS: Record<string, string> = {
  excluded: "Excluded",
  suppressed: "On the suppression list",
  already_user: "Already has a ToProt account",
  basis_not_allowed: "Legal basis not allowed in this country",
  consent_not_recorded: "Consent date not recorded",
  score_too_low: "Score below 40",
  not_verified: "Email not verified yet",
};

export const PRIORITIES = { high: "High (80+)", medium: "Medium (60 to 79)", low: "Low (40 to 59)", exclude: "Below 40" } as const;
export type Priority = keyof typeof PRIORITIES;

export function priorityOf(score: number): Priority {
  return score >= 80 ? "high" : score >= 60 ? "medium" : score >= 40 ? "low" : "exclude";
}

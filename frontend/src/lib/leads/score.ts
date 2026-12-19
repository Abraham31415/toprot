import type { FactCategory, FactKind, Position, SourceKind, Verification } from "./types";

// The lead score, 0 to 100, from fixed rules. It uses only what the records say: verified facts count fully, facts reported by the
// source without a link count for less, and facts inferred by software count for nothing. Having an email address earns nothing
// by itself. The breakdown is stored with the score so the console can show where every point came from.
//
//   Research activity            25  verified publications or projects (reported ones count half)
//   Role relevance               20  how closely the role matches the people ToProt is built for
//   Need for ToProt features     25  role, a health or biomedical discipline, and interests that ToProt's tools cover
//   Institutional relevance      15  a named institution, an academic or clinical one, in a country ToProt focuses on
//   Contact and source quality   15  how reliable the source is, a link to the record, an institutional address, verification

export type ScoreInput = {
  email: string;
  position: Position;
  discipline?: string | null;
  research_interests?: string | null;
  institution?: string | null;
  country?: string | null;
  profile_url?: string | null;
  source_ref?: string | null;
  source_kind: SourceKind;
  verification_status?: Verification;
  facts: { kind: FactKind; category: FactCategory; text?: string | null }[];
};

export type ScoreBreakdown = { activity: number; role: number; need: number; institution: number; contact: number };
export type Score = { score: number; breakdown: ScoreBreakdown };

export const FOCUS_COUNTRIES = ["UG", "KE", "NG", "GH", "ZA", "IN", "PK", "GB", "US", "TZ", "RW", "ET", "ZM", "MW"];

const ROLE: Record<Position, number> = {
  masters_student: 20, phd_candidate: 20, early_career_researcher: 18, research_assistant: 17,
  lecturer_supervisor: 16, biomedical_researcher: 16, public_health_researcher: 16, other: 0,
};
const ROLE_NEED: Record<Position, number> = {
  masters_student: 15, phd_candidate: 15, early_career_researcher: 12, research_assistant: 12,
  lecturer_supervisor: 10, biomedical_researcher: 10, public_health_researcher: 10, other: 0,
};
const SOURCE: Record<SourceKind, number> = { form: 5, referral: 5, provider: 4, api: 4, csv: 3, other: 1 };

const HEALTH = /\b(medic|clinic|health|epidemiol|biomed|nurs|pharma|public health|surg|ophthalm|paediatr|pediatr|obstet|gynae|gynec|dent|psychiatr|oncolog|biostat|patholog|physiolog|immunolog|microbiol|anatom|biochem|radiolog|anaesth|anesth|cardiol|neurolog|internal medicine|family medicine|community medicine|global health|veterin|nutrition|midwif|rehabilit|physiother|optometr|laborator)/i;
const TOOL_NEEDS = /\b(protocol|proposal|thesis|dissertation|systematic review|meta-analys|literature review|scoping review|clinical trial|randomi[sz]ed|cohort|case-control|cross-sectional|survey|questionnaire|statistic|data analys|data management|stata|spss|\br\b|qualitative|mixed method|sample size|ethics|irb|grant writing|academic writing|manuscript|publication)/i;
const ACADEMIC = /\b(universit|college|institut|school of|faculty|academy|hospital|research cent|research center|medical cent|medical center|polytechnic|council|laborator)/i;
const ACADEMIC_DOMAIN = /\.(ac\.[a-z]{2}|edu(\.[a-z]{2})?)$|\.(nhs\.uk|gov\.[a-z]{2}|go\.[a-z]{2})$/i;

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)));

export function scoreLead(x: ScoreInput): Score {
  const evidence = x.facts.filter((f) => f.category === "publication" || f.category === "project");
  const verified = evidence.filter((f) => f.kind === "verified").length;
  const reported = evidence.filter((f) => f.kind === "reported").length;
  const units = verified + reported / 2;
  const activity = units >= 3 ? 25 : units >= 2 ? 20 : units >= 1 ? 13 : units > 0 ? 6 : 0;

  const role = ROLE[x.position] ?? 0;

  const interestText = [x.research_interests ?? "", ...x.facts.filter((f) => f.kind !== "inferred").map((f) => f.text ?? "")].join(" ");
  const need = clamp((ROLE_NEED[x.position] ?? 0) + (HEALTH.test(x.discipline ?? "") || HEALTH.test(interestText) ? 6 : 0) + (TOOL_NEEDS.test(interestText) || TOOL_NEEDS.test(x.discipline ?? "") ? 4 : 0), 25);

  const inst = (x.institution ?? "").trim();
  const institution = clamp((inst ? 6 : 0) + (ACADEMIC.test(inst) ? 5 : 0) + (x.country && FOCUS_COUNTRIES.includes(x.country.toUpperCase()) ? 4 : 0), 15);

  const domain = x.email.split("@")[1] ?? "";
  const verification = x.verification_status === "valid" ? 4 : x.verification_status === "risky" || x.verification_status === "unknown" ? 1 : 0;
  const contact = clamp((SOURCE[x.source_kind] ?? 0) + (x.source_ref || x.profile_url ? 3 : 0) + (ACADEMIC_DOMAIN.test(domain) ? 3 : 0) + verification, 15);

  const breakdown = { activity, role, need, institution, contact };
  return { score: activity + role + need + institution + contact, breakdown };
}

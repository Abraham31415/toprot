import { scoreLead, type ScoreBreakdown } from "./score";
import { BASES, POSITIONS, type Basis, type FactCategory, type Position, type SourceKind } from "./types";

// Reading a CSV of lawfully obtained professional contacts into lead rows. The file is checked line by line: rows without a usable
// individual address are left out and counted, never guessed. The database then skips addresses it already has, suppressed
// addresses and people who already have a ToProt account.

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes. A byte-order mark is ignored. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = []; let field = ""; let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const HEADERS: Record<string, string[]> = {
  email: ["email", "email_address", "e_mail", "work_email"],
  full_name: ["full_name", "name", "fullname"],
  institution: ["institution", "affiliation", "organisation", "organization", "university"],
  country: ["country", "country_code"],
  position: ["position", "role", "academic_position", "title", "job_title"],
  discipline: ["discipline", "field", "department", "specialty", "speciality"],
  research_interests: ["research_interests", "interests", "research_interest"],
  profile_url: ["profile_url", "profile", "orcid", "orcid_url"],
  source_ref: ["source_url", "source_ref", "record_url", "source_record"],
  lawful_basis: ["lawful_basis", "basis", "legal_basis"],
  basis_evidence: ["basis_evidence", "consent_evidence", "evidence"],
  consent_at: ["consent_date", "consent_at", "opted_in_at", "opt_in_date"],
  publications: ["publications", "publication"],
  projects: ["projects", "research_projects", "project"],
  evidence_url: ["evidence_url", "publications_url", "activity_url"],
};
const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** Which column holds which field, or an error when the email column is missing. */
export function mapHeaders(head: string[]): { map: Partial<Record<keyof typeof HEADERS, number>>; unknown: string[] } | { error: string } {
  const map: Partial<Record<keyof typeof HEADERS, number>> = {};
  const unknown: string[] = [];
  head.forEach((h, i) => {
    const n = norm(h);
    const key = (Object.keys(HEADERS) as (keyof typeof HEADERS)[]).find((k) => HEADERS[k].includes(n));
    if (key && map[key] === undefined) map[key] = i; else if (n) unknown.push(h.trim());
  });
  if (map.email === undefined) return { error: "The first row must name the columns, and one of them must be email." };
  return { map, unknown };
}

// Addresses for a role or an office rather than a person.
const GENERIC = new Set(["info", "admin", "administrator", "contact", "contacts", "office", "enquiries", "enquiry", "inquiries", "inquiry", "hello", "support",
  "help", "helpdesk", "registrar", "registry", "dean", "deans", "hod", "secretary", "secretariat", "reception", "noreply", "no-reply", "donotreply",
  "postmaster", "webmaster", "mail", "email", "team", "staff", "research", "admissions", "academic", "library", "pr", "media", "press", "communications",
  "marketing", "sales", "billing", "accounts", "finance", "hr", "jobs", "careers", "it", "ict", "general", "department", "dept", "faculty", "school", "postgraduate", "graduate", "grants"]);
export const isGenericAddress = (email: string) => GENERIC.has((email.split("@")[0] ?? "").toLowerCase().replace(/[._-]?\d+$/, ""));
export const EMAIL = /^[^@\s<>,;"']+@[^@\s<>,;"']+\.[a-z]{2,}$/i;

const COUNTRIES: Record<string, string> = {
  uganda: "UG", kenya: "KE", nigeria: "NG", ghana: "GH", "south africa": "ZA", india: "IN", pakistan: "PK", "united kingdom": "GB", uk: "GB",
  "great britain": "GB", england: "GB", scotland: "GB", wales: "GB", "united states": "US", usa: "US", "united states of america": "US",
  tanzania: "TZ", rwanda: "RW", ethiopia: "ET", zambia: "ZM", malawi: "MW", zimbabwe: "ZW", cameroon: "CM", "south sudan": "SS", sudan: "SD",
  egypt: "EG", bangladesh: "BD", canada: "CA", australia: "AU", ireland: "IE", germany: "DE", france: "FR", netherlands: "NL", sweden: "SE",
  botswana: "BW", namibia: "NA", mozambique: "MZ", "democratic republic of the congo": "CD", drc: "CD", burundi: "BI", somalia: "SO", senegal: "SN",
};
export function countryCode(v: string | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  if (/^[a-z]{2}$/i.test(t)) return t.toUpperCase();
  return COUNTRIES[t.toLowerCase()] ?? null;
}

export function positionOf(v: string | undefined): Position {
  const t = (v ?? "").trim().toLowerCase();
  if (!t) return "other";
  if (t in POSITIONS) return t as Position;
  if (/\b(phd|ph\.d|doctoral|dphil)\b/.test(t)) return "phd_candidate";
  if (/\b(master|msc|m\.sc|mmed|mph|mba|ma|mphil|postgraduate student|resident|registrar)\b/.test(t)) return "masters_student";
  if (/\b(research assistant|research associate|research officer|study coordinator)\b/.test(t)) return "research_assistant";
  if (/\b(lecturer|professor|supervisor|reader|faculty)\b/.test(t)) return "lecturer_supervisor";
  if (/\b(post-?doc|early.career|junior researcher|fellow)\b/.test(t)) return "early_career_researcher";
  if (/public health|epidemiolog/.test(t)) return "public_health_researcher";
  if (/biomed|scientist|researcher/.test(t)) return "biomedical_researcher";
  return "other";
}

export function basisOf(v: string | undefined, fallback: Basis): Basis | null {
  const t = norm(v ?? "");
  if (!t) return fallback;
  if (t in BASES) return t as Basis;
  if (t === "opt_in" || t === "opted_in") return "consent";
  return null;
}

function dateOf(v: string | undefined): string | null {
  const t = (v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return null;
  const d = new Date(t.length === 10 ? `${t}T00:00:00Z` : t);
  return Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86_400_000 ? null : d.toISOString();
}
const url = (v: string | undefined) => { const t = (v ?? "").trim(); return /^https?:\/\/[^\s<>"]+$/.test(t) && t.length <= 1000 ? t : null; };
const cell = (v: string | undefined, max: number) => { const t = (v ?? "").replace(/\s+/g, " ").trim(); return t ? t.slice(0, max) : null; };

export type ImportFact = { kind: "verified" | "reported"; category: FactCategory; text: string; source_url: string | null };
export type ImportRow = {
  email: string; full_name: string | null; institution: string | null; country: string | null; position: Position; discipline: string | null;
  research_interests: string | null; profile_url: string | null; source_ref: string | null; lawful_basis: Basis; basis_evidence: string | null;
  consent_at: string | null; score: number; score_breakdown: ScoreBreakdown; facts: ImportFact[];
};
export type Skipped = { invalid_email: number; generic: number; duplicate_in_file: number; bad_basis: number };
export type Prepared = { rows: ImportRow[]; skipped: Skipped; unknownColumns: string[] } | { error: string };

/** Turns the CSV text into checked, scored rows. Every fact taken from the file is "reported", or "verified" when the row gives a link. */
export function prepareImport(text: string, opts: { defaultBasis: Basis; sourceKind: SourceKind; maxRows: number }): Prepared {
  const all = parseCsv(text);
  if (all.length < 2) return { error: "The file has no contacts. The first row names the columns; each row after it is one person." };
  if (all.length - 1 > opts.maxRows) return { error: `The file has ${(all.length - 1).toLocaleString("en-GB")} rows. Import at most ${opts.maxRows.toLocaleString("en-GB")} at a time.` };
  const m = mapHeaders(all[0]);
  if ("error" in m) return m;
  const get = (r: string[], k: keyof typeof HEADERS) => (m.map[k] === undefined ? undefined : r[m.map[k]!]);
  const skipped: Skipped = { invalid_email: 0, generic: 0, duplicate_in_file: 0, bad_basis: 0 };
  const seen = new Set<string>();
  const rows: ImportRow[] = [];

  for (const r of all.slice(1)) {
    const email = (get(r, "email") ?? "").trim().toLowerCase().replace(/^mailto:/, "");
    if (!EMAIL.test(email) || email.length > 254) { skipped.invalid_email++; continue; }
    if (isGenericAddress(email)) { skipped.generic++; continue; }
    if (seen.has(email)) { skipped.duplicate_in_file++; continue; }
    const basis = basisOf(get(r, "lawful_basis"), opts.defaultBasis);
    if (!basis) { skipped.bad_basis++; continue; }
    seen.add(email);

    const evidenceUrl = url(get(r, "evidence_url"));
    const facts: ImportFact[] = [];
    for (const [key, category] of [["publications", "publication"], ["projects", "project"]] as const) {
      for (const item of (get(r, key) ?? "").split(/\s*;\s*/).map((x) => x.trim()).filter(Boolean).slice(0, 10)) {
        facts.push({ kind: evidenceUrl ? "verified" : "reported", category, text: item.slice(0, 500), source_url: evidenceUrl });
      }
    }
    const base = {
      email, full_name: cell(get(r, "full_name"), 200), institution: cell(get(r, "institution"), 300), country: countryCode(get(r, "country")),
      position: positionOf(get(r, "position")), discipline: cell(get(r, "discipline"), 200), research_interests: cell(get(r, "research_interests"), 2000),
      profile_url: url(get(r, "profile_url")), source_ref: url(get(r, "source_ref")) ?? cell(get(r, "source_ref"), 1000), lawful_basis: basis,
      basis_evidence: cell(get(r, "basis_evidence"), 1000), consent_at: dateOf(get(r, "consent_at")), facts,
    };
    const s = scoreLead({ ...base, source_kind: opts.sourceKind, verification_status: "unverified" });
    rows.push({ ...base, score: s.score, score_breakdown: s.breakdown });
  }
  return { rows, skipped, unknownColumns: m.unknown };
}

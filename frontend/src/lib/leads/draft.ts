import { createHash } from "node:crypto";
import { z } from "zod";
import { UNTRUSTED_SYSTEM_NOTICE, wrapUntrusted } from "@/lib/ai";
import { POSITIONS, type Position } from "./types";

// What Claude is told when it drafts an outreach email for a lead, and the checks its answer must pass. The model sees only the lead's
// name, role, institution, discipline and verified facts (each with its link). It must say which facts it used; the server and the
// database refuse a draft that cites anything else. The sender's name, ToProt's address, the unsubscribe link and the personal link
// are added when the email is sent, so the draft holds "{link}" where the link goes.

export type DraftFact = { id: string; category: string; text: string; source_url: string };
export type DraftContext = { id: string; full_name: string | null; position: Position; institution: string | null; discipline: string | null; country: string | null; score: number; facts: DraftFact[] };

export const DraftSchema = z.object({
  subject: z.string().describe("Subject line, under 80 characters, specific to this person's work."),
  body: z.string().describe("The first email. Plain text, 90 to 160 words. Contains {link} exactly once."),
  follow_up_subject: z.string().describe("Subject of a short follow-up sent about a week later if there is no reply."),
  follow_up_body: z.string().describe("The follow-up. Plain text, 40 to 90 words. Contains {link} exactly once."),
  facts_used: z.array(z.string()).describe("The ids of the verified facts the emails rely on. At least one."),
});
export type Draft = z.infer<typeof DraftSchema>;

export const SYSTEM = `You write short first-contact emails from a person on the ToProt team to one researcher.

ToProt (toprot.org) is a research productivity platform. Its tools: structured research protocol and proposal development that generates the data dictionary, data collection forms, analysis plan and ethics documents; literature search, screening and reference management; academic writing and editing with citations; research data management, cleaning and statistical analysis; project collaboration; and AI help inside each of these. It has a free plan.

Write the way a thoughtful colleague would: plain, warm, specific and brief. Rules:
- Use only the facts given. Mention one or two verified facts naturally, to show why ToProt may be relevant to this person's work. Never add publications, projects, results, affiliations, awards, numbers or opinions that are not in the facts. Do not guess what their current project is.
- Say which ToProt features fit their role and work, in a sentence or two, without overstating. No claims about time saved or results.
- Clear call to action: try ToProt free at {link}. Write {link} exactly once in each email, as a bare placeholder; it is replaced with the real link when the email is sent. No other links or addresses.
- Address them by first name. Do not sign with a name: end with "Best regards," on its own line; the sender's name and details are added later.
- No flattery and no stock phrases: never "I came across your impressive profile", "I hope this email finds you well", "I wanted to reach out", "groundbreaking", "cutting-edge", "revolutionize", "game-changer".
- No markdown, no bullet points, no emoji, no exclamation marks.
- The follow-up is shorter, adds one different useful point about ToProt, and does not repeat the first email.
- facts_used lists the ids of every verified fact you relied on.`;

export function factsHash(c: DraftContext): string {
  const basis = { n: c.full_name, p: c.position, i: c.institution, d: c.discipline, f: c.facts.map((f) => [f.id, f.text, f.source_url]) };
  return createHash("sha256").update(JSON.stringify(basis)).digest("hex");
}

const firstName = (n: string | null) => (n ?? "").trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}'’-]/gu, "") || null;

export function userContent(c: DraftContext): string {
  const record = [
    `First name: ${firstName(c.full_name) ?? "(not known; open with a plain greeting without a name)"}`,
    `Role: ${POSITIONS[c.position] ?? "unknown"}`,
    `Institution: ${c.institution ?? "unknown"}`,
    `Discipline: ${c.discipline ?? "unknown"}`,
    "Verified facts (each was checked against the linked public page):",
    ...c.facts.map((f) => `- id ${f.id} [${f.category}] ${f.text} (${f.source_url})`),
  ].join("\n");
  return `${wrapUntrusted(record)}\n\nWrite the first email and the follow-up for this person.`;
}

export const systemPrompt = () => SYSTEM + UNTRUSTED_SYSTEM_NOTICE;

const STOCK = [/impressive (profile|work|research)/i, /hope (this|you)[^.]{0,20}(finds|find) you well/i, /i wanted to reach out/i, /ground-?breaking/i, /cutting-edge/i, /revolutioni[sz]e/i, /game[- ]changer/i];

/**
 * Problems that make a draft unusable (errors) and things for the reviewer to look at (warnings). The draft is saved only without
 * errors; warnings are shown beside it.
 */
export function checkDraft(d: Draft, c: DraftContext): { errors: string[]; warnings: string[] } {
  const errors: string[] = []; const warnings: string[] = [];
  const given = new Set(c.facts.map((f) => f.id));
  const used = [...new Set(d.facts_used)];
  if (used.length === 0) errors.push("cites no verified fact");
  if (used.some((id) => !given.has(id))) errors.push("cites a fact it was not given");
  for (const [label, s, max] of [["subject", d.subject, 200], ["follow-up subject", d.follow_up_subject, 200], ["body", d.body, 5000], ["follow-up", d.follow_up_body, 5000]] as const) {
    if (!s.trim() || s.length > max) errors.push(`${label} is empty or too long`);
  }
  for (const [label, s] of [["body", d.body], ["follow-up", d.follow_up_body]] as const) {
    if ((s.match(/\{link\}/g) ?? []).length !== 1) errors.push(`${label} must contain {link} exactly once`);
    if (/https?:\/\/|www\.|[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(s)) errors.push(`${label} contains a link or an address`);
  }
  const all = `${d.subject}\n${d.body}\n${d.follow_up_subject}\n${d.follow_up_body}`;
  if (STOCK.some((re) => re.test(all))) warnings.push("Uses a stock phrase.");
  if (/!/.test(all)) warnings.push("Has an exclamation mark.");
  const known = `${c.facts.map((f) => f.text).join(" ")} ${c.institution ?? ""} ${c.discipline ?? ""}`;
  const strayNumbers = (all.match(/\b\d{2,}\b/g) ?? []).filter((n) => !known.includes(n));
  if (strayNumbers.length) warnings.push(`Mentions ${[...new Set(strayNumbers)].slice(0, 3).join(", ")}, which is not in the facts. Check it.`);
  const words = d.body.split(/\s+/).filter(Boolean).length;
  if (words > 200) warnings.push(`The first email is long (${words} words).`);
  return { errors, warnings };
}

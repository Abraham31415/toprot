import type { DocNode } from "./doc";
import { DESIGN_TOPICS, topicAnswers, type DesignTopic } from "@/lib/protocol/design-details";
import { cleanSites, sitesPhrase } from "@/lib/protocol/sites";
import { objectiveSizeText } from "@/lib/protocol/objective-sample-size";
import { cleanFramework, frameworkNarrative, withVariableNames, type Framework } from "@/lib/protocol/framework";
import type { VariableRole } from "@/lib/protocol/types";
import { frontSections } from "@/lib/protocol/background";
import { placeCitations } from "@/lib/protocol/background-cites";
import { cleanAnalysisPlan } from "@/lib/protocol/objective-links";
import { sizedObjectives } from "@/lib/protocol/objective-sample-size";
import type { QuestionnaireAppendix } from "@/lib/package/questionnaires";
import { cleanFrontMatter, sortedAbbreviations } from "@/lib/protocol/front-matter";
import { allocationRows } from "@/lib/protocol/sites";
import { budgetRows, cleanBudget } from "@/lib/protocol/budget";
import { cleanWorkPlan, workPlanTable } from "@/lib/protocol/work-plan";

// Protocol blocks: parts of the study's protocol placed in a manuscript, worded from the protocol fields and nothing else.
// A block stays linked to the protocol ("From protocol: Eligibility, version 3"), so "Update from protocol" can bring in later
// changes. The text inside a block can be edited; a block whose text was edited is only replaced if the user agrees, and
// "Unlink" turns a block into ordinary text. Fields that are empty in the protocol are left out, never filled with placeholders.

export const PROTOCOL_BLOCKS = [
  { id: "research_question", label: "Research question" },
  { id: "objectives", label: "Objectives" },
  { id: "study_design", label: "Study design" },
  { id: "setting", label: "Setting and study period" },
  { id: "population", label: "Population and eligibility" },
  { id: "sample_size", label: "Sample size" },
  { id: "variables", label: "Variables" },
  { id: "conceptual_framework", label: "Conceptual framework" },
  { id: "background_section", label: "Background" },
  { id: "problem_statement", label: "Problem statement" },
  { id: "justification", label: "Justification" },
  { id: "scope", label: "Scope of the study" },
  { id: "consent_form", label: "Consent form" },
  { id: "questionnaires", label: "Questionnaires" },
  { id: "data_management_plan", label: "Data management plan" },
  { id: "analysis_plan", label: "Analysis plan" },
  { id: "data_collection", label: "Data collection and management" },
  { id: "analysis", label: "Statistical analysis" },
  { id: "ethics", label: "Ethical considerations" },
  { id: "methods_paragraph", label: "Methods summary paragraph" },
  // The full protocol document's own parts (20270316090000): front matter, chapter three's extra headings, and the site allocation.
  { id: "declaration", label: "Declaration" },
  { id: "approval", label: "Approval" },
  { id: "abbreviations", label: "List of abbreviations" },
  { id: "operational_definitions", label: "Operational definitions" },
  { id: "abstract", label: "Abstract" },
  { id: "site_setting", label: "Study site and setting" },
  { id: "study_period", label: "Study period" },
  { id: "site_allocation", label: "Sample allocation across sites" },
  { id: "limitations", label: "Study limitations" },
  { id: "dissemination", label: "Dissemination of results" },
  { id: "budget", label: "Study budget" },
  { id: "work_plan", label: "Work plan and timeline" },
] as const;

/**
 * Blocks no longer offered for new text but still valid in saved manuscripts: "design_setting" held the design, site, setting and
 * period together until it was split into "study_design" and "setting". A manuscript that has one keeps it, it still validates,
 * and "Update from protocol" still rewords it.
 */
export const LEGACY_BLOCKS = [{ id: "design_setting", label: "Study design and setting" }] as const;

/** Blocks from the design-specific fields (lib/protocol/design-details.ts), one per topic, such as randomisation or the index test. */
export const DESIGN_BLOCKS: readonly { id: DesignTopic; label: string }[] = DESIGN_TOPICS;

export type ProtocolBlockId = (typeof PROTOCOL_BLOCKS)[number]["id"] | (typeof LEGACY_BLOCKS)[number]["id"] | DesignTopic;
const isDesignTopic = (v: string): v is DesignTopic => DESIGN_BLOCKS.some((b) => b.id === v);
export const isProtocolBlockId = (v: unknown): v is ProtocolBlockId => typeof v === "string" && (PROTOCOL_BLOCKS.some((b) => b.id === v) || LEGACY_BLOCKS.some((b) => b.id === v) || isDesignTopic(v));
export const blockLabel = (id: string) =>
  PROTOCOL_BLOCKS.find((b) => b.id === id)?.label ?? LEGACY_BLOCKS.find((b) => b.id === id)?.label ?? DESIGN_BLOCKS.find((b) => b.id === id)?.label ?? "Protocol";

/** The protocol fields a block can use. Everything is optional: an empty field is simply not written. */
export type ProtocolSnapshot = {
  version: number;
  research_question?: string | null;
  study_design?: string | null;
  /** Study sites with their cities and countries (lib/protocol/sites.ts); `site` is the first site's name. */
  sites?: unknown;
  site?: string | null;
  setting?: string | null;
  anticipated_start_date?: string | null;
  anticipated_end_date?: string | null;
  target_population?: string | null;
  inclusion_criteria?: string[] | null;
  exclusion_criteria?: string[] | null;
  calculated_sample_size?: number | null;
  sample_size_method?: string | null;
  /** One calculation per objective (lib/protocol/objective-sample-size.ts). */
  objective_sample_sizes?: unknown;
  /** Boxes and arrows (lib/protocol/framework.ts). */
  conceptual_framework?: unknown;
  /** Background, problem and justification parts with the references each cites (lib/protocol/background.ts), and the scope. */
  background?: unknown;
  /**
   * Figures found in the title and abstract of each reference the Background cites, by reference id. For parts written before each
   * sentence kept its references: a reference goes with the sentences that hold one of its own figures.
   */
  background_ref_figures?: Record<string, string[]> | null;
  scope?: string | null;
  /** Planned analyses, each tied to an objective (lib/protocol/objective-links.ts). */
  analysis_plan?: unknown;
  principal_investigator_name?: string | null;
  study_title?: string | null;
  /** The latest version of each saved questionnaire, as lines (lib/package/questionnaires.ts). */
  questionnaires?: QuestionnaireAppendix[];
  data_collection_methods?: string | null;
  data_sources?: string | null;
  data_management_plan?: string | null;
  statistical_methods?: string | null;
  primary_analysis?: string | null;
  significance_level?: number | null;
  analysis_software?: string | null;
  ethical_approval_body?: string | null;
  consent_process?: string | null;
  risks_and_benefits?: string | null;
  confidentiality_plan?: string | null;
  /** Design-specific answers; only the fields of the current study design are used. */
  design_details?: Record<string, string> | null;
  /** Title page details, declaration, abstract, abbreviations and operational definitions (lib/protocol/front-matter.ts). */
  front_matter?: unknown;
  study_limitations?: string | null;
  dissemination_plan?: string | null;
  /** The budget (lib/protocol/budget.ts), the work plan (lib/protocol/work-plan.ts) and further appendices (lib/protocol/extra-appendices.ts). */
  budget?: unknown;
  work_plan?: unknown;
  extra_appendices?: unknown;
  objectives?: { objective_type: "primary" | "secondary"; description: string; research_question?: string | null; ref?: string | null }[];
  variables?: {
    variable_name: string; variable_slug?: string; variable_type: string; role: string; unit?: string | null; measurement_timepoint?: string | null; description?: string | null;
    /** Its group, such as "Host factors" (absent before the variable groups migration). */
    variable_group?: string | null;
    objective_refs?: string[] | null;
  }[];
};

// ---- Building the content ----

const clean = (s: string | null | undefined) => (s ?? "").replace(/\r\n?/g, "\n").trim();
const txt = (t: string, bold = false): DocNode => (bold ? { type: "text", text: t, marks: [{ type: "bold" }] } : { type: "text", text: t });
const para = (...parts: DocNode[]): DocNode => ({ type: "paragraph", content: parts.filter((p) => p.text) });
const list = (items: string[], ordered = false): DocNode => ({
  type: ordered ? "orderedList" : "bulletList",
  ...(ordered ? { attrs: { start: 1 } } : {}),
  content: items.map((i) => ({ type: "listItem", content: [para(txt(i))] })),
});
const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const cell = (text: string, header = false, bold = false): DocNode => ({ type: header ? "tableHeader" : "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [para(txt(text, bold))] });
/** A table with a header row. Its bold caption, when given, goes on the line above, where exports number it ("Table 2."). */
function table(headers: string[], body: string[][], caption?: string, boldLast: boolean | ((row: number) => boolean) = false): DocNode[] {
  const bold = typeof boldLast === "function" ? boldLast : (i: number) => boldLast && i === body.length - 1;
  const rows: DocNode[] = [
    { type: "tableRow", content: headers.map((h) => cell(h, true)) },
    ...body.map((r, i) => ({ type: "tableRow", content: r.map((c) => cell(c, false, bold(i) && !!c)) })),
  ];
  return [...(caption ? [para(txt(caption, true))] : []), { type: "table", content: rows }];
}

/** A labelled field. A long answer written in paragraphs keeps its paragraphs, with the label on the first. */
function labelled(label: string, value: string | null | undefined): DocNode[] {
  const v = clean(value);
  if (!v) return [];
  const parts = v.split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  return parts.map((p, i) => (i === 0 ? para(txt(`${label}: `, true), txt(sentence(p))) : para(txt(sentence(p)))));
}

const items = (xs: string[] | null | undefined) => (xs ?? []).map((x) => clean(x)).filter(Boolean);

function dateText(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Site, setting and study period. */
function settingContent(p: ProtocolSnapshot): DocNode[] {
  const start = dateText(p.anticipated_start_date), end = dateText(p.anticipated_end_date);
  const period = start && end ? `${start} to ${end}` : start ? `from ${start}` : end ? `until ${end}` : "";
  const sites = cleanSites(p.sites, p.site).filter((s) => s.name);
  const sized = sites.length > 1 && sites.every((s) => s.sample_size) ? sites.map((s) => `${s.name} ${s.sample_size!.toLocaleString("en-GB")}`).join("; ") : "";
  return [
    ...labelled(sites.length > 1 ? "Study sites" : "Study site", sitesPhrase(sites) || p.site),
    ...labelled("Planned sample size by site", sized),
    ...labelled("Setting", p.setting),
    ...labelled("Study period", period),
  ];
}

/** The study period alone, from the anticipated start and end dates. */
function periodText(p: ProtocolSnapshot): string {
  const start = dateText(p.anticipated_start_date), end = dateText(p.anticipated_end_date);
  return start && end ? `The study will be conducted from ${start} to ${end}.` : start ? `The study will start on ${start}.` : end ? `The study will be completed by ${end}.` : "";
}

/** The sites' proportional allocation table (lib/protocol/sites.ts), once every site has a weekly flow and a planned sample size. */
function allocationContent(p: ProtocolSnapshot): DocNode[] {
  const rows = allocationRows(cleanSites(p.sites, p.site));
  if (!rows) return [];
  const total = rows.reduce((n, r) => n + r.sample, 0), flow = rows.reduce((n, r) => n + r.flow, 0);
  const num = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 1 });
  return [
    para(txt("The sample size will be shared across the study sites in proportion to each site's expected number of eligible patients a week.")),
    ...table(
      ["Study site", "Eligible patients a week", "Proportion of combined flow", "Planned sample size"],
      [...rows.map((r) => [r.site, num(r.flow), r.proportion.toFixed(3), r.sample.toLocaleString("en-GB")]), ["Total", num(flow), "1.000", total.toLocaleString("en-GB")]],
      "Proportional allocation of the sample size across study sites",
      true,
    ),
  ];
}

/** The approval page: each named supervisor with spaces to sign and date. */
function approvalContent(p: ProtocolSnapshot): DocNode[] {
  const named = (cleanFrontMatter(p.front_matter).supervisors ?? []).filter((s) => s.name);
  if (!named.length) return [];
  const kind = /review/i.test(p.study_design ?? "") ? "protocol" : "research proposal";
  return [
    para(txt(`This ${kind} has been submitted with the approval of the following ${named.length === 1 ? "supervisor" : "supervisors"}.`)),
    ...named.flatMap((s) => [
      para(txt(s.name, true)),
      ...(s.qualifications ? [para(txt(s.qualifications))] : []),
      para(txt("Signature: ______________________  Date: ______________")),
    ]),
  ];
}

const ROLE_ORDER: [string, string][] = [["outcome", "Outcome variables"], ["exposure", "Exposure variables"], ["covariate", "Covariates"], ["other", "Other variables"]];

/** The stored framework with each box showing its variable's current name (boxes link to variables by slug, so a rename carries through). */
export function currentFramework(p: Pick<ProtocolSnapshot, "conceptual_framework" | "variables">): Framework {
  const vars = (p.variables ?? []).filter((v) => v.variable_slug).map((v) => ({ variable_slug: v.variable_slug!, variable_name: v.variable_name, role: v.role as VariableRole, variable_group: v.variable_group ?? null, objective_refs: v.objective_refs ?? null }));
  return withVariableNames(cleanFramework(p.conceptual_framework), vars);
}

function variableLine(v: NonNullable<ProtocolSnapshot["variables"]>[number]): string {
  const extra = [v.variable_type, clean(v.unit) && `unit: ${clean(v.unit)}`, clean(v.measurement_timepoint) && `measured at ${clean(v.measurement_timepoint)}`].filter(Boolean).join("; ");
  const desc = clean(v.description);
  return `${clean(v.variable_name)}${extra ? ` (${extra})` : ""}${desc ? `: ${desc.replace(/\s*\n\s*/g, " ")}` : ""}`;
}

/** The same sentences as the methods paragraph output (service/app/generate/methods_paragraph.py), so both read alike. */
export function methodsSentences(p: ProtocolSnapshot): string[] {
  const s: string[] = [];
  const design = clean(p.study_design), site = clean(sitesPhrase(cleanSites(p.sites, p.site)) || p.site), pop = clean(p.target_population);
  let opening = design ? `This ${design} study` : "This study";
  if (site) opening += ` will be conducted at ${site}`;
  if (pop) opening += ` among ${pop}`;
  if (design || site || pop) s.push(`${opening}.`);
  const inc = items(p.inclusion_criteria), exc = items(p.exclusion_criteria);
  if (inc.length) s.push(`Eligible participants must meet the following inclusion criteria: ${inc.join("; ")}.`);
  if (exc.length) s.push(`Participants will be excluded if they meet any of the following: ${exc.join("; ")}.`);
  if (p.calculated_sample_size) {
    let x = `A total sample size of ${p.calculated_sample_size} participants was determined necessary for this study`;
    if (clean(p.sample_size_method)) x += `, calculated based on ${clean(p.sample_size_method)}`;
    s.push(`${x}.`);
  }
  if (clean(p.primary_analysis)) {
    let x = `The primary analysis will be ${clean(p.primary_analysis)}`;
    if (clean(p.statistical_methods)) x += `, using ${clean(p.statistical_methods)}`;
    if (clean(p.analysis_software)) x += ` performed in ${clean(p.analysis_software)}`;
    if (p.significance_level) x += `, with statistical significance set at alpha = ${p.significance_level}`;
    s.push(`${x}.`);
  }
  return s.map((x) => x.replace(/\s*\n\s*/g, " ").replace(/\.\.$/, "."));
}

/** The block's content, or an empty list when the protocol has nothing for it yet. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A long answer as its own paragraphs. */
function paragraphs(value: string | null | undefined): DocNode[] {
  return clean(value).split(/\n\s*\n/).map((x) => x.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean).map((x) => para(txt(sentence(x))));
}

/** Each objective with the analyses planned for it, then the methods, software and significance level. */
function analysisPlanContent(p: ProtocolSnapshot): DocNode[] {
  const out: DocNode[] = [];
  const objectives = sizedObjectives((p.objectives ?? []).map((o) => ({ ...o, description: o.description ?? "" })));
  const plan = cleanAnalysisPlan(p.analysis_plan);
  // Planned outcomes and exposures are stored by variable slug: show the variable's current name (older free text stays as written).
  const names = new Map((p.variables ?? []).filter((v) => v.variable_slug && clean(v.variable_name)).map((v) => [v.variable_slug!, clean(v.variable_name)]));
  const name = (slug: string) => names.get(slug) ?? slug;
  for (const o of objectives) {
    const rows = plan.filter((a) => a.objective_ref === o.ref);
    if (!rows.length) continue;
    out.push(para(txt(`${o.label}: `, true), txt(sentence(clean(o.description)))));
    out.push(list(rows.map((a) => [a.outcome && `Outcome: ${name(a.outcome)}`, a.exposure && `exposure: ${name(a.exposure)}`, a.method && `method: ${a.method}`].filter(Boolean).join("; "))));
  }
  out.push(...labelled("Statistical methods", p.statistical_methods), ...labelled("Software", p.analysis_software));
  if (p.significance_level) out.push(para(txt("Significance level: ", true), txt(`p < ${p.significance_level}.`)));
  return out;
}

/** A participant information and consent form from the protocol. Parts the protocol has not answered are left out, never filled. */
function consentFormContent(p: ProtocolSnapshot): DocNode[] {
  const out: DocNode[] = [];
  // Only once the protocol says something a participant needs to hear; an empty protocol adds no form.
  if (![p.study_title, p.data_collection_methods, p.risks_and_benefits, p.confidentiality_plan].some((x) => clean(x)) && !(p.objectives ?? []).length) return out;
  const title = clean(p.study_title);
  if (title) out.push(para(txt("Study title: ", true), txt(title)));
  const site = clean(sitesPhrase(cleanSites(p.sites, p.site)) || p.site), pi = clean(p.principal_investigator_name);
  out.push(para(txt("Invitation", true)), para(txt(`You are invited to take part in a research study${site ? ` at ${site}` : ""}${pi ? ` led by ${pi}` : ""}. Please read this information carefully before you decide whether to take part.`)));
  const general = (p.objectives ?? []).find((o) => o.objective_type === "primary");
  const purpose = clean(general?.description) || clean(p.research_question);
  if (purpose) out.push(para(txt("Purpose of the study", true)), para(txt(sentence(purpose))));
  const section = (label: string, value: string | null | undefined) => (clean(value) ? [para(txt(label, true)), ...paragraphs(value)] : []);
  out.push(...section("What will happen if you take part", p.data_collection_methods), ...section("Risks and benefits", p.risks_and_benefits), ...section("Confidentiality", p.confidentiality_plan));
  out.push(para(txt("Voluntary participation", true)), para(txt("Taking part is voluntary. You may refuse or withdraw at any time, without giving a reason and without losing any care or benefit you are entitled to.")));
  if (clean(p.ethical_approval_body)) out.push(para(txt("Ethical approval", true)), para(txt(`This study is submitted for review to ${clean(p.ethical_approval_body).replace(/[.\s]+$/, "")}.`)));
  out.push(para(txt("Statement of consent", true)), para(txt("I have read the information above, or it has been read to me. I have had the chance to ask questions, and I agree to take part in this study.")));
  out.push(para(txt("Participant name: ______________________  Signature or thumbprint: ______________  Date: __________")));
  out.push(para(txt("Researcher name: ______________________  Signature: ______________  Date: __________")));
  return out;
}

/** Each saved questionnaire's latest version: its title, then its sections, questions, options and answer spaces. */
function questionnairesContent(qs: QuestionnaireAppendix[]): DocNode[] {
  const out: DocNode[] = [];
  for (const q of qs) {
    out.push(para(txt(`${q.title} (version ${q.version})`, true)));
    let options: string[] = [];
    const flush = () => { if (options.length) out.push(list(options)); options = []; };
    for (const it of q.items) {
      const text = it.text2 ? `${it.text} / ${it.text2}` : it.text;
      if (it.kind === "option") { options.push(text); continue; }
      flush();
      out.push(it.kind === "section" ? para(txt(text, true)) : it.kind === "instruction" ? para({ type: "text", text, marks: [{ type: "italic" }] }) : para(txt(text)));
    }
    flush();
  }
  return out;
}

export function buildBlockContent(id: ProtocolBlockId, p: ProtocolSnapshot): DocNode[] {
  switch (id) {
    case "research_question": {
      const q = clean(p.research_question);
      // Each specific objective's own research question follows the main one (reorganisation plan, PR 7).
      const own = (p.objectives ?? [])
        .filter((o) => o.objective_type === "secondary" && clean(o.description))
        .map((o) => clean(o.research_question).replace(/\s*\n\s*/g, " "))
        .filter(Boolean);
      if (!own.length) return q ? [para(txt(q.replace(/\s*\n\s*/g, " ")))] : [];
      return [
        ...(q ? [para(txt("Main research question: ", true), txt(q.replace(/\s*\n\s*/g, " ")))] : []),
        para(txt(own.length === 1 ? "Specific research question" : "Specific research questions", true)),
        list(own, true),
      ];
    }
    case "objectives": {
      const prim = (p.objectives ?? []).filter((o) => o.objective_type === "primary").map((o) => clean(o.description)).filter(Boolean);
      const sec = (p.objectives ?? []).filter((o) => o.objective_type === "secondary").map((o) => clean(o.description)).filter(Boolean);
      const out: DocNode[] = [];
      if (prim.length === 1) out.push(para(txt("Primary objective: ", true), txt(sentence(prim[0]))));
      else if (prim.length) out.push(para(txt("Primary objectives", true)), list(prim, true));
      if (sec.length) out.push(para(txt(sec.length === 1 ? "Secondary objective" : "Secondary objectives", true)), list(sec, true));
      return out;
    }
    case "study_design":
      return labelled("Study design", p.study_design);
    case "setting":
      return settingContent(p);
    case "design_setting":
      return [...labelled("Study design", p.study_design), ...settingContent(p)];
    case "population": {
      const inc = items(p.inclusion_criteria), exc = items(p.exclusion_criteria);
      return [
        ...labelled("Study population", p.target_population),
        ...(inc.length ? [para(txt("Inclusion criteria", true)), list(inc)] : []),
        ...(exc.length ? [para(txt("Exclusion criteria", true)), list(exc)] : []),
      ];
    }
    case "sample_size": {
      const n = p.calculated_sample_size;
      const per = objectiveSizeText(p.objectives ?? [], p.objective_sample_sizes);
      // Calculations per objective replace the single one: each objective's, then which sets the study's size.
      // A published figure is cited at the end of the sentence that names it, before its full stop.
      if (per) return [...per.lines.map((l) => para(txt(l))), ...per.sources.filter((x) => UUID_RE.test(x.refId)).map((x): DocNode => ({ type: "paragraph", content: [txt(x.text), { type: "citation", attrs: { items: [{ id: x.refId }] } }, txt(".")] })), ...(per.summary ? [para(txt(per.summary))] : [])];
      return [...(n ? [para(txt("Sample size: ", true), txt(`${n.toLocaleString("en-GB")} participants.`))] : []), ...labelled("Calculation", p.sample_size_method)];
    }
    case "background_section":
    case "problem_statement":
    case "justification": {
      const key = id === "background_section" ? "background" : id;
      const sec = frontSections(p.background).find((x) => x.key === key);
      // Each citation inside the sentence it supports, before its full stop; never a group of citations after the part.
      return (sec?.parts ?? []).flatMap((part) => {
        const refs = part.refs.filter((r) => UUID_RE.test(r)).slice(0, 30);
        return placeCitations({ text: clean(part.text), refs, cites: part.cites, refFigures: p.background_ref_figures ?? {} }).map((segs): DocNode => {
          const content = segs.map((g): DocNode => ("text" in g ? txt(g.text) : { type: "citation", attrs: { items: g.cite } }));
          // Each paragraph ends with a full stop, as before.
          const last = content[content.length - 1];
          if (last?.type === "text" && last.text && !/[.!?]["'\u201d\u2019)\]]*$/.test(last.text)) last.text = sentence(last.text.trimEnd());
          return { type: "paragraph", content };
        });
      });
    }
    case "scope":
      return paragraphs(p.scope);
    case "data_management_plan":
      return paragraphs(p.data_management_plan);
    case "analysis_plan":
      return analysisPlanContent(p);
    case "consent_form":
      return consentFormContent(p);
    case "questionnaires":
      return questionnairesContent(p.questionnaires ?? []);
    case "conceptual_framework":
    {
      // A short paragraph explaining the figure, built only from what the researcher drew (the figure goes under it).
      const text = frameworkNarrative(currentFramework(p));
      return text ? [para(txt(text))] : [];
    }
    case "variables": {
      const vars = (p.variables ?? []).filter((v) => v.role !== "identifier" && clean(v.variable_name));
      return ROLE_ORDER.flatMap(([role, label]) => {
        const these = vars.filter((v) => (role === "other" ? !["outcome", "exposure", "covariate"].includes(v.role) : v.role === role));
        if (!these.length) return [];
        // With groups (as in the conceptual framework), each group's variables under its name, in the order the groups first appear.
        if (!these.some((v) => clean(v.variable_group))) return [para(txt(label, true)), list(these.map(variableLine))];
        const order: string[] = [];
        for (const v of these) { const g = clean(v.variable_group) || "Other"; if (!order.includes(g)) order.push(g); }
        return [para(txt(label, true)), ...order.flatMap((g) => [para(txt(`${g}:`)), list(these.filter((v) => (clean(v.variable_group) || "Other") === g).map(variableLine))])];
      });
    }
    case "data_collection":
      return [...labelled("Data collection", p.data_collection_methods), ...labelled("Data sources", p.data_sources), ...labelled("Data management", p.data_management_plan)];
    case "analysis":
      return [
        ...labelled("Statistical methods", p.statistical_methods), ...labelled("Primary analysis", p.primary_analysis),
        ...(p.significance_level ? [para(txt("Significance level: ", true), txt(`p < ${p.significance_level}.`))] : []),
        ...labelled("Software", p.analysis_software),
      ];
    case "ethics":
      return [
        ...labelled("Ethical approval", p.ethical_approval_body), ...labelled("Consent", p.consent_process),
        ...labelled("Risks and benefits", p.risks_and_benefits), ...labelled("Confidentiality", p.confidentiality_plan),
      ];
    case "declaration": {
      const fm = cleanFrontMatter(p.front_matter);
      if (!fm.declaration) return [];
      return [...paragraphs(fm.declaration), para(txt("Signature: ______________________  Date: ______________"))];
    }
    case "approval":
      return approvalContent(p);
    case "abstract":
      return paragraphs(cleanFrontMatter(p.front_matter).abstract);
    case "abbreviations": {
      const list = sortedAbbreviations(cleanFrontMatter(p.front_matter));
      return list.length ? table(["Abbreviation", "Meaning"], list.map((a) => [a.short, a.meaning])) : [];
    }
    case "operational_definitions":
      return (cleanFrontMatter(p.front_matter).definitions ?? []).filter((d) => d.term && d.definition)
        .map((d) => para(txt(`${d.term}: `, true), txt(sentence(d.definition.replace(/\s*\n\s*/g, " ")))));
    case "site_setting": {
      const sites = cleanSites(p.sites, p.site).filter((s) => s.name);
      const sized = sites.length > 1 && sites.every((s) => s.sample_size) && !allocationRows(sites) ? sites.map((s) => `${s.name} ${s.sample_size!.toLocaleString("en-GB")}`).join("; ") : "";
      return [...labelled(sites.length > 1 ? "Study sites" : "Study site", sitesPhrase(sites) || p.site), ...labelled("Planned sample size by site", sized), ...paragraphs(p.setting)];
    }
    case "study_period": {
      const t = periodText(p);
      return t ? [para(txt(t))] : [];
    }
    case "site_allocation":
      return allocationContent(p);
    case "limitations":
      return paragraphs(p.study_limitations);
    case "dissemination":
      return paragraphs(p.dissemination_plan);
    case "budget": {
      const b = cleanBudget(p.budget);
      const rows = budgetRows(b);
      if (!rows) return paragraphs(b.notes);
      const cur = b.currency ? ` (${b.currency})` : "";
      return [
        ...table(["Item", "Quantity", `Unit cost${cur}`, `Total${cur}`], rows.map((r) => r.cells), "Study budget", (i) => rows[i].bold),
        ...(b.notes ? [para(txt("Budget justification", true)), ...paragraphs(b.notes)] : []),
      ];
    }
    case "work_plan": {
      const t = workPlanTable(cleanWorkPlan(p.work_plan));
      return t ? table(t.headers, t.rows, "Work plan and timeline") : [];
    }
    case "methods_paragraph": {
      const s = methodsSentences(p);
      return s.length ? [para(txt(s.join(" ")))] : [];
    }
    default:
      return topicAnswers(id, p.study_design, p.design_details).flatMap(({ field, value }) => labelled(field.label, value));
  }
}

// ---- Linking ----

/** Plain text of block content, used to tell whether the user has edited a block since it was inserted. */
export function contentText(nodes: DocNode[]): string {
  const walk = (n: DocNode): string => (n.type === "text" ? n.text ?? "" : (n.content ?? []).map(walk).join(n.type === "paragraph" ? "" : "\n"));
  return nodes.map(walk).join("\n").replace(/\s+/g, " ").trim();
}

/** A short FNV-1a hash, enough to notice an edit. Not a security measure. */
export function textHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function protocolBlockNode(id: ProtocolBlockId, p: ProtocolSnapshot): DocNode | null {
  const content = buildBlockContent(id, p);
  if (!content.length) return null;
  return { type: "protocolBlock", attrs: { field: id, version: p.version, hash: textHash(contentText(content)) }, content };
}

/** What a protocol block may hold. Tables came with the site allocation, abbreviations, budget and timeline (20270316090000). */
export const PROTOCOL_BLOCK_CHILDREN = new Set(["paragraph", "bulletList", "orderedList", "table"]);

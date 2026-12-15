import { slugify } from "../protocol/slug";
import { DONT_KNOW, MAX_QUESTION_ROWS, OTHER, REFUSED, SCALES, SCALE_POINTS, choicesFor, languageLabel, type QRow, type ScaleKind } from "./questionnaire";

// Reads an existing XLSForm (the survey, choices and settings sheets of an .xlsx) into questions this builder can edit, and
// lists everything it could not keep. Pure: the caller reads the workbook (lib/datastudio/parse/xlsx) and passes the sheets.

type Cell = string | number | boolean | null | undefined;
export type Sheet = Cell[][];
export type ImportResult =
  | { ok: true; title: string; language: string; rows: (QRow & { id: string })[]; dropped: string[]; notes: string[] }
  | { ok: false; error: string };

const str = (c: Cell) => (c === null || c === undefined ? "" : String(c)).trim();
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const TRUE = /^(yes|true|true\(\)|1)$/i;

/** Question types this builder has, by XLSForm type. */
const SIMPLE: Record<string, string> = { integer: "integer", int: "integer", decimal: "number", text: "text", string: "text", date: "date", time: "time", geopoint: "gps", note: "note" };
/** Types that carry no question for the respondent; they are dropped without listing each one. */
const META = new Set(["start", "end", "today", "deviceid", "subscriberid", "simserial", "phonenumber", "username", "email", "audit", "start-geopoint", "background-geopoint"]);

type Choice = { name: string; label: string; label2: string };

/** Column indexes by header, with the main and second language for label-like columns. */
function columns(head: Cell[], preferred: string) {
  const h = head.map((c) => str(c));
  const at = (name: string) => h.findIndex((x) => x.toLowerCase() === name);
  const langs = h.map((x) => /^label::(.+)$/i.exec(x)?.[1]?.trim()).filter((x): x is string => !!x);
  const main = h.some((x) => x.toLowerCase() === "label") ? "" : (langs.find((l) => l === preferred) ?? langs.find((l) => /english/i.test(l)) ?? langs[0] ?? "");
  const second = langs.find((l) => l !== main) ?? "";
  const col = (base: string, lang: string) => (lang ? h.findIndex((x) => x.toLowerCase() === `${base}::${lang}`.toLowerCase()) : at(base));
  return { at, main, second, label: col("label", main), label2: second ? col("label", second) : -1, hint: col("hint", main) >= 0 ? col("hint", main) : at("hint") };
}

/** Reads "${q} = 'a'" or "selected(${q}, 'a')"; anything else is not kept. */
function readRelevant(s: string): { name: string; value: string } | null {
  const t = s.trim();
  const eq = /^\$\{([A-Za-z_][\w.-]*)\}\s*=\s*(['"])(.*?)\2$/.exec(t);
  if (eq) return { name: eq[1], value: eq[3] };
  const sel = /^selected\(\s*\$\{([A-Za-z_][\w.-]*)\}\s*,\s*(['"])(.*?)\2\s*\)$/.exec(t);
  return sel ? { name: sel[1], value: sel[3] } : null;
}

/** Reads ". >= a and . <= b" (either part, either order); anything else is not kept. */
function readRange(s: string): { min: string; max: string } | null {
  const parts = s.trim().split(/\s+and\s+/i);
  if (parts.length > 2) return null;
  const out = { min: "", max: "" };
  for (const p of parts) {
    const m = /^\.\s*(>=|<=)\s*(-?\d+(?:\.\d+)?)$/.exec(p.trim());
    if (!m) return null;
    if (m[1] === ">=") out.min = m[2]; else out.max = m[2];
  }
  return out;
}

function matchScale(labels: string[]): { kind: ScaleKind; points: string } | null {
  for (const kind of Object.keys(SCALES) as ScaleKind[]) {
    for (const p of SCALE_POINTS) {
      const want = SCALES[kind].points[p];
      if (want.length === labels.length && want.every((w, k) => norm(w) === norm(labels[k]))) return { kind, points: String(p) };
    }
  }
  return null;
}

export function importXlsform(sheets: { survey: Sheet; choices?: Sheet; settings?: Sheet }): ImportResult {
  const survey = sheets.survey ?? [];
  if (survey.length < 2) return { ok: false, error: "The survey sheet is empty." };
  const settings = sheets.settings ?? [];
  const setCol = (name: string) => (settings[0] ?? []).findIndex((c) => str(c).toLowerCase() === name);
  const title = setCol("form_title") >= 0 ? str(settings[1]?.[setCol("form_title")]) : "";
  const preferred = setCol("default_language") >= 0 ? str(settings[1]?.[setCol("default_language")]) : "";

  const s = columns(survey[0], preferred);
  const iType = s.at("type"), iName = s.at("name");
  if (iType < 0 || iName < 0) return { ok: false, error: "This does not look like an XLSForm: the survey sheet needs type and name columns." };
  if (s.label < 0) return { ok: false, error: "The survey sheet has no label column." };
  const iReq = s.at("required"), iRel = s.at("relevant"), iCon = s.at("constraint");

  // Choice lists.
  const lists = new Map<string, Choice[]>();
  const ch = sheets.choices ?? [];
  if (ch.length) {
    const c = columns(ch[0], s.main || preferred);
    const iList = c.at("list_name"), iCName = c.at("name");
    const iLabel = s.main ? c.at(`label::${s.main}`.toLowerCase()) : c.at("label");
    const iLabel2 = s.second ? c.at(`label::${s.second}`.toLowerCase()) : -1;
    for (const r of ch.slice(1)) {
      const list = str(r[iList]);
      if (!list || iCName < 0) continue;
      const name = str(r[iCName]);
      const label = str(r[iLabel >= 0 ? iLabel : c.label]) || name;
      if (!lists.has(list)) lists.set(list, []);
      lists.get(list)!.push({ name, label, label2: iLabel2 >= 0 ? str(r[iLabel2]) : "" });
    }
  }

  const rows: (QRow & { id: string })[] = [];
  const dropped: string[] = [];
  const notes = new Set<string>();
  const recoded: string[] = [];
  /** Original question name -> our row id and original answer code -> our answer label, for skip logic. */
  const known = new Map<string, { id: string; answers: Map<string, string> }>();
  const groups: { label: string; repeat: boolean; name: string }[] = [];
  const usedIds = new Set<string>();
  let skipping = 0, metaCount = 0, hintCount = 0, repeatName = "";
  const repeatDropped: string[] = [];

  for (const r of survey.slice(1)) {
    const rawType = str(r[iType]);
    if (!rawType) continue;
    const type = rawType.replace(/\s+/g, " ").toLowerCase();
    const name = str(r[iName]);
    const label = str(r[s.label]);
    const label2 = s.label2 >= 0 ? str(r[s.label2]) : "";

    if (/^begin[ _]repeat$/.test(type)) { groups.push({ label, repeat: true, name }); if (!skipping) repeatName = label || name; skipping++; continue; }
    if (/^end[ _]repeat$/.test(type)) {
      groups.pop();
      if (skipping && --skipping === 0) { dropped.push(`Repeat group "${repeatName}" and its ${repeatDropped.length} question${repeatDropped.length === 1 ? "" : "s"} (repeats are not supported).`); repeatDropped.length = 0; }
      continue;
    }
    if (/^begin[ _]group$/.test(type)) {
      groups.push({ label, repeat: false, name });
      if (iRel >= 0 && str(r[iRel])) notes.add(`The condition on group "${label || name}" was not kept; its questions are asked always unless they have their own condition.`);
      continue;
    }
    if (/^end[ _]group$/.test(type)) { groups.pop(); continue; }
    if (skipping) { repeatDropped.push(name); continue; }
    if (META.has(type)) { metaCount++; continue; }

    const section = [...groups].reverse().find((g) => g.label)?.label ?? "";
    const sel = /^(select_one|select_multiple|select one|select multiple)\s+(\S+)(\s+or_other)?$/.exec(type);
    const simple = SIMPLE[type];
    if (!sel && !simple) { dropped.push(`"${name || label}" (${rawType}): this question type is not supported.`); continue; }

    let id = `x_${slugify(name || label).slice(0, 30)}`;
    for (let k = 2; usedIds.has(id); k++) id = `x_${slugify(name || label).slice(0, 28)}_${k}`;
    usedIds.add(id);
    const row: QRow & { id: string } = { id, section, text: label || name, type: simple ?? "single", options: "", required: iReq >= 0 && TRUE.test(str(r[iReq])) ? "yes" : "no", unit: "" };
    if (label2) row.text2 = label2;
    if (!label) notes.add("Questions without a label use their name as the question text.");
    const answers = new Map<string, string>();

    if (sel) {
      const listName = sel[2];
      const list = lists.get(listName);
      if (!list?.length) { dropped.push(`"${name}": its choice list "${listName}" was not found in the choices sheet.`); continue; }
      const multi = sel[1].includes("multiple");
      const extra = list.filter((c) => [DONT_KNOW[0], REFUSED[0], OTHER[0]].includes(c.name));
      const listed = list.filter((c) => !extra.includes(c));
      if (sel[3] || extra.some((c) => c.name === OTHER[0])) row.other = "yes";
      if (extra.some((c) => c.name === DONT_KNOW[0])) row.dk = "yes";
      if (extra.some((c) => c.name === REFUSED[0])) row.refused = "yes";
      const labels = listed.map((c) => c.label);
      const yesNo = !multi && labels.length === 2 && new Set(labels.map(norm)).size === 2 && labels.every((l) => ["yes", "no"].includes(norm(l)));
      const scale = !multi && !yesNo ? matchScale(labels) : null;
      if (yesNo) {
        row.type = "yesno";
        // Our yes or no lists are always Yes first.
        listed.sort((a, b) => (norm(a.label) === "yes" ? -1 : norm(b.label) === "yes" ? 1 : 0));
      } else if (scale) {
        row.type = "scale"; row.scale = scale.kind; row.points = scale.points;
      } else {
        row.type = multi ? "multi" : "single";
        if (labels.some((l) => l.includes(";"))) notes.add("Semicolons inside answer labels became commas.");
        row.options = labels.map((l) => l.replace(/;/g, ",")).join("\n");
      }
      // Our labels and codes for each original choice, in our order.
      const ours = choicesFor(row);
      const order = [...listed, ...[OTHER[0], DONT_KNOW[0], REFUSED[0]].flatMap((code) => list.filter((c) => c.name === code))];
      const otherOnly = sel[3] && !list.some((c) => c.name === OTHER[0]);
      order.forEach((c, k) => answers.set(c.name, ours[k]?.[1] ?? c.label));
      if (otherOnly) answers.set("other", OTHER[1]);
      const newCodes = ours.map(([code]) => code);
      const oldCodes = order.map((c) => c.name);
      if (oldCodes.some((c, k) => c !== newCodes[k])) recoded.push(name);
      if (yesNo || scale) {
        const ourLabels = ours.slice(0, listed.length).map(([, l]) => l);
        if (listed.some((c, k) => c.label !== ourLabels[k])) notes.add("Yes or no and rating-scale answers use this builder's standard wording.");
      }
      if (s.second) {
        const l2 = [...order.map((c) => c.label2), ...(otherOnly ? [""] : [])];
        if (l2.some(Boolean)) row.options2 = ours.map((_, k) => l2[k] ?? "").join("\n");
      }
    }

    if (row.type === "integer" || row.type === "number") {
      const con = iCon >= 0 ? str(r[iCon]) : "";
      if (con) {
        const range = readRange(con);
        if (range) { if (range.min) row.min = range.min; if (range.max) row.max = range.max; }
        else dropped.push(`"${name}": the constraint "${con}" was not kept (only ". >= a and . <= b" ranges are read).`);
      }
      const hint = s.hint >= 0 ? str(r[s.hint]) : "";
      const unit = /^in\s+(.+)$/i.exec(hint)?.[1];
      if (unit) row.unit = unit;
      else if (hint) hintCount++;
    } else {
      if (s.hint >= 0 && str(r[s.hint])) hintCount++;
      if (iCon >= 0 && str(r[iCon]) && row.type !== "multi") dropped.push(`"${name}": the constraint "${str(r[iCon])}" was not kept.`);
    }

    const rel = iRel >= 0 ? str(r[iRel]) : "";
    // The "specify" question that follows an Other answer is made by this builder from the Other option itself.
    if (/_other$/.test(name) && row.type === "text" && /'96'|'other'/.test(rel)) { notes.add("Questions that specify an Other answer are made by this builder from the Other option."); continue; }
    if (rel) {
      const cond = readRelevant(rel);
      const src = cond ? known.get(cond.name) : undefined;
      const value = cond && src ? src.answers.get(cond.value) : undefined;
      if (cond && src && value) { row.showIfId = src.id; row.showIfValue = value; }
      else dropped.push(`"${name}": the condition "${rel}" was not kept, so the question is asked always.`);
    }

    known.set(name, { id: row.id, answers });
    rows.push(row);
    if (rows.length > MAX_QUESTION_ROWS) return { ok: false, error: `This form has more than ${MAX_QUESTION_ROWS} questions, more than the builder can hold.` };
  }

  if (!rows.some((r) => r.type !== "note")) return { ok: false, error: "No questions of a type this builder supports were found." };
  if (metaCount) dropped.push(`${metaCount} automatic metadata field${metaCount === 1 ? "" : "s"} (such as start, end or deviceid).`);
  if (hintCount) dropped.push(`${hintCount} hint${hintCount === 1 ? "" : "s"} (hints other than a number's unit are not kept).`);
  if (recoded.length) notes.add(`Answer codes were renumbered to this builder's scheme (1, 2, 3 in order; Yes 1, No 0; Other 96, Don't know 88, Refused 99) for: ${recoded.slice(0, 8).join(", ")}${recoded.length > 8 ? ` and ${recoded.length - 8} more` : ""}. Data already collected with the old codes will not match.`);
  notes.add("Variable names are made from the question text, so the form's own names are not kept.");
  return { ok: true, title, language: languageLabel(s.second), rows, dropped, notes: [...notes] };
}

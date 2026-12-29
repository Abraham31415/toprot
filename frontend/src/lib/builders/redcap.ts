import { OTHER, formId, isNumeric, toCsv, type Question } from "./questionnaire";

// REDCap export from the Questionnaire Builder (reorganisation plan, PR 18): a data dictionary CSV to upload in REDCap under
// Project Setup > Data Dictionary. It adds to the existing exports (printable form, codebook, XLSForm) and changes none of them.
// Variable names and answer codes are the builder's own, so data from REDCap matches the codebook. REDCap's dictionary has no
// second language, so only the main language goes in.

export const REDCAP_HEAD = [
  "Variable / Field Name", "Form Name", "Section Header", "Field Type", "Field Label", "Choices, Calculations, OR Slider Labels",
  "Field Note", "Text Validation Type OR Show Slider Number", "Text Validation Min", "Text Validation Max", "Identifier?",
  "Branching Logic (Show field only if...)", "Required Field?", "Custom Alignment", "Question Number (surveys only)",
  "Matrix Group Name", "Matrix Ranking?", "Field Annotation",
];

/** Text for a label: one line, no pipes (REDCap separates choices with them). */
export const redcapText = (s: string) => s.replace(/\s*[\t\r\n]+\s*/g, " ").replace(/\|/g, "/").replace(/[\u0000-\u001f\u007f]/g, "").trim();
/** The answers of a choice field as REDCap writes them: "1, Yes | 2, No". Only the first comma ends the code, so a label may hold commas. */
export const redcapChoices = (options: [string, string][]) => options.map(([c, l]) => `${c}, ${redcapText(l)}`).join(" | ");

export type RedcapField = { name: string; section?: string; type: string; label: string; choices?: string; note?: string; validation?: string; min?: string; max?: string; branching?: string; required?: boolean; annotation?: string };
/** One line of the dictionary, in the order of REDCAP_HEAD. */
export const redcapRow = (form: string, o: RedcapField): string[] =>
  [o.name, form, o.section ?? "", o.type, o.label, o.choices ?? "", o.note ?? "", o.validation ?? "", o.min ?? "", o.max ?? "", "", o.branching ?? "", o.required ? "y" : "", "", "", "", "", o.annotation ?? ""];

/** The REDCap branching logic for a question's skip logic, on the stored code. */
function branching(q: Question, byId: Map<string, Question>): string {
  if (!q.showIf) return "";
  const src = byId.get(q.showIf.id);
  if (!src) return "";
  const code = src.choices.find(([, o]) => o === q.showIf!.value)?.[0] ?? "";
  return src.type === "multi" ? `[${src.variable}(${code})] = '1'` : `[${src.variable}] = '${code}'`;
}

const VALIDATION: Partial<Record<Question["type"], string>> = { integer: "integer", number: "number", date: "date_dmy", time: "time" };

/** The rows of the data dictionary, starting with REDCap's required record id. */
export function redcapRows(qs: Question[], title = "Questionnaire"): string[][] {
  const form = formId(title.trim() || "Questionnaire");
  const byId = new Map(qs.map((q) => [q.id, q]));
  const row = (o: RedcapField) => redcapRow(form, o);
  const rows: string[][] = [row({ name: "record_id", type: "text", label: "Record ID" })];
  let section = "";
  for (const q of qs) {
    const header = q.section && q.section !== section ? redcapText(q.section) : "";
    if (q.section !== section) section = q.section;
    const logic = branching(q, byId);
    const label = redcapText(q.text);
    if (q.type === "note") { rows.push(row({ name: q.variable, section: header, type: "descriptive", label, branching: logic })); continue; }
    if (q.type === "gps") {
      ["latitude", "longitude", "altitude", "precision"].forEach((part, i) =>
        rows.push(row({ name: `${q.variable}_${part}`, section: i === 0 ? header : "", type: "text", label: `${label} (${part})`, validation: "number", branching: logic, required: q.required && i < 2 })));
      continue;
    }
    const choice = q.type === "multi" ? "checkbox" : q.choices.length ? "radio" : null;
    rows.push(row({
      name: q.variable, section: header, type: choice ?? "text", label,
      choices: choice ? redcapChoices(q.choices) : "", note: q.unit ? redcapText(q.unit) : "", validation: VALIDATION[q.type] ?? "",
      min: isNumeric(q.type) && q.min !== null ? String(q.min) : "", max: isNumeric(q.type) && q.max !== null ? String(q.max) : "",
      branching: logic, required: q.required,
    }));
    if (q.other) {
      const when = q.type === "multi" ? `[${q.variable}(${OTHER[0]})] = '1'` : `[${q.variable}] = '${OTHER[0]}'`;
      rows.push(row({ name: `${q.variable}_other`, type: "text", label: "Please specify the other answer", branching: logic ? `(${logic}) and ${when}` : when, required: q.required }));
    }
  }
  return rows;
}

/** The data dictionary as a CSV, safe to open in a spreadsheet. */
export function redcapDictionary(qs: Question[], title = "Questionnaire"): { filename: string; content: string } {
  return { filename: `${formId(title.trim() || "Questionnaire")}_redcap_dictionary.csv`, content: toCsv(REDCAP_HEAD, redcapRows(qs, title)) };
}

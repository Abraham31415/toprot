import type { ERow } from "./questionnaire-edit";

// Ready-made blocks of plain, generic questions to insert and then adapt. They are written for this tool and are not taken
// from any validated or licensed instrument. Answer lists suit many settings but should be checked against local categories
// (for example the national census or a recent household survey for the study area).

export type QBlock = { id: string; name: string; summary: string; rows: ERow[] };

const row = (id: string, section: string, text: string, type: string, extra: Partial<ERow> = {}): ERow => ({ id, section, text, type, options: "", required: "yes", unit: "", ...extra });

export const QUESTION_BLOCKS: QBlock[] = [
  {
    id: "interview", name: "Interview details", summary: "Interviewer, date, time, place and consent check",
    rows: [
      row("b_iv1", "Interview details", "Interviewer ID", "text"),
      row("b_iv2", "Interview details", "Date of interview", "date"),
      row("b_iv3", "Interview details", "Time the interview started", "time"),
      row("b_iv4", "Interview details", "Location of the interview", "gps", { required: "no" }),
      row("b_iv5", "Interview details", "Did the participant give informed consent", "yesno"),
      row("b_iv6", "Interview details", "Stop here. Do not continue the interview without consent.", "note", { showIfId: "b_iv5", showIfValue: "No" }),
    ],
  },
  {
    id: "demographics", name: "Demographics", summary: "Age, sex, marital status, education and occupation",
    rows: [
      row("b_dm1", "Demographics", "What is your age in completed years", "integer", { unit: "years", min: "0", max: "120" }),
      row("b_dm2", "Demographics", "What is your sex", "single", { options: "Female; Male" }),
      row("b_dm3", "Demographics", "What is your current marital status", "single", { options: "Never married; Married; Living together; Separated or divorced; Widowed", refused: "yes" }),
      row("b_dm4", "Demographics", "What is the highest level of education you completed", "single", { options: "No formal education; Primary; Secondary; Post-secondary or vocational; University", dk: "yes" }),
      row("b_dm5", "Demographics", "What is your main occupation", "single", { options: "Not working; Student; Farming; Trading or business; Salaried employment; Casual labour; Homemaker", other: "yes" }),
    ],
  },
  {
    id: "household", name: "Household and living conditions", summary: "Household size, water, sanitation, cooking fuel, electricity and assets",
    rows: [
      row("b_hh1", "Household", "How many people usually live in this household, including you", "integer", { unit: "people", min: "1", max: "50" }),
      row("b_hh2", "Household", "How many of them are children under five years", "integer", { unit: "children", min: "0", max: "20" }),
      row("b_hh3", "Household", "What is the main source of drinking water for the household", "single", { options: "Piped water; Borehole or protected well; Protected spring; Unprotected well or spring; Rainwater; Surface water such as a river or lake; Bought water", other: "yes" }),
      row("b_hh4", "Household", "What kind of toilet facility does the household usually use", "single", { options: "Flush or pour-flush toilet; Pit latrine with a slab; Pit latrine without a slab; No facility (bush or field)", other: "yes" }),
      row("b_hh5", "Household", "What is the main fuel used for cooking", "single", { options: "Electricity; Gas; Paraffin; Charcoal; Firewood; No cooking in the household", other: "yes" }),
      row("b_hh6", "Household", "Does the household have electricity", "yesno"),
      row("b_hh7", "Household", "Which of these items does the household own", "multi", { options: "Radio; Television; Mobile phone; Refrigerator; Bicycle; Motorcycle; Car" }),
      row("b_hh8", "Household", "What is the main material of the floor", "single", { options: "Earth or sand; Cement; Tiles; Wood", other: "yes" }),
    ],
  },
];

import type { Cell, Dataset, Variable } from "../../types";

// A made-up eye examination as clinics record it: one category for each part of each eye, with "Normal" or "Clear" beside the findings,
// behind a long questionnaire. All the right eye columns come first, then all the left.

export const PARTS: [string, string[], string?][] = [
  ["eyelids", ["Normal", "Lid swelling", "Scaling", "Other"]], ["conjunctiva", ["Normal", "Hyperaemia", "Papillae", "Other"]], ["cornea", ["Clear", "Opacity", "Ulcer"]],
  ["anterior_chamber", ["Deep and quiet", "Cells", "Shallow"]], ["iris", ["Normal", "Synechiae", "Atrophy"]], ["pupil", ["Normal", "RAPD", "Irregular"]], ["lens", ["Clear", "Opacity", "Pseudophakia"]],
  ["vitreous", ["Clear", "Haemorrhage"], "Not assessable"], ["optic_disc", ["Normal", "Pale", "Cupped"], "Not assessable"], ["vessels", ["Normal", "Narrowed"], "Not assessable"], ["macula", ["Normal", "Maculopathy"], "Not assessable"], ["periphery", ["Normal", "Lattice"], "Not assessable"],
];

export function wideExam(questions = 170, n = 60): Dataset {
  const variables: Variable[] = [{ name: "patient_id", type: "string", measure: "nominal", role: "id" }], columns: Cell[][] = [Array.from({ length: n }, (_, i) => `EX-${i + 1}`)];
  for (let q = 1; q <= questions; q++) {
    variables.push({ name: `q${q}_answer`, label: `Question ${q} of the interview, as it was read to the patient in full`, type: "string", measure: "nominal" });
    columns.push(Array.from({ length: n }, (_, i) => ["Never", "Sometimes", "Often"][(i * q) % 3]));
  }
  for (const [e, eye] of ["re", "le"].entries()) for (const [k, [part, answers, unknown]] of PARTS.entries()) {
    variables.push({ name: `${part}_${eye}`, type: "string", measure: "nominal" });
    // Patients 1 to 30 are normal in both eyes. Each later patient has one finding, in one part of one eye.
    columns.push(Array.from({ length: n }, (_, i): Cell => {
      if (unknown && i === 3) return unknown;
      if (i < 30) return answers[0];
      const at = i - 30;
      return at % PARTS.length === k && Math.floor(at / PARTS.length) % 2 === e ? answers[1 + (Math.floor(at / (2 * PARTS.length)) % (answers.length - 1))] : answers[0];
    }));
  }
  return { variables, columns };
}

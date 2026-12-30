// What the homepage's pictures show below its first screen: what the app answers for the made-up study, and one real search. The homepage
// is redrawn on the server while the site runs, so nothing here may read a file or run the statistics: the answers are written out, and
// lib/features/__tests__/homepage-pictures.test.ts compares each of them with what the app's own code makes today.

// --- The six tools -----------------------------------------------------------------------------------------------------------------------

/** The front page of the study's protocol, and the framework two pages on. */
export const PROTOCOL = {
  title: "Myopia among school children in Kampala: a cross-sectional study",
  causes: ["Child", "Habits", "Family"], outcome: "Outcomes",
  /** The sections the protocol is checked in, all consistent. */
  sections: ["Study identity", "Background and scope", "Objectives", "Population", "Design details", "Variables", "Statistical plan", "Sample size", "Data collection", "Ethics"],
};

/** The third question of the sample survey the Questionnaire Builder opens with, and its column in the dataset. */
export const QUESTION = {
  survey: "Diarrhoea and clinic care survey", section: "Health", n: 3, text: "Have you had diarrhoea in the past two weeks?", options: ["Yes", "No", "Don't know"],
  answers: ["Yes", "No", "No", "Yes", "No", "No", "No", "Yes"],
};

/** The first rows of the study's data as Data Studio shows them, and how well its model tells the children with myopia from the others. */
export const DATA = {
  columns: ["age", "sex", "time_outdoors", "close_work", "refractive_error", "myopia"], rows: 428,
  first: [
    [10, "Girl", 3, 2, 1.75, "No"], [13, "Girl", 1.5, 3, -1.25, "Yes"], [12, "Boy", 2, 3.5, -1.25, "Yes"], [11, "Girl", 3.5, 4, -1.25, "Yes"],
    [10, "Boy", 2.5, 3, -0.5, "Yes"], [11, "Girl", 3.5, 3.5, -1, "Yes"], [11, "Girl", 2, 2, -0.25, "No"], [9, "Boy", 1.5, 2.5, 0.75, "No"],
  ] as (string | number)[][],
  /** The ROC curve, at the corners that give it its shape. */
  roc: {
    auc: "0.686",
    points: [[0, 0], [0.05, 0.26], [0.148, 0.385], [0.167, 0.471], [0.199, 0.481], [0.268, 0.567], [0.297, 0.567], [0.315, 0.635], [0.413, 0.644], [0.413, 0.683], [0.479, 0.702], [0.511, 0.76], [0.612, 0.779], [0.637, 0.817], [0.707, 0.827], [0.754, 0.885], [0.808, 0.885], [0.858, 0.962], [0.934, 0.962], [1, 1]] as [number, number][],
  },
};

/** Two chapters of the dissertation, and where their text comes from. */
export const CHAPTERS = { protocol: "Chapter 3: Research methodology", results: "Chapter 4: Findings" };

/** The article's reporting checklist: how many items it has, and the ones that are not marked as reported yet or do not apply. */
export const CHECKLIST = { name: "STROBE", items: 22, open: [9, 19, 21, 22], notApplicable: [17] };

// --- Why ToProt is different -------------------------------------------------------------------------------------------------------------

/** A value the app reads from a PDF: the words it was taken from are looked up in the PDF, and without them the value is left out. */
export const READ = {
  before: "Methods: 428 children in primary four to primary seven in Kampala answered a questionnaire and had an eye examination. Results: ",
  quote: "Myopia was found in 105 children (24.5%, 95% CI 20.7 to 28.8)",
  after: ". Children who spent more time outdoors had lower odds of myopia (odds ratio 0.62 for each hour a day, 95% CI 0.46 to 0.83).",
  column: "Main findings", value: "24.5% of the children had myopia", page: 1,
};

/**
 * One search on OpenAlex as the Literature page words it, asked on the day below: every paper, and those the author-country filter leaves
 * for "Africa (any country)" and "East African Community".
 */
export const WHERE = { keywords: "malaria in pregnancy", on: "30 December 2026", papers: 7818, africa: 3679, east: 995 };
/** The indexes the Literature page links the same search to. */
export const BEYOND = ["Global Index Medicus", "African Index Medicus", "AJOL"];

/** The folders of a project's ZIP file, with the kinds of file in each. */
export const FOLDERS = [
  { name: "protocol", kinds: ["docx"] },
  { name: "references", kinds: ["ris", "bib"] },
  { name: "questionnaires", kinds: ["docx", "xlsx", "csv"] },
  { name: "data", kinds: ["csv"] },
  { name: "analyses", kinds: ["csv", "py"] },
  { name: "manuscripts", kinds: ["docx"] },
];

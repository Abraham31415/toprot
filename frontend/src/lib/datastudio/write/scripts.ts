// Scripts that read the exported CSV into R or Stata with Toprot's metadata: missing-value codes become missing, value labels become
// factor levels (R) or value labels (Stata), and variable labels and dates are set. The CSV holds the stored codes.

import { isMissing, type Cell, type Dataset, type Variable } from "../types";
import { hasTimes, integerLabels, safeNames } from "./common";

const rStr = (s: string) => JSON.stringify(s);
const rVal = (c: string | number) => (typeof c === "number" && Number.isFinite(c) ? String(c) : rStr(String(c)));
/** Stata compound double quotes, which hold any text. */
const sStr = (s: string) => "`\"" + s.replace(/[\r\n]+/g, " ") + "\"'";

/** True when every value that is not missing has a value label, so a factor of the labelled codes keeps every value. */
function allLabelled(v: Variable, col: Cell[]): boolean {
  const keys = Object.keys(v.valueLabels ?? {});
  const has = (c: string | number) => v.type === "numeric" ? keys.some((k) => k.trim() !== "" && Number(k) === Number(c)) : keys.includes(String(c));
  return col.every((c) => isMissing(v, c) || has(c as string | number));
}

export function rScript(d: Dataset, csvName: string, title: string): string {
  const L = [`# ${title}: read the CSV exported from Toprot Data Studio with its labels and missing-value codes.`, `# Needs only base R. Set the working directory to the folder that holds the CSV first.`, ``,
    `df <- read.csv(${rStr(csvName)}, stringsAsFactors = FALSE, check.names = FALSE, na.strings = "", fileEncoding = "UTF-8")`, ``];
  d.variables.forEach((v, j) => {
    const col = `df[[${rStr(v.name)}]]`;
    if (v.missingCodes?.length) L.push(`${col}[${col} %in% c(${v.missingCodes.map(rVal).join(", ")})] <- NA`);
    // A date-only value in a date-time column ("2024-03-03") gets midnight, as as.POSIXct with one format reads it as NA otherwise.
    if (v.type === "date") L.push(hasTimes(d.columns[j]) ? `${col} <- as.POSIXct(ifelse(!is.na(${col}) & nchar(${col}) == 10, paste0(${col}, "T00:00:00"), ${col}), format = "%Y-%m-%dT%H:%M:%S", tz = "UTC")` : `${col} <- as.Date(${col})`);
    if (v.valueLabels && Object.keys(v.valueLabels).length) {
      const entries = Object.entries(v.valueLabels);
      const codes = entries.map(([k]) => (v.type === "numeric" && Number.isFinite(Number(k)) ? k : rStr(k))).join(", ");
      const names = entries.map(([, l]) => rStr(l)).join(", ");
      // factor() turns every value that is not a level into NA, so it is used only when each value left has a label. Otherwise the
      // codes are kept and the labels are attached as an attribute (as haven does), so no value is lost.
      if (allLabelled(v, d.columns[j])) L.push(`${col} <- factor(${col}, levels = c(${codes}), labels = c(${names})${v.measure === "ordinal" ? ", ordered = TRUE" : ""})`);
      else L.push(`attr(${col}, "labels") <- setNames(c(${codes}), c(${names})) # labels for some codes only, so the codes are kept`);
    }
    if (v.label) L.push(`attr(${col}, "label") <- ${rStr(v.label)}`);
  });
  L.push(``, `str(df)`);
  return L.join("\n") + "\n";
}

/** Stata-safe names for the do-file and the CSV that goes with it, so the CSV's header already matches. */
export function stataNames(d: Dataset) { return safeNames(d.variables, { max: 32, dots: false, firstUnderscore: true }, "Stata"); }

export function stataDo(d: Dataset, csvName: string, title: string): string {
  const { names, note } = stataNames(d);
  const L = [`* ${title}: read the CSV exported from Toprot Data Studio with its labels and missing-value codes.`, `* Stata 14 or later. Change to the folder that holds the CSV first (cd "...").`, ...(note ? [`* ${note}`] : []), ``,
    `import delimited using ${sStr(csvName)}, clear varnames(1) case(preserve) encoding(utf8) bindquote(strict) stringcols(_all)`];
  L.push(``);
  d.variables.forEach((v, j) => {
    const nm = names[j];
    const codes = (v.missingCodes ?? []).map(String);
    if (codes.length) L.push(`replace ${nm} = "" if inlist(${nm}, ${codes.map((c) => JSON.stringify(c)).join(", ")})`);
    if (v.type === "numeric") L.push(`destring ${nm}, replace`);
    // A date-only value in a date-time column gets midnight, and the "T" between date and time becomes a space, so clock() reads both.
    if (v.type === "date") L.push(hasTimes(d.columns[j]) ? `gen double _t = clock(subinstr(cond(strlen(${nm}) == 10, ${nm} + " 00:00:00", ${nm}), "T", " ", 1), "YMDhms")\ndrop ${nm}\nrename _t ${nm}\nformat ${nm} %tc` : `gen _t = date(${nm}, "YMD")\ndrop ${nm}\nrename _t ${nm}\nformat ${nm} %td`);
    const labels = v.type === "numeric" ? integerLabels(v) : [];
    if (labels.length) L.push(`label define ${nm} ${labels.map(([k, l]) => `${k} ${sStr(l)}`).join(" ")}, replace`, `label values ${nm} ${nm}`);
    if (v.label) L.push(`label variable ${nm} ${sStr(v.label.slice(0, 80))}`);
  });
  if (d.variables.length) L.push(`order ${names.join(" ")}`);
  L.push(``, `describe`);
  return L.join("\n") + "\n";
}

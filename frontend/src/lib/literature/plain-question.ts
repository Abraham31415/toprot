// A question typed straight into the search box ("How common is glaucoma in Uganda?"). Databases match every word, so the words that
// only make it a question ("how", "common", "is") would leave almost nothing. The words that carry the topic are searched instead, and
// OpenAlex, which can match by meaning, is given the question itself. No AI call and no credits. Pure, used on both sides.

const STARTS = /^(what|which|how|why|who|whom|whose|when|where|is|are|was|were|do|does|did|can|could|should|will|would|has|have)\b/i;
const FRAMING = new Set(("a an the and or of in on at to for from by with without within among amongst between into than then as " +
  "what which how why who whom whose when where is are was were be been being do does did done can could should will would has have had may might " +
  "it its this that these those there their they we our i my you your " +
  "common commonly many much often frequent frequently likely well far long " +
  "affect affects affected cause causes caused lead leads help helps work works make makes known people patients adults persons individuals").split(/\s+/));

/** Whether keywords read as a plain question. Anything with search syntax (quotes, brackets, AND, OR, NOT, *) is left as typed. */
export function isPlainQuestion(raw: string | undefined): boolean {
  const s = (raw ?? "").trim();
  if (/["()[\]*]|\b(AND|OR|NOT)\b/.test(s)) return false;
  const words = s.split(/\s+/).length;
  return (s.endsWith("?") && words >= 3) || (STARTS.test(s) && words >= 5);
}

/** The topic words of a plain question, in the order written, or null when it is not a question or too little would be left. */
export function questionTerms(raw: string | undefined): string | null {
  if (!isPlainQuestion(raw)) return null;
  const words = (raw!.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).filter((w) => !FRAMING.has(w.toLowerCase()));
  return words.length >= 2 ? words.join(" ") : null;
}

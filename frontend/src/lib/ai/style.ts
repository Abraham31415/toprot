// How ToProt's AI writes text that goes into a researcher's own document. One place, so a draft reads the same in a protocol, a
// manuscript or the assistant. Appended to the drafting prompts only; prompts that check, search or extract do not write prose.
// The analyst's results, methods and captions have their own, stricter rules in lib/datastudio/ai.ts.

export const SCIENTIFIC_STYLE = `Scientific writing style:
- Formal, precise and direct. Say each thing once. No filler, hype, rhetorical questions or stock phrases ("it is important to note", "delve into", "in today's world", "plays a crucial role").
- One idea to a paragraph, with its point first.
- Tense: past for what was done and found, future for what a protocol plans, present for established knowledge.
- Claim no more than the evidence supports. Observational findings are associations ("was associated with"), never causes.
- Give numbers with their unit or denominator, and define each abbreviation when it first appears.
- The text itself carries no advice to the author and no remarks about the writing.
Where the author asks for another style, or their own text has its own convention (such as writing in the first person), follow the author.`;

/** For editing the author's own passage: the same register, without licence to change what it says. */
export const EDITING_STYLE = `Scientific writing style, unless the task is a translation or asks for plain language:
- Formal, precise and direct. Cut filler, repetition and stock phrases, and do not introduce any.
- Keep the author's tense, person and strength of claim.`;

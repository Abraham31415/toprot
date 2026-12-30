// How the first screen's four pages change, as if someone worked on them. The new words are typed into the protocol and appear on every
// page as they are typed (from --start, for --type), and what stood under them goes pale. Then each page does its own work when its turn
// comes (--at): blocks arrive one after another (--n), charts grow, states change, and the figures to follow are marked. Only the part
// being shown moves (data-on), so it happens again whenever that part comes back. Nothing moves for people who ask for less motion.

export const THREAD = "bg-[var(--toprot-logo-pages-on-dark)]";
/** Text that appears a letter at a time behind a caret. At rest neither of its two backgrounds shows. */
export const TYPED = "bg-[linear-gradient(var(--color-primary),var(--color-primary)),linear-gradient(var(--color-ink),var(--color-ink))] bg-no-repeat [background-clip:border-box,text] [background-size:0_0] motion-safe:in-data-on:animate-[home-types_var(--type)_steps(44)_var(--start)_backwards]";
export const ARRIVES = "motion-safe:in-data-on:animate-[home-fade-in_.3s_ease-out_calc(var(--at)+var(--n,0)*.07s)_backwards]";
/** What stood there is gone when the new begins to arrive, so the two are never read over each other. */
export const LEAVES = "motion-reduce:invisible motion-safe:animate-[home-leaves_var(--at)_linear_both]";
/** Text and dots that fill a page from the top. */
export const WRITTEN = "motion-safe:in-data-on:animate-[home-writes_.9s_linear_calc(var(--at)+.05s)_backwards]";
/** Words and figures to follow, marked as with a pen once their page is done. */
export const MARKED = "rounded-[3px] bg-linear-to-r from-teal/30 to-teal/30 bg-no-repeat font-bold motion-safe:in-data-on:animate-[home-marks_.3s_ease-out_calc(var(--at)+1.05s)_backwards]";
/**
 * For a box whose parts take turns to be seen. For people who ask for less motion globals.css gives everything a very short transition,
 * and with one the old part would go a level at a time, over the new one.
 */
export const AT_ONCE = "motion-reduce:**:transition-none";

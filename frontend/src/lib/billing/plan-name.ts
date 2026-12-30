// Plan names are rows in the database (plans.name), first written there as "Toprot Pro". The product is spelled "ToProt", so a stored name
// goes through planTitle on its way to a page, the checkout or an email. Both spellings work, so the rows can be corrected at any time.

/** A stored plan name with the product's name spelled "ToProt". */
export const planTitle = (stored: string): string => stored.replace(/^Toprot\b/, "ToProt");

/** The plan without the product's name, for buttons and sentences: "Pro" for "ToProt Pro". */
export const shortPlanName = (name: string): string => name.replace(/^ToProt /i, "");

// Accounts made by "Sign in with ORCID" start without an email when the researcher's ORCID record shows none. Supabase needs an
// address for every account, so they get one on this domain, which receives no mail, until they add their own
// (/account/orcid/email). Nothing is ever sent to it.

export const NO_EMAIL_DOMAIN = "orcid.noemail.toprot.org";

export const placeholderEmail = (orcid: string) => `orcid-${orcid.toLowerCase()}@${NO_EMAIL_DOMAIN}`;

export const isPlaceholderEmail = (email: string | null | undefined): boolean => !!email && email.trim().toLowerCase().endsWith(`@${NO_EMAIL_DOMAIN}`);

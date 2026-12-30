import type { ReactNode } from "react";

// The look of "Continue with Google", "Sign in with Microsoft" and "Sign in with ORCID", kept identical so they sit together. Google's sign-in branding asks for
// a white button with a #747775 outline, #1F1F1F text in Roboto Medium 14 px and the full-colour G; ORCID's asks for its green iD
// icon beside the word ORCID; Microsoft's asks for its four-square logo on a light button.
// https://developers.google.com/identity/branding-guidelines, https://info.orcid.org/brand-guidelines/ and
// https://learn.microsoft.com/entra/identity-platform/howto-add-branding-in-apps
export const SOCIAL_BUTTON =
  "inline-flex h-11 items-center justify-center gap-3 rounded-control border border-[#747775] bg-white px-4 text-sm font-medium text-[#1F1F1F] " +
  "[font-family:Roboto,Arial,sans-serif] transition-colors hover:bg-[#F2F2F2] active:bg-[#E8E8E8] disabled:opacity-60";

/** ORCID's iD icon, in its brand green, as ORCID supplies it. */
export function OrcidIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden="true" focusable="false">
      <path fill="#A6CE39" d="M256 128c0 70.7-57.3 128-128 128S0 198.7 0 128 57.3 0 128 0s128 57.3 128 128z" />
      <path fill="#FFF" d="M86.3 186.2H70.9V79.1h15.4v107.1zM108.9 79.1h41.6c39.6 0 57 28.3 57 53.6 0 27.5-21.5 53.6-56.8 53.6h-41.8V79.1zm15.4 93.3h24.5c34.9 0 42.9-26.5 42.9-39.7C191.7 111.2 178 93 148 93h-23.7v79.4zM88.7 56.8c0 5.5-4.5 10.1-10.1 10.1s-10.1-4.6-10.1-10.1c0-5.6 4.5-10.1 10.1-10.1s10.1 4.6 10.1 10.1z" />
    </svg>
  );
}

/** Microsoft's four-square logo in its brand colours. */
export function MicrosoftIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 21 21" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

/** A link styled as the ORCID button: "Sign in with ORCID", "Continue with ORCID" or "Link with ORCID". */
export function OrcidButtonLink({ href, children, className = "w-full" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} className={`${SOCIAL_BUTTON} ${className}`}>
      <OrcidIcon />
      {children}
    </a>
  );
}

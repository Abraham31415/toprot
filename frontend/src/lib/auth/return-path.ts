// Where to go after signing in with Google or confirming a new account's email.
//
// The return path travels in a short-lived cookie, not in the callback address. Supabase only sends people back to addresses on its
// Redirect URLs list, and an address with "?next=..." may not be on it; the plain /auth/callback always is. A link from the
// confirmation email opened on another device has no cookie and simply goes to the home page.
export const RETURN_COOKIE = "tp_next";
export const RETURN_COOKIE_OPTIONS = { httpOnly: true, sameSite: "lax" as const, secure: true, path: "/", maxAge: 60 * 60 };

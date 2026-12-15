/** A post-login destination from a query string, accepted only when it is a same-site path we link to ourselves. */
export function safeNext(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/^\/invite\/[0-9a-f]{64}$/.test(value)) return value;
  if (value === "/shared" || value === "/reset-password") return value;
  // The Literature Explorer, with its search in the query string as URLSearchParams writes it (letters, digits and * - . _ + % & =).
  if (value.length <= 2000 && /^\/literature(\?[A-Za-z0-9*\-._+%&=]*)?$/.test(value)) return value;
  return null;
}

/** The Literature Explorer's address with save=1 added, so the save panel opens again after signing in. */
export function literatureReturnPath(search: string): string {
  const q = new URLSearchParams(search);
  q.set("save", "1");
  return `/literature?${q.toString()}`;
}

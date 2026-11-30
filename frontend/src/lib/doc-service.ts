// Server only: import this from server actions and route handlers, never from a client component.
// The document service (FastAPI on Render) is called only from the server. Its address and its shared secret are server-only environment
// variables, so neither is ever sent to a browser. Every request carries the secret in X-Toprot-Service-Key; the service refuses anything
// without it (service/app/auth.py).

export const DOC_SERVICE_KEY_HEADER = "X-Toprot-Service-Key";

let warned = false;

/** The service's base URL. NEXT_PUBLIC_DOC_SERVICE_URL is read only as a fallback while deployments move to DOC_SERVICE_URL. */
export function docServiceUrl(): string | null {
  const url = process.env.DOC_SERVICE_URL || process.env.NEXT_PUBLIC_DOC_SERVICE_URL;
  if (!process.env.DOC_SERVICE_URL && process.env.NEXT_PUBLIC_DOC_SERVICE_URL && !warned) {
    warned = true;
    console.warn(JSON.stringify({ evt: "doc_service_env_deprecated", detail: "Set DOC_SERVICE_URL and remove NEXT_PUBLIC_DOC_SERVICE_URL." }));
  }
  return url ? url.replace(/\/+$/, "") : null;
}

/** Headers for a call to the document service, including the shared secret when it is configured. */
export function docServiceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const key = process.env.DOC_SERVICE_SECRET;
  return { ...extra, ...(key ? { [DOC_SERVICE_KEY_HEADER]: key } : {}) };
}

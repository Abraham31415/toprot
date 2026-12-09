// Server only. Embeddings for meaning-based search, from Voyage AI (https://docs.voyageai.com/reference/embeddings-api).
// Turned on by the VOYAGE_API_KEY environment variable; without it the library keeps word search only.

export const EMBED_MODEL = "voyage-4-lite";
export const EMBED_DIM = 512;
const ENDPOINT = "https://api.voyageai.com/v1/embeddings";
/** Inputs per request. Voyage allows 1,000 inputs and 1M tokens; passages are at most 1,800 characters, so this stays far below both. */
export const EMBED_BATCH = 128;

export function embeddingsEnabled(): boolean {
  return !!process.env.VOYAGE_API_KEY;
}

export class EmbedError extends Error {}

type Fetch = typeof fetch;

/** Embeds texts in order, a batch per request. "document" for passages, "query" for a search. Throws EmbedError. */
export async function embedTexts(texts: string[], inputType: "document" | "query", fetchImpl: Fetch = fetch): Promise<number[][]> {
  const key = process.env.VOYAGE_API_KEY;
  if (!key) throw new EmbedError("Meaning-based search is not configured.");
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const input = texts.slice(i, i + EMBED_BATCH).map((t) => t.slice(0, 8000) || " ");
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await fetchImpl(ENDPOINT, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ input, model: EMBED_MODEL, input_type: inputType, output_dimension: EMBED_DIM }),
          signal: AbortSignal.timeout(30_000),
        });
      } catch { res = null; }
      // Retried: a dropped connection, rate limiting and server errors. Not retried: a bad request or key.
      if (res && res.status !== 429 && res.status < 500) break;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
    if (!res) throw new EmbedError("Could not reach the embedding service.");
    if (!res.ok) throw new EmbedError(`The embedding service refused the request (${res.status}).`);
    const body = (await res.json().catch(() => null)) as { data?: { embedding: number[]; index: number }[] } | null;
    const data = body?.data;
    if (!Array.isArray(data) || data.length !== input.length) throw new EmbedError("The embedding service returned an unexpected answer.");
    const sorted = [...data].sort((a, b) => a.index - b.index);
    for (const d of sorted) {
      if (!Array.isArray(d.embedding) || d.embedding.length !== EMBED_DIM || !d.embedding.every((x) => typeof x === "number" && Number.isFinite(x))) {
        throw new EmbedError("The embedding service returned an unexpected answer.");
      }
      out.push(d.embedding);
    }
  }
  return out;
}

/** pgvector's text form, e.g. "[0.1,-0.2]". */
export function vectorLiteral(v: number[]): string {
  return `[${v.map((x) => (Number.isFinite(x) ? x : 0)).join(",")}]`;
}

import { limitRequest } from "@/lib/rate-limit";
import { NextResponse, type NextRequest } from "next/server";
import { FullTextError, findFreeCopies } from "@/lib/literature/fulltext";

export const runtime = "nodejs";

/** The legal free copies of a paper, by DOI, from Unpaywall. Cached at the edge for a day: free copies change slowly. */
export async function GET(req: NextRequest) {
  const limited = limitRequest(req, "lit-fulltext", { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const doi = (req.nextUrl.searchParams.get("doi") ?? "").slice(0, 300);
  try {
    const copies = await findFreeCopies(doi, { email: process.env.LITERATURE_MAILTO || undefined });
    return NextResponse.json({ copies }, { headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=86400" } });
  } catch (e) {
    const status = e instanceof FullTextError ? e.status : 500;
    return NextResponse.json({ error: e instanceof FullTextError ? e.message : "The lookup failed. Try again." }, { status, headers: { "Cache-Control": "no-store" } });
  }
}

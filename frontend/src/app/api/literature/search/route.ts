import { limitRequest } from "@/lib/rate-limit";
import { NextResponse, type NextRequest } from "next/server";
import { LiteratureError, defaultDbs, SOURCE_INFO, type LitSource, type SearchParams, type SortKey, type Work } from "@/lib/literature/types";
import { envFromProcess, searchAll, searchLiterature } from "@/lib/literature/search";
import { projectTopic } from "@/lib/literature/project-topic";
import { rankWorks, rankWorksForProject } from "@/lib/literature/rank-results";
import { MAX_ADVANCED_QUERY } from "@/lib/literature/pubmed";
import { MAX_KEYWORDS } from "@/lib/literature/question-query";

export const runtime = "nodejs";

const text = (v: string | null, max = 200) => (v ? v.slice(0, max) : undefined);
const num = (v: string | null) => { const n = v ? parseInt(v, 10) : NaN; return Number.isFinite(n) ? n : undefined; };

/**
 * Public metadata search. Successful responses are cached at the edge so repeat searches do not use up the sources' request limits.
 * A combined search run from a project (`study`) is ordered for it, so that answer belongs to the person asking and is never shared.
 */
export async function GET(req: NextRequest) {
  const limited = limitRequest(req, "lit-search", { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const s = req.nextUrl.searchParams;
  const raw = s.get("source") ?? "openalex";
  const all = raw === "all";
  const source = (all ? "openalex" : raw) as LitSource;
  if (!all && !(source in SOURCE_INFO)) return NextResponse.json({ error: "Unknown source." }, { status: 400 });
  const dbs = (s.get("dbs") ?? "").split(",").map((d) => d.trim()).filter((d): d is LitSource => d in SOURCE_INFO).slice(0, 5);
  const sort = s.get("sort");
  const params: SearchParams = {
    source, query: source === "pubmed" ? text(s.get("query"), MAX_ADVANCED_QUERY) : undefined, keywords: text(s.get("keywords"), MAX_KEYWORDS), title: text(s.get("title")), author: text(s.get("author")), journal: text(s.get("journal")), doi: text(s.get("doi")),
    yearFrom: num(s.get("yearFrom")), yearTo: num(s.get("yearTo")), openAccess: s.get("openAccess") === "1", fullText: s.get("fullText") === "1", articleType: text(s.get("articleType"), 40), studyType: text(s.get("studyType"), 60),
    sort: sort === "cited" || sort === "newest" ? (sort as SortKey) : "relevance", page: num(s.get("page")), pageSize: num(s.get("pageSize")),
    citing: text(s.get("citing"), 20), referencedBy: text(s.get("referencedBy"), 20),
    countries: (s.get("countries") ?? "").split(",").map((c) => c.trim().toLowerCase()).filter((c) => /^([a-z]{2}|africa)$/.test(c)).slice(0, 20),
    excludeRetracted: s.get("excludeRetracted") === "1",
  };
  try {
    const study = all && params.sort === "relevance" ? s.get("study") : null;
    const topic = study ? await projectTopic(study) : null;
    const rank = topic ? (searched: string, works: Work[]) => rankWorksForProject(searched, works, topic) : rankWorks;
    const found = all ? await searchAll(params, dbs.length ? dbs : defaultDbs(!!process.env.SEMANTIC_SCHOLAR_API_KEY), { ...envFromProcess(), rank }) : await searchLiterature(params);
    const result = topic ? { ...found, forProject: true } : found;
    // A combined search where a database failed is not cached, so "Try again" asks that database again.
    const partial = result.perSource?.some((o) => o.error);
    return NextResponse.json(result, { headers: { "Cache-Control": partial ? "no-store" : study ? "private, max-age=300" : "public, s-maxage=1800, stale-while-revalidate=3600" } });
  } catch (e) {
    if (e instanceof LiteratureError) {
      const headers: Record<string, string> = { "Cache-Control": "no-store" };
      if (e.retryAfter) headers["Retry-After"] = String(e.retryAfter);
      return NextResponse.json({ error: e.message, retryAfter: e.retryAfter }, { status: e.status, headers });
    }
    return NextResponse.json({ error: "The search failed. Try again." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

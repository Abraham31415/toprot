import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ topic: vi.fn(), all: vi.fn(), one: vi.fn(), plain: vi.fn(), project: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ limitRequest: () => null }));
vi.mock("@/lib/literature/project-topic", () => ({ projectTopic: m.topic }));
vi.mock("@/lib/literature/search", () => ({ envFromProcess: () => ({}), searchAll: m.all, searchLiterature: m.one }));
vi.mock("@/lib/literature/rank-results", () => ({ rankWorks: m.plain, rankWorksForProject: m.project }));
import { GET } from "../route";

const ask = async (q: string) => { const r = await GET(new NextRequest(`http://x/api/literature/search?keywords=ROP&${q}`)); return { body: await r.json(), cache: r.headers.get("Cache-Control") }; };
beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.one.mockResolvedValue({ works: [] });
  m.all.mockImplementation(async (_p, _d, env) => { await env.rank("ROP", []); return { works: [], perSource: [] }; });
});

describe("ordering a search for a project", () => {
  it("uses the project and never shares the answer", async () => {
    m.topic.mockResolvedValue({ title: "T", words: "" });
    const r = await ask("source=all&study=s1");
    expect(m.project).toHaveBeenCalled(); expect(r.body.forProject).toBe(true); expect(r.cache).toBe("private, max-age=300");
  });
  it("orders as for anyone when the project cannot be read, still without sharing", async () => {
    m.topic.mockResolvedValue(null);
    const r = await ask("source=all&study=s1");
    expect(m.plain).toHaveBeenCalled(); expect(r.body.forProject).toBeUndefined(); expect(r.cache).toMatch(/^private/);
  });
  it("leaves other searches shared and does not look up a project", async () => {
    expect((await ask("source=all")).cache).toMatch(/^public/);
    expect((await ask("source=pubmed&study=s1")).cache).toMatch(/^public/);
    expect((await ask("source=all&study=s1&sort=newest")).cache).toMatch(/^public/);
    expect(m.topic).not.toHaveBeenCalled();
  });
});

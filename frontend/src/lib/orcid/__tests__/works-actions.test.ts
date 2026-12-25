// "Import my publications from ORCID" ticks every work with a DOI; more than the action takes at once must be refused with a
// message, never dropped silently.
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/profile", () => ({ getCurrentProfile: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
const save = vi.fn(async (_studyId: string, items: unknown[]) => ({ saved: items.length, skipped: [] as unknown[], failed: [] as unknown[] }));
vi.mock("@/app/literature/actions", () => ({ saveWorksToStudy: save }));

const STUDY = "11111111-1111-4111-8111-111111111111";
const works = (n: number) => Array.from({ length: n }, (_, i) => ({ doi: `10.1000/work.${i}` }));
beforeEach(() => { save.mockClear(); });

it("adds up to 100 works, 25 at a time", async () => {
  const { addOrcidWorksToProject } = await import("../works-actions");
  const r = await addOrcidWorksToProject(STUDY, works(100));
  expect(r).toEqual({ saved: 100, skipped: 0, failed: 0 });
  expect(save).toHaveBeenCalledTimes(4);
});

it("refuses more than 100 works with a message rather than leaving some out", async () => {
  const { addOrcidWorksToProject } = await import("../works-actions");
  const r = await addOrcidWorksToProject(STUDY, works(150));
  expect(r.error).toMatch(/at most 100 works/);
  expect(r.saved).toBeUndefined();
  expect(save).not.toHaveBeenCalled();
});

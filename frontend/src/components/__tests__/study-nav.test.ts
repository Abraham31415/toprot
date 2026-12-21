import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/studies/s1/protocol" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
import { StageNavView } from "../study-nav";

const render = (studyDesign: string | null, active: Parameters<typeof StageNavView>[0]["active"], storedStage: string | null = null) =>
  renderToStaticMarkup(createElement(StageNavView, { studyId: "s1", active, studyDesign, storedStage }));

describe("study stage navigation", () => {
  it("shows the five stages and the protocol builder's tabs for a full study", () => {
    const out = render("Analytical cross-sectional study", "protocol");
    for (const s of ["Research Project", "Full protocol builder", "Research execution", "Dissertation builder", "Manuscript builder"]) expect(out).toContain(s);
    expect(out).toContain("Stage 2 of 5: Full protocol builder");
    expect(out).toMatch(/aria-current="step"[^>]*>[\s\S]*?Full protocol builder/);
    expect(out).toContain('href="/studies/s1/review"');
    expect(out).toContain("Supervisor approval");
    expect(out).not.toContain('href="/studies/s1/deviations"');
    expect(out).toContain("Tools");
  });

  it("shows only Research Project and the Manuscript builder for a case report", () => {
    const out = render("Case report", "writing");
    expect(out).toContain("Stage 2 of 2: Manuscript builder");
    expect(out).not.toContain("Research execution");
    expect(out).not.toContain("not on this project");
  });

  it("names the stage's purpose on a systematic review", () => {
    const out = render("Systematic review", "screening");
    expect(out).toContain("Stage 3 of 5: The review");
    expect(out).toContain("Review protocol");
  });

  it("keeps an old link outside the path working, with a short note", () => {
    const out = render("Case report", "data");
    expect(out).toContain("not on this project");
    expect(out).toContain('href="/studies/s1/data"');
  });

  it("shows all five stages before a design is chosen", () => {
    const out = render(null, "milestones");
    expect(out).toContain("Stage 1 of 5: Research Project");
    expect(out).toContain('href="/studies/s1"');
  });

  it("marks stages after the project's stage as not started, wherever you are", () => {
    const out = render("Prospective cohort study", "writing", "protocol");
    expect(out).toContain("Stage 4 of 5: Dissertation builder");
    expect(out.match(/Not started/g)?.length).toBe(3);
    expect(render("Prospective cohort study", "writing", "manuscript")).not.toContain("Not started");
  });
});

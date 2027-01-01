import { describe, expect, it } from "vitest";
import { buildSystem } from "@/lib/assistant/prompts";
import { TASKS } from "@/lib/assistant/tasks";
import { COMPLETE_SYSTEM, DRAFT_SYSTEM, REVIEW_SYSTEM, REWRITE_SYSTEM } from "@/lib/writing/ai";
import { EDITING_STYLE, SCIENTIFIC_STYLE } from "../style";

describe("scientific writing style", () => {
  it("goes with every prompt that drafts text, and not with one that only reviews", () => {
    for (const s of [DRAFT_SYSTEM, COMPLETE_SYSTEM, buildSystem(Object.values(TASKS)[0], [])]) expect(s).toContain(SCIENTIFIC_STYLE);
    expect(REWRITE_SYSTEM).toContain(EDITING_STYLE);
    expect(REVIEW_SYSTEM).not.toContain("Scientific writing style");
  });
});

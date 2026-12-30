import { beforeEach, describe, expect, it, vi } from "vitest";
const load = vi.hoisted(() => vi.fn());
vi.mock("../actions", () => ({ loadSuggestions: load }));
import { recoverAnswer } from "../recover";

const asked = [{ rowId: "r1", columns: [{ id: "design" as const, label: "Study design" }] }];
const answer = [{ rowId: "r1", column: "design", state: "suggested", source: "abstract", value: "Cohort", quote: "cohort", page: null }];
const opts = { stop: { current: false }, tries: 4, waitMs: 1 };
beforeEach(() => { load.mockReset(); opts.stop.current = false; });

describe("recoverAnswer", () => {
  it("keeps checking through failures until the answer is on file", async () => {
    load.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ok: true, suggestions: [] }).mockResolvedValueOnce({ ok: true, suggestions: answer });
    expect(await recoverAnswer("s", asked, "abstract", opts)).toEqual(answer);
    expect(load).toHaveBeenCalledTimes(3);
  });
  it("gives up when the answer never arrives, and at once when stopped", async () => {
    load.mockResolvedValue({ ok: true, suggestions: [] });
    expect(await recoverAnswer("s", asked, "abstract", opts)).toBeNull();
    load.mockClear(); opts.stop.current = true;
    expect(await recoverAnswer("s", asked, "abstract", opts)).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });
});

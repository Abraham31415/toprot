import { describe, expect, it } from "vitest";
import { needsYou } from "../needs-you";

const base = { me: "ME", today: "2027-01-10", titles: new Map([["S1", "Cataract study"], ["S2", "ROP audit"]]), threads: [], comments: [], milestones: [], versions: [], forms: [], responses: new Map<string, number>() };

describe("Needs you", () => {
  it("lists review threads where someone else spoke last", () => {
    const r = needsYou({ ...base,
      threads: [{ id: "T1", study_id: "S1", section: "general" }, { id: "T2", study_id: "S1", section: "protocol:title" }, { id: "T3", study_id: "S2", section: "general" }],
      comments: [
        { thread_id: "T1", author_id: "SUP", created_at: "2027-01-01" }, { thread_id: "T1", author_id: "ME", created_at: "2027-01-02" },
        { thread_id: "T2", author_id: "ME", created_at: "2027-01-01" }, { thread_id: "T2", author_id: "SUP", created_at: "2027-01-03" },
        { thread_id: "T3", author_id: "ME", created_at: "2027-01-03" },
      ] });
    expect(r).toEqual([{ key: "c-S1", kind: "comment", title: "1 review comment to answer", detail: "Cataract study", href: "/studies/S1/review", tone: "urgent" }]);
  });
  it("lists overdue milestones, the REC reminder and open forms, most pressing first", () => {
    const r = needsYou({ ...base,
      forms: [{ id: "F1", study_id: "S2", title: "Exit survey" }], responses: new Map([["F1", 12]]),
      versions: [{ study_id: "S1", status: "registered", version_number: 1, rec_approved_on: null }, { study_id: "S1", status: "draft", version_number: 2 }, { study_id: "S2", status: "registered", version_number: 1, rec_approved_on: "2026-12-01" }],
      milestones: [
        { study_id: "S1", milestone_type: "ethics_submitted", status: "in_progress", target_date: "2027-01-05" },
        { study_id: "S1", milestone_type: "data_collection_complete", status: "pending", target_date: "2027-02-01" },
        { study_id: "S2", milestone_type: "ethics_submitted", status: "complete", target_date: "2026-01-01" },
      ] });
    expect(r.map((i) => i.kind)).toEqual(["milestone", "rec", "form"]);
    expect(r[0]).toMatchObject({ title: "Ethics submitted is overdue", href: "/studies/S1/milestones" });
    expect(r[1]).toMatchObject({ title: "Mark REC approval when it comes", detail: "Cataract study, protocol version 1" });
    expect(r[2].detail).toBe("ROP audit, 12 so far");
  });
  it("leaves out the REC reminder where it is switched off", () => {
    expect(needsYou({ ...base, versions: [{ study_id: "S1", status: "registered", version_number: 3 }], noRecReminder: new Set(["S1"]) })).toEqual([]);
  });
});

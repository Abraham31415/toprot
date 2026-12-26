import { describe, expect, it } from "vitest";
import type { QualitySnapshot } from "@/lib/protocol/quality";
import { protocolToText } from "../data";

const snap = { study_title: "Eye study", objectives: [], variables: [], inclusion_criteria: [], exclusion_criteria: [] } as unknown as QualitySnapshot;

describe("the protocol as the assistant reads it", () => {
  it("includes the protocol's abbreviations, sorted, and its operational definitions", () => {
    const text = protocolToText(snap, {
      abbreviations: [{ short: "VA", meaning: "Visual acuity" }, { short: "DR", meaning: "Diabetic retinopathy" }, { short: "X", meaning: "" }],
      definitions: [{ term: "Case", definition: "Any DR on fundus photographs" }],
    });
    expect(text).toContain("Abbreviations:\n  - DR: Diabetic retinopathy\n  - VA: Visual acuity\nOperational definitions:\n  - Case: Any DR on fundus photographs");
    expect(text).not.toContain("  - X:");
  });

  it("leaves both lists out when the protocol has none", () => {
    const text = protocolToText(snap);
    expect(text).toContain("Study title: Eye study");
    expect(text).not.toContain("Abbreviations:");
    expect(text).not.toContain("Operational definitions:");
  });
});

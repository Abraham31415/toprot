import { describe, expect, it } from "vitest";
import { questionnaireTarget, tieState } from "../questionnaire-link";

const v1 = { id: "v1", version_number: 1, status: "registered", rec_approved_on: "2026-11-05" };
const v2 = { id: "v2", version_number: 2, status: "draft" };

describe("questionnaires tied to the protocol in force", () => {
  it("ties new saves to the locked version, even while an amendment is drafted", () => {
    expect(questionnaireTarget([v2, v1])?.id).toBe("v1");
    expect(questionnaireTarget([{ id: "d", version_number: 1, status: "draft" }])?.id).toBe("d");
    expect(questionnaireTarget([])).toBeNull();
  });

  it("says how each questionnaire stands", () => {
    expect(tieState("v1", [v2, v1])).toMatchObject({ kind: "approved", text: "Tied to the REC approved protocol (v1)." });
    expect(tieState("v1", [{ ...v1, rec_approved_on: null }]).kind).toBe("locked");
    expect(tieState("v2", [v2, v1]).kind).toBe("older");
    expect(tieState("d", [{ id: "d", version_number: 1, status: "draft" }]).kind).toBe("draft");
    expect(tieState(null, [v1]).kind).toBe("none");
  });
});

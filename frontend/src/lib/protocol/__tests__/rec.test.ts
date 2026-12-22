import { describe, expect, it } from "vitest";
import { checkRecDate, isRecLetterPath, recLetterPath, recSummary } from "../rec";

const S = "11111111-1111-4111-8111-111111111111", V = "22222222-2222-4222-8222-222222222222", F = "33333333-3333-4333-8333-333333333333";

describe("REC approval mark", () => {
  it("stores the letter only inside the version's folder, as a PDF or image", () => {
    const p = recLetterPath(S, V, F, "application/pdf");
    expect(p).toBe(`${S}/${V}/rec-approval-letter-${F}.pdf`);
    expect(isRecLetterPath(p!, S, V)).toBe(true);
    expect(isRecLetterPath(p!, S, F)).toBe(false);
    expect(isRecLetterPath(`${S}/${V}/../x.pdf`, S, V)).toBe(false);
    expect(recLetterPath(S, V, F, "text/html")).toBeNull();
  });

  it("accepts a real past date and refuses future or impossible ones", () => {
    const today = new Date("2027-03-10T12:00:00Z");
    expect(checkRecDate("2027-03-03", today)).toBeNull();
    expect(checkRecDate("2027-03-11", today)).toBeNull(); // a day's grace for time zones
    expect(checkRecDate("2027-04-01", today)).toMatch(/future/);
    expect(checkRecDate("2027-02-30", today)).toMatch(/date/);
    expect(checkRecDate("", today)).toMatch(/date/);
    expect(checkRecDate("1980-01-01", today)).toMatch(/year/);
  });

  it("sums the mark up in one line", () => {
    expect(recSummary({ rec_approved_on: "2027-03-03", rec_reference: "SOMREC-114" })).toBe("REC approved on 3 March 2027, reference SOMREC-114");
    expect(recSummary({ rec_approved_on: "2027-03-03" })).toBe("REC approved on 3 March 2027");
    expect(recSummary({ rec_approved_on: null })).toBeNull();
  });
});

describe("Research execution's REC warning", () => {
  it("is gentle, and only shows while the locked version is unmarked or an amendment waits", async () => {
    const { recNotice } = await import("../rec");
    expect(recNotice("not_approved")).toMatch(/not marked REC approved/);
    expect(recNotice("amendment_pending")).toMatch(/amendment/);
    expect(recNotice("approved")).toBeNull();
    expect(recNotice(null)).toBeNull();
  });
});

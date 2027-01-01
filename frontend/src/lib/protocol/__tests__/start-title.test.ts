import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/collab/next-path";
import { returnWithDesign, safeReturnPath } from "@/lib/tools/design-handoff";
import { carriesTitle, newProjectPath, PUBLIC_TITLE_CHARS } from "../start-title";

const titleIn = (path: string) => new URL(path, "https://x.test").searchParams.get("title");

describe("a study title carried to the new project form", () => {
  it("always makes an address that sign-in and the Study Design Assistant accept, in any alphabet", () => {
    for (const t of ["Is 5% + 3 > 7?", "ማ".repeat(PUBLIC_TITLE_CHARS), "😀".repeat(PUBLIC_TITLE_CHARS), "a/../b\\c"]) {
      const path = newProjectPath(t);
      expect(safeNext(path), t.slice(0, 10)).toBe(path);
      expect(safeReturnPath(path), t.slice(0, 10)).toBe(path);
      expect(carriesTitle(path)).toBe(true);
      expect(t.startsWith(titleIn(path)!)).toBe(true);
    }
    expect(newProjectPath(" \n ")).toBe("/dashboard");
    expect(carriesTitle("/dashboard")).toBe(false);
  });

  it("keeps the title when the Study Design Assistant sends a design back", () => {
    const back = returnWithDesign(newProjectPath("Anaemia in pregnancy"), "Case-control study");
    expect(titleIn(back)).toBe("Anaemia in pregnancy");
    expect(new URL(back, "https://x.test").searchParams.get("design")).toBe("Case-control study");
  });

  it("accepts only the dashboard with a title in it, not lookalikes", () => {
    for (const bad of ["/dashboardx?title=a", "/dashboard?title=a b", "/dashboard?title=a#b", "/dashboard?title=a//..\\evil", "//dashboard?title=a", `/dashboard?title=${"a".repeat(2000)}`, "/studies/x?title=a%20"]) {
      expect(safeReturnPath(bad), bad.slice(0, 40)).toBeNull();
    }
  });
});

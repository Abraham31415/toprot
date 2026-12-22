import { describe, expect, it } from "vitest";
import { navGroups } from "../app-shell";

describe("main menu", () => {
  const groups = navGroups();
  const items = groups.flatMap((g) => g.items);

  it("has three groups and eleven items for most people (twelve with Supervision), short enough to fit a laptop screen", () => {
    expect(groups.map((g) => g.label)).toEqual(["Work", "Research", "Account"]);
    expect(items.filter((i) => !i.supervisorsOnly)).toHaveLength(11);
    expect(items).toHaveLength(12);
  });

  it("keeps Literature, the PDF library and Data Studio, and drops Writing and Citations as items", () => {
    const hrefs = items.map((i) => i.href);
    expect(hrefs).toEqual(expect.arrayContaining(["/literature", "/library", "/data-studio"]));
    expect(hrefs).not.toContain("/writing");
    expect(hrefs).not.toContain("/citations");
  });

  it("still highlights an item on the old Writing and Citations addresses", () => {
    expect(items.find((i) => i.href === "/dashboard")?.also).toContain("/writing");
    expect(items.find((i) => i.href === "/tools")?.also).toContain("/citations");
  });

  it("shows Supervision only to people who supervise or review a project", () => {
    expect(items.filter((i) => i.supervisorsOnly).map((i) => i.href)).toEqual(["/supervisor"]);
  });
});

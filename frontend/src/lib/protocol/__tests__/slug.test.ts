import { describe, expect, it } from "vitest";
import { assignSlugs } from "../slug";

describe("variable slugs", () => {
  it("keeps a stored slug when the variable is renamed", () => {
    expect(assignSlugs([{ variable_name: "Age at enrolment", variable_slug: "age" }, { variable_name: "Sex", variable_slug: "sex" }])).toEqual(["age", "sex"]);
  });

  it("keeps the second of two same-named variables' slug when the first is removed", () => {
    const both = [{ variable_name: "Weight", variable_slug: "weight" }, { variable_name: "Weight", variable_slug: "weight_2" }];
    expect(assignSlugs(both)).toEqual(["weight", "weight_2"]);
    expect(assignSlugs(both.slice(1))).toEqual(["weight_2"]);
  });

  it("gives new rows a slug from their name, unique against every stored slug, even later ones", () => {
    expect(assignSlugs([{ variable_name: "Age" }, { variable_name: "Age (years)", variable_slug: "age" }, { variable_name: "Sex", variable_slug: "" }])).toEqual(["age_2", "age", "sex"]);
  });

  it("gives rows without a name no slug, and repairs a repeated stored slug", () => {
    expect(assignSlugs([{ variable_name: " ", variable_slug: "x" }, { variable_name: "X", variable_slug: "x" }, { variable_name: "Y", variable_slug: "x" }])).toEqual(["", "x", "y"]);
  });
});

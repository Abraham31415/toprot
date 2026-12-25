// Regression (data audit, Dec 2026): the SPSS writer makes 8-byte short names by cutting each name; on a clash it falls back to "V<position>", which can itself
// clash with an earlier variable's short name. Two variables then share a short name, and the long-name record maps both to one name.
import { describe, expect, it } from "vitest";
import { writeSav } from "@/lib/datastudio/write/sav";
import { parseFile } from "@/lib/datastudio/parse";
import type { Dataset } from "@/lib/datastudio/types";

describe("SPSS export: short names stay unique", () => {
  it("keeps every variable's name when a fallback short name is already used", async () => {
    // A headerless import names columns V1, V2, ...; after deleting V1 and V2 the dataset starts with V3.
    const d: Dataset = {
      variables: [
        { name: "V3", type: "numeric", measure: "scale" },
        { name: "visual_acuity_right", type: "numeric", measure: "scale" },
        { name: "visual_acuity_left", type: "numeric", measure: "scale" },
      ],
      columns: [[1, 2], [3, 4], [5, 6]],
    };
    const back = (await parseFile(writeSav(d).bytes, "x.sav")).dataset;
    expect(back.variables.map((v) => v.name)).toEqual(["V3", "visual_acuity_right", "visual_acuity_left"]);
    expect(back.columns).toEqual([[1, 2], [3, 4], [5, 6]]);
  });
});

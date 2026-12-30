import { describe, expect, it } from "vitest";
import { formatKind } from "@/components/service-icon";
import { OUTPUT_INFO } from "@/lib/protocol/outputs";

describe("formatKind", () => {
  it("gives every generated protocol output a plain icon", () => {
    expect(formatKind(OUTPUT_INFO.data_dictionary.format)).toBe("word");
    expect(formatKind(OUTPUT_INFO.kobo_form.format)).toBe("spreadsheet");
    expect(formatKind(OUTPUT_INFO.redcap_form.format)).toBe("spreadsheet");
    expect(formatKind(OUTPUT_INFO.stata_skeleton.format)).toBe("script");
    for (const info of Object.values(OUTPUT_INFO)) expect(formatKind(info.format)).not.toBeNull();
  });

  it("reads the questionnaire builder's download labels", () => {
    expect(formatKind("Download Word (.docx)")).toBe("word");
    expect(formatKind("Download XLSForm (.xlsx)")).toBe("spreadsheet");
    expect(formatKind("Download REDCap dictionary (.csv)")).toBe("spreadsheet");
    expect(formatKind("Something else")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  COUNTRY_CODES, cleanSites, countryList, countryName, hasCountry, regionOf, rememberedChoices, siteFromRor, siteLabel, siteRegion, sitesPhrase, sitesSampleCheck, sitesText,
} from "../sites";
import { buildBlockContent, contentText, methodsSentences } from "@/lib/writing/protocol-blocks";

describe("study sites", () => {
  it("reads an older protocol's single site as its first site, with no country", () => {
    expect(cleanSites([], "Mulago National Referral Hospital")).toEqual([{ name: "Mulago National Referral Hospital" }]);
    expect(cleanSites(null, "  ")).toEqual([]);
  });

  it("keeps known fields only and checks each one", () => {
    expect(cleanSites([
      { name: "  Aga Khan  University ", country: "ke", city: "Nairobi", sample_size: "120", ror_id: "https://ror.org/01zv98a09", region: "Eastern Africa", extra: 1 },
      { name: "X", country: "ZZ", sample_size: -3, ror_id: "javascript:alert(1)", region: "Mars" },
      { name: "", country: "", city: "" },
      "junk",
    ])).toEqual([
      { name: "Aga Khan University", country: "KE", city: "Nairobi", sample_size: 120, ror_id: "https://ror.org/01zv98a09", region: "Eastern Africa" },
      { name: "X" },
    ]);
    expect(cleanSites(Array.from({ length: 40 }, (_, i) => ({ name: `S${i}` })))).toHaveLength(30);
  });

  it("knows every country's region", () => {
    expect(COUNTRY_CODES.length).toBeGreaterThan(240);
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    expect(regionOf("ug")).toBe("Eastern Africa");
    expect(regionOf("NG")).toBe("Western Africa");
    expect(regionOf("IN")).toBe("Southern Asia");
    expect(regionOf("GB")).toBe("Northern Europe");
    expect(regionOf("")).toBe("");
    expect(siteRegion({ name: "A", country: "UG", region: "Middle Africa" })).toBe("Middle Africa");
    expect(siteRegion({ name: "A", country: "UG" })).toBe("Eastern Africa");
    expect(countryName("UG")).toBe("Uganda");
    expect(countryName("XK")).toBe("Kosovo");
  });

  it("names every country from a fixed list, sorted, so the server and the browser show the same names in the same order", () => {
    // These four are named differently by Node and by Chrome when taken from Intl, which broke hydration of the protocol page.
    expect([countryName("HK"), countryName("MO"), countryName("PS"), countryName("FK")]).toEqual(["Hong Kong", "Macao", "Palestine", "Falkland Islands"]);
    expect(countryName("zz")).toBe("ZZ");
    const list = countryList();
    expect(list.map((c) => c.code).sort()).toEqual([...COUNTRY_CODES].sort());
    expect(list.map((c) => c.name)).toEqual([...list.map((c) => c.name)].sort((a, b) => a.localeCompare(b, "en")));
  });

  it("reads a ROR record, in the current and the older format", () => {
    expect(siteFromRor({
      id: "https://ror.org/03dmz0111",
      names: [{ value: "Makerere Univ", types: ["acronym"] }, { value: "Makerere University", types: ["ror_display", "label"] }],
      locations: [{ geonames_details: { name: "Kampala", country_code: "UG", country_name: "Uganda" } }],
    })).toEqual({ name: "Makerere University", ror_id: "https://ror.org/03dmz0111", country: "UG", city: "Kampala" });
    expect(siteFromRor({ id: "https://ror.org/02jx3x895", name: "University College London", country: { country_code: "GB" }, addresses: [{ city: "London" }] }))
      .toEqual({ name: "University College London", ror_id: "https://ror.org/02jx3x895", country: "GB", city: "London" });
    expect(siteFromRor({ names: [] })).toBeNull();
  });

  it("words sites for labels, sentences and the protocol", () => {
    const sites = [{ name: "Mulago Hospital", city: "Kampala", country: "UG", sample_size: 200 }, { name: "Kenyatta Hospital", country: "KE", sample_size: 150 }];
    expect(siteLabel(sites[0])).toBe("Mulago Hospital, Kampala, Uganda");
    expect(sitesText(sites)).toBe("Mulago Hospital, Kampala, Uganda; Kenyatta Hospital, Kenya");
    expect(sitesPhrase(sites)).toBe("Mulago Hospital (Kampala, Uganda) and Kenyatta Hospital (Kenya)");
    expect(hasCountry(sites, "ke")).toBe(true);
    expect(sitesSampleCheck(sites, 400)).toEqual({ sum: 350, differs: true });
    expect(sitesSampleCheck(sites, 350)).toEqual({ sum: 350, differs: false });
    expect(sitesSampleCheck([sites[0]], 400)).toBeNull();
    const p = { version: 1, site: "Mulago Hospital", sites, study_design: "cross-sectional" };
    expect(contentText(buildBlockContent("setting", p))).toContain("Study sites: Mulago Hospital (Kampala, Uganda) and Kenyatta Hospital (Kenya).");
    expect(contentText(buildBlockContent("setting", p))).toContain("Planned sample size by site: Mulago Hospital 200; Kenyatta Hospital 150.");
    expect(methodsSentences(p)[0]).toBe("This cross-sectional study will be conducted at Mulago Hospital (Kampala, Uganda) and Kenyatta Hospital (Kenya).");
    // An older protocol with only the single site reads as before.
    expect(methodsSentences({ version: 1, site: "Mulago Hospital", study_design: "cross-sectional" })[0]).toBe("This cross-sectional study will be conducted at Mulago Hospital.");
  });

  it("remembers earlier sites and committees, newest first, without repeats", () => {
    expect(rememberedChoices([
      { sites: [{ name: "Mulago Hospital", country: "UG", sample_size: 10 }], ethical_approval_body: "SOMREC" },
      { site: "Mulago Hospital", sites: [{ name: "Mulago Hospital", country: "UG" }], ethical_approval_body: " somrec " },
      { site: "Old site", ethical_approval_body: null },
    ])).toEqual({ sites: [{ name: "Mulago Hospital", country: "UG" }, { name: "Old site" }], ethics: ["SOMREC"] });
  });
});

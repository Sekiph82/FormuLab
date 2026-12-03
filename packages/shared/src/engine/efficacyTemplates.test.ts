import { describe, expect, it } from "vitest";
import { EFFICACY_TEST_TEMPLATES, templatesForClaim, testDefinitionFromTemplate } from "./efficacyTemplates";
import { testDefinitionSchema } from "../schemas/testDefinitions";
import { CLAIM_CATEGORIES } from "../schemas/claimsLabels";

describe("ECO-01.017 efficacy and challenge test templates", () => {
  it("links claim categories to the tests that can substantiate them", () => {
    expect(templatesForClaim("antibacterial").map((t) => t.code)).toEqual(["TPL-BACT-SUSP"]);
    expect(templatesForClaim("disinfectant").map((t) => t.code)).toEqual(["TPL-BACT-SUSP", "TPL-YEAST-SUSP", "TPL-VIRUCIDAL"]);
    expect(templatesForClaim("vegan")).toEqual([]);
    expect(templatesForClaim(undefined)).toEqual([]);
    for (const t of EFFICACY_TEST_TEMPLATES) for (const c of t.substantiates) expect(CLAIM_CATEGORIES).toContain(c);
  });

  it("creates valid, unverified test definitions that carry no invented acceptance criteria", () => {
    for (const t of EFFICACY_TEST_TEMPLATES) {
      const def = testDefinitionFromTemplate(t, `${t.code}-1`, "2026-12-03T00:00:00Z");
      expect(testDefinitionSchema.safeParse(def).success).toBe(true);
      expect(def.verificationStatus).toBe("not_verified");
      expect(def.minimum ?? def.maximum ?? def.targetValue ?? def.passFailLogic).toBeUndefined();
      expect(def.description).toMatch(/Acceptance criteria must be entered from the standard/);
    }
    expect(EFFICACY_TEST_TEMPLATES.find((t) => t.code === "TPL-PET")?.productSafety).toBe(true);
  });
});

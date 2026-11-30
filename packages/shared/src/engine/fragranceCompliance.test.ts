import { describe, expect, it } from "vitest";
import { checkFragranceCompliance } from "./fragranceCompliance";
import type { FragranceDeclaration } from "../schemas/regulatory";
import type { FormulationLine } from "../schemas/formulation";

// ECO-01.013
const line = (id: string, materialCode: string, percent: string): FormulationLine => ({
  id, lineNumber: 1, phase: "A", displayName: id, percent, isQsToHundred: false, functions: [], materialCode,
  provenance: { origin: "chemist_override", evidenceClaimIds: [] },
});
const decl = (over: Partial<FragranceDeclaration> & { id: string; materialCode: string }): FragranceDeclaration => ({
  schemaVersion: "1.0", documentReference: "IFRA CoC ref 117", issuedAt: "2026-01-10", ifraAmendment: "51",
  ifraMaxUsePercent: { "9": "1.5", "5A": "0.4" },
  allergens: [{ name: "Limonene", casNumber: "5989-27-5", percentInFragrance: "2" }, { name: "Linalool", casNumber: "78-70-6", percentInFragrance: "0.4" }],
  rightsBasis: "supplier_document", verificationStatus: "verified", ...over,
});

describe("fragrance allergens and IFRA levels", () => {
  const lines = [line("Fragrance A", "FR-A", "0.8"), line("Fragrance B", "FR-B", "0.5"), line("Base", "BASE", "98.7")];
  const declarations = [
    decl({ id: "d1", materialCode: "FR-A" }),
    decl({ id: "d2", materialCode: "FR-B", allergens: [{ name: "Limonene", casNumber: "5989-27-5", percentInFragrance: "1" }] }),
  ];

  it("adds allergen contributions across fragrances and applies the rinse-off threshold", () => {
    const r = checkFragranceCompliance({ lines, fragranceMaterialCodes: ["FR-A", "FR-B"], declarations, productType: "rinse_off", ifraCategory: "9" });
    // Limonene: 0.8 × 2% + 0.5 × 1% = 0.021%; Linalool: 0.8 × 0.4% = 0.0032%.
    expect(r.allergens).toEqual([
      { name: "Limonene", casNumber: "5989-27-5", productPercent: "0.021", labelRequired: true, fromMaterials: ["FR-A", "FR-B"] },
      { name: "Linalool", casNumber: "78-70-6", productPercent: "0.0032", labelRequired: false, fromMaterials: ["FR-A"] },
    ]);
    expect(r.thresholdPercent).toBe("0.01");
    expect(r.ifraExceedances).toEqual([]);
    expect(r.complete).toBe(true);
  });

  it("uses the leave-on threshold and flags a fragrance above its certified IFRA level", () => {
    const r = checkFragranceCompliance({ lines, fragranceMaterialCodes: ["FR-A", "FR-B"], declarations, productType: "leave_on", ifraCategory: "5A" });
    expect(r.allergens.map((a) => a.labelRequired)).toEqual([true, true]);
    expect(r.ifraExceedances).toEqual([
      "Fragrance A at 0.8% exceeds its certified IFRA level of 0.4% for category 5A (IFRA CoC ref 117, IFRA amendment 51).",
      "Fragrance B at 0.5% exceeds its certified IFRA level of 0.4% for category 5A (IFRA CoC ref 117, IFRA amendment 51).",
    ]);
  });

  it("never uses an unverified or missing declaration, and reports what it could not check", () => {
    const r = checkFragranceCompliance({
      lines, fragranceMaterialCodes: ["FR-A", "FR-B"],
      declarations: [decl({ id: "d1", materialCode: "FR-A", verificationStatus: "not_verified" })],
    });
    expect(r.allergens).toEqual([]);
    expect(r.gaps).toEqual([
      "Product type (leave-on or rinse-off) is not set, so the labelling threshold is unknown.",
      "IFRA product category is not set, so certified use levels cannot be checked.",
      "Fragrance A: the supplier declaration is not verified yet; its allergens and IFRA level are not checked.",
      "Fragrance B: no supplier allergen/IFRA declaration recorded; its allergens and IFRA level are not checked.",
    ]);
    expect(r.complete).toBe(false);
  });

  it("uses the newest verified certificate and reports a category the certificate does not cover", () => {
    const r = checkFragranceCompliance({
      lines: [line("Fragrance A", "FR-A", "1.2")], fragranceMaterialCodes: ["FR-A"], productType: "rinse_off", ifraCategory: "11A",
      declarations: [decl({ id: "old", materialCode: "FR-A", issuedAt: "2025-01-01", ifraMaxUsePercent: { "11A": "5" } }), decl({ id: "new", materialCode: "FR-A", issuedAt: "2026-06-01" })],
    });
    expect(r.gaps).toEqual(["Fragrance A: the IFRA certificate (IFRA CoC ref 117) gives no level for category 11A."]);
  });

  it("applies a market-specific threshold with its source", () => {
    const r = checkFragranceCompliance({ lines, fragranceMaterialCodes: ["FR-A", "FR-B"], declarations, productType: "rinse_off", ifraCategory: "9", thresholdOverride: { percent: "0.05", source: "Market X rule" } });
    expect(r.allergens.every((a) => !a.labelRequired)).toBe(true);
    expect(r.thresholdSource).toBe("Market X rule");
  });
});

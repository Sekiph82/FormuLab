import { describe, expect, it } from "vitest";
import { buildSdsDraft, concentrationBand, incompleteSdsSections, SDS_SECTION_TITLES } from "./sdsDraft";
import { classifyGhsMixture } from "./ghsMixture";
import type { MaterialHazardRecord } from "../schemas/safety";
import type { RawMaterial } from "../schemas/materials";

// ECO-01.012
const hazard = (id: string, casNumber: string, statementCode: string, category?: string): MaterialHazardRecord => ({
  schemaVersion: "1.0", id, casNumber, statementCode, category, hazardClass: "other", pictograms: [], verificationStatus: "verified", effectiveFrom: "2026-01-01",
});
const ingredients = [
  { cas: "64-17-5", percent: "3.2", lineIds: ["a"] },
  { cas: "7732-18-5", percent: "96.8", lineIds: ["b"] },
];
const hazards = [hazard("h1", "64-17-5", "H314", "1B")];
const materials = [{ code: "M-A", displayName: "Acid 90", inciName: "Test Acid", casNumbers: ["64-17-5"] }] as unknown as RawMaterial[];

const draft = (ghsReviewId?: string) =>
  buildSdsDraft({
    formulationId: "f1", versionId: "v3", productName: "Toilet Cleaner", ingredients, materials, hazards,
    ghs: classifyGhsMixture(ingredients, hazards), ghsReviewId, versionContentDigest: "a".repeat(64), now: "2026-11-30T00:00:00Z",
  });

describe("SDS draft", () => {
  it("has the 16 sections in order", () => {
    expect(draft().sections.map((s) => s.title)).toEqual([...SDS_SECTION_TITLES]);
    expect(draft().sections.map((s) => s.number)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
  });

  it("states the classification, marks it draft without an approved review, and bands ingredients", () => {
    const d = draft();
    expect(d.sections[1].text).toMatch(/^Classification is a DRAFT/);
    expect(d.sections[1].text).toMatch(/Skin irritation, category 2 \(H315\)/);
    expect(d.sections[1].text).toMatch(/Signal word: Danger/);
    expect(d.sections[2].text).toBe("Mixture. Hazardous ingredients:\nTest Acid — CAS 64-17-5 — ≥ 1 – < 5 % — H314");
    expect(d.sections[2].text).not.toMatch(/3\.2/);
    expect(draft("rev-9").sections[1].text).toMatch(/approved in review rev-9/);
  });

  it("leaves the sections it cannot state empty, with guidance, so it cannot be approved as generated", () => {
    const d = draft();
    expect(incompleteSdsSections(d)).toEqual([1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(d.sections[3].guidance).toMatch(/H315, H318/);
    expect(d.sections[13].guidance).toMatch(/does not determine transport classification/);
    const filled = { sections: d.sections.map((s) => ({ ...s, text: s.text || "Written by the qualified person." })) };
    expect(incompleteSdsSections(filled)).toEqual([]);
  });

  it("bands concentrations with the lower bound inclusive", () => {
    expect(["0.05", "0.1", "0.99", "1", "4.99", "5", "10", "25", "50", "100"].map(concentrationBand)).toEqual([
      "< 0.1 %", "≥ 0.1 – < 1 %", "≥ 0.1 – < 1 %", "≥ 1 – < 5 %", "≥ 1 – < 5 %", "≥ 5 – < 10 %", "≥ 10 – < 25 %", "≥ 25 – < 50 %", "≥ 50 – < 100 %", "≥ 50 – < 100 %",
    ]);
  });
});

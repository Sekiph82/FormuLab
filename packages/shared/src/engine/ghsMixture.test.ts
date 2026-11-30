import { describe, expect, it } from "vitest";
import { classifyFormulationGhs, classifyGhsMixture, type GhsIngredient } from "./ghsMixture";
import type { MaterialHazardRecord } from "../schemas/safety";
import type { FormulationLine } from "../schemas/formulation";
import type { RawMaterial } from "../schemas/materials";

// ECO-01.011: worked CLP calculation-method cases.
const rec = (id: string, casNumber: string, statementCode: string, over: Partial<MaterialHazardRecord> = {}): MaterialHazardRecord => ({
  schemaVersion: "1.0", id, casNumber, statementCode, hazardClass: "other", pictograms: [],
  verificationStatus: "verified", effectiveFrom: "2026-01-01", ...over,
});
const ing = (cas: string, percent: string): GhsIngredient => ({ cas, percent, lineIds: [cas] });
const codes = (r: ReturnType<typeof classifyGhsMixture>) => r.classifications.map((c) => `${c.hCode}:${c.category}`);

const A = "64-17-5";
const B = "7732-18-5";

describe("GHS mixture classification — skin and eye", () => {
  it("3% of a Skin Corr 1B ingredient: Skin Irrit 2 and Eye Dam 1", () => {
    const r = classifyGhsMixture([ing(A, "3")], [rec("h1", A, "H314", { category: "1B" })]);
    expect(codes(r)).toEqual(["H315:2", "H318:1"]);
    expect(r.pictograms).toEqual(["GHS05"]);
    expect(r.signalWord).toBe("Danger");
  });

  it("6% of a Skin Corr 1B ingredient is corrosive; 2% only irritates skin and eyes", () => {
    expect(codes(classifyGhsMixture([ing(A, "6")], [rec("h1", A, "H314", { category: "1B" })]))).toEqual(["H314:1B", "H318:1"]);
    expect(codes(classifyGhsMixture([ing(A, "2")], [rec("h1", A, "H314")]))).toEqual(["H315:2", "H319:2"]);
  });

  it("a specific concentration limit replaces the generic one", () => {
    // Eye Dam 1 with SCL 10%: 5% stays below it, so the mixture is Eye Irrit 2.
    expect(codes(classifyGhsMixture([ing(A, "5")], [rec("h1", A, "H318", { thresholdPercent: "10" })]))).toEqual(["H319:2"]);
  });

  it("irritants add up across ingredients", () => {
    const r = classifyGhsMixture([ing(A, "6"), ing(B, "5")], [rec("h1", A, "H315"), rec("h2", B, "H315")]);
    expect(codes(r)).toEqual(["H315:2"]);
    expect(r.pictograms).toEqual(["GHS07"]);
    expect(r.signalWord).toBe("Warning");
  });
});

describe("GHS mixture classification — other classes", () => {
  it("aquatic: M-factor 10 makes 3% of an Acute 1 / Chronic 1 ingredient H400 and H410", () => {
    const r = classifyGhsMixture([ing(A, "3")], [rec("a1", A, "H400", { mFactor: "10" }), rec("a2", A, "H410", { mFactor: "10" })]);
    expect(codes(r)).toEqual(["H400:1", "H410:1"]);
    expect(r.pictograms).toEqual(["GHS09"]);
    expect(codes(classifyGhsMixture([ing(A, "30")], [rec("a3", A, "H412")]))).toEqual(["H412:3"]);
    // 10 × 3% Chronic 2 = 30% ≥ 25%: Chronic 3. At 2% (20%) the mixture is not classified.
    expect(codes(classifyGhsMixture([ing(A, "3")], [rec("a4", A, "H411")]))).toEqual(["H412:3"]);
    expect(codes(classifyGhsMixture([ing(A, "2")], [rec("a4", A, "H411")]))).toEqual([]);
  });

  it("acute oral: ATEmix from point estimates", () => {
    expect(codes(classifyGhsMixture([ing(A, "30")], [rec("t1", A, "H302", { category: "4", acuteToxicityEstimate: "1000" })]))).toEqual([]);
    const r = classifyGhsMixture([ing(A, "60")], [rec("t1", A, "H302", { category: "4", acuteToxicityEstimate: "500" })]);
    expect(codes(r)).toEqual(["H302:4"]);
    expect(r.classifications[0].basis).toMatch(/ATEmix = .*833\.3333 mg\/kg/);
  });

  it("sensitisers: classified at the limit, EUH208 at one tenth", () => {
    expect(codes(classifyGhsMixture([ing(A, "0.2")], [rec("s1", A, "H317", { category: "1A" })]))).toEqual(["H317:1A"]);
    const low = classifyGhsMixture([ing(A, "0.05")], [rec("s1", A, "H317", { category: "1A" })]);
    expect(codes(low)).toEqual([]);
    expect(low.supplemental.join(" ")).toMatch(/^EUH208/);
  });

  it("CMR and STOT single-ingredient limits", () => {
    expect(codes(classifyGhsMixture([ing(A, "0.3")], [rec("c1", A, "H360", { category: "1B" })]))).toEqual(["H360:1B"]);
    expect(codes(classifyGhsMixture([ing(A, "0.2")], [rec("c1", A, "H360", { category: "1B" })]))).toEqual([]);
    expect(codes(classifyGhsMixture([ing(A, "5")], [rec("o1", A, "H372")]))).toEqual(["H373:2"]);
  });

  it("states what it cannot assess and lists unverified or unusable inputs", () => {
    const r = classifyGhsMixture([ing(A, "50")], [rec("x1", A, "H315", { verificationStatus: "not_verified" }), rec("x2", A, "", {}), rec("x3", A, "H304")]);
    expect(r.unverifiedInputs).toEqual(["x1 (CAS 64-17-5, H315, not_verified)"]);
    expect(r.gaps.join(" ")).toMatch(/x2 .*no H-statement code/);
    expect(r.gaps.join(" ")).toMatch(/kinematic viscosity/);
    expect(r.complete).toBe(false);
    expect(r.notAssessed.length).toBeGreaterThan(0);
  });
});

describe("GHS classification of a formulation", () => {
  const NOW = "2026-11-30T00:00:00Z";
  const material = (code: string, casNumbers: string[]) => ({ code, casNumbers, ecNumbers: [] }) as unknown as RawMaterial;
  const line = (id: string, materialCode: string | undefined, percent: string, qs = false): FormulationLine => ({
    id, lineNumber: 1, phase: "A", displayName: id, percent, isQsToHundred: qs, functions: [], materialCode,
    provenance: { origin: "chemist_override", evidenceClaimIds: [] },
  });

  it("maps lines to CAS, merges repeats, and reports materials it cannot place", () => {
    const r = classifyFormulationGhs(
      [line("acid", "M-A", "2"), line("acid2", "M-A", "1"), line("blend", "M-BLEND", "5"), line("mystery", undefined, "1"), line("water", "M-W", "0", true)],
      [material("M-A", [A]), material("M-BLEND", [A, B]), material("M-W", [B])],
      [rec("h1", A, "H314")],
    );
    expect(codes(r)).toEqual(["H315:2", "H318:1"]);
    expect(r.classifications[0].contributors).toEqual(["CAS 64-17-5 3% H314"]);
    expect(r.gaps).toHaveLength(2);
    expect(r.assumptions.join(" ")).toMatch(/counted as 100% CAS 64-17-5/);
    expect(r.complete).toBe(false);
    void NOW;
  });
});

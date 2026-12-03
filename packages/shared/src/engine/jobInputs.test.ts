import { describe, expect, it } from "vitest";
import { validateJobInput } from "./jobInputs";

const problem = {
  schemaVersion: "1.0",
  id: "p1",
  projectId: "f1",
  productFamilyId: "liquid_detergent",
  batch: { sizeKg: "100" },
  materials: [{ id: "a", materialCode: "A", name: "A", price: { value: "1", state: "known" }, activeMatterPercent: { value: "50", state: "known" }, stock: { value: "10", state: "known" }, minUsePercent: "0", maxUsePercent: "100" }],
  objectiveConfig: { type: "weighted", objectives: [{ metric: "raw_material_cost", direction: "minimize", weight: "1" }] },
  createdAt: "2026-12-03T00:00:00Z",
};

describe("validateJobInput (ECO-02.005)", () => {
  it("accepts a valid optimization problem without changing it", () => {
    const input = structuredClone(problem);
    expect(validateJobInput("optimize.advanced", input)).toEqual({ ok: true });
    expect(input).toEqual(problem); // validation only: no defaults injected
  });

  it("names the failing fields", () => {
    const r = validateJobInput("optimize.advanced", { ...problem, materials: [] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.issues[0]).toMatch(/^materials:/);
    expect(validateJobInput("optimize.advanced", null).ok).toBe(false);
  });

  it("checks scale-up and GHS inputs, and leaves kinds without a contract to their engine", () => {
    const line = { code: "L", name: "Line", source: "fixture", equipment: [{ code: "V", name: "Vessel", equipmentType: "mixing_vessel", workingVolumeMaxL: "450" }] };
    expect(validateJobInput("check.scale_up", { batchKg: "300", steps: [], line })).toEqual({ ok: true });
    expect(validateJobInput("check.scale_up", { batchKg: "lots", steps: [], line }).ok).toBe(false);
    expect(validateJobInput("check.scale_up", { batchKg: "300", steps: [], line: { ...line, source: "guess" } }).ok).toBe(false);
    expect(validateJobInput("check.ghs", { lines: [], materials: [], hazards: [] })).toEqual({ ok: true });
    expect(validateJobInput("check.ghs", { lines: [] }).ok).toBe(false);
    expect(validateJobInput("discover.formulation", { anything: true })).toEqual({ ok: true });
  });
});

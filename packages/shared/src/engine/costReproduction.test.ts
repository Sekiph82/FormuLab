import { describe, expect, it } from "vitest";
import { buildCostSnapshot, reproduceCostSnapshot, type CostInput } from "./cost";
import { costSnapshotSchema, type ExchangeRate, type FactoryCostProfile, type PackagingBom, type PackagingComponent } from "../schemas/costing";
import type { MaterialPrice, RawMaterial } from "../schemas/materials";

// ECO-01.008: a saved costing stays reproducible after every library input moves on.
const NOW = "2026-03-15T00:00:00Z";

const price = (code: string, materialCode: string, value: string, currency: string, effectiveFrom: string, priceUnit = "kg"): MaterialPrice => ({
  schemaVersion: "1.0", code, materialCode, price: value, currency, priceUnit, effectiveFrom,
  allocationBasis: "per_kg", verification: "quoted", recordedAt: NOW, recordedBy: "test",
});
const rate = (code: string, value: string, effectiveFrom: string): ExchangeRate => ({
  schemaVersion: "1.0", code, baseCurrency: "USD", quoteCurrency: "KES", rate: value, effectiveFrom,
  source: "test sheet", entryMethod: "manual", verification: "verified", recordedAt: NOW,
});
const profile: FactoryCostProfile = {
  schemaVersion: "1.0", code: "fp-1", name: "Line 1", currency: "KES", electricityPerKwh: "25", kwhPerBatch: "40",
  directLabourPerHour: "500", labourHoursPerBatch: "6", qcCostPerBatch: "2000", processLossPercent: "2",
  overheadPercent: "10", effectiveFrom: "2026-01-01", verification: "verified", active: true, updatedAt: NOW,
};
const components: PackagingComponent[] = [
  { schemaVersion: "1.0", code: "PK-BOT", description: "Bottle", componentType: "bottle", unit: "piece", unitPrice: "0.10", currency: "USD", wasteFactorPercent: "0", active: true, updatedAt: NOW },
  { schemaVersion: "1.0", code: "PK-CAP", description: "Cap", componentType: "cap", unit: "piece", unitPrice: "3", currency: "KES", wasteFactorPercent: "2", active: true, updatedAt: NOW },
];
const bom: PackagingBom = {
  schemaVersion: "1.0", code: "BOM-500", skuCode: "SKU-500ML", fillQuantity: "500", fillUnit: "ml", fillLossPercent: "1",
  unitsPerCase: 12, tags: [], updatedAt: NOW,
  lines: [{ componentCode: "PK-BOT", quantityPerUnit: "1" }, { componentCode: "PK-CAP", quantityPerUnit: "1" }],
};
const materials = [
  { code: "M-SLES", density: "1.05" },
  { code: "M-GLY", density: "1.26" },
] as unknown as RawMaterial[];

const input: CostInput = {
  lines: [
    { id: "a", lineNumber: 1, phase: "A", displayName: "SLES", percent: "20", isQsToHundred: false, functions: [], materialCode: "M-SLES", provenance: { origin: "chemist_override", evidenceClaimIds: [] } },
    { id: "b", lineNumber: 2, phase: "A", displayName: "Glycerin", percent: "5", isQsToHundred: false, functions: [], materialCode: "M-GLY", provenance: { origin: "chemist_override", evidenceClaimIds: [] } },
    { id: "c", lineNumber: 3, phase: "A", displayName: "Water", percent: "75", isQsToHundred: true, functions: [], provenance: { origin: "chemist_override", evidenceClaimIds: [] } },
  ],
  batchKg: "1000",
  currency: "KES",
  asOf: NOW,
  materials,
  // Glycerin is priced per litre in USD, so it needs the material density and an exchange rate.
  prices: [price("pr-sles-1", "M-SLES", "180", "KES", "2026-01-01"), price("pr-gly-1", "M-GLY", "1.2", "USD", "2026-01-01", "l")],
  rates: [rate("fx-jan", "130", "2026-01-01")],
  profile,
  packagingComponents: components,
  boms: [bom],
  densityKgPerL: "1.02",
};

describe("cost snapshot reproduction", () => {
  const saved = costSnapshotSchema.parse(JSON.parse(JSON.stringify(buildCostSnapshot("f1", "v1", input, { code: "cs-1", calculatedBy: "u1" }))));

  it("records the price date, the packaging exchange rate and copies of the editable inputs", () => {
    expect(saved.asOf).toBe(NOW);
    expect(saved.exchangeRateCodes).toEqual(["fx-jan"]);
    expect(saved.frozenInputs?.factoryProfile?.code).toBe("fp-1");
    expect(saved.frozenInputs?.materialDensities).toEqual({ "M-SLES": "1.05", "M-GLY": "1.26" });
    expect(saved.skuCosts[0].packedUnitCost).toBeDefined();
  });

  it("reproduces the saved figures after prices, rates, the profile, packaging and densities all change", () => {
    const laterPrices = [
      ...input.prices,
      price("pr-sles-2", "M-SLES", "260", "KES", "2026-06-01"),
      // Backdated: effective before the snapshot's date, entered afterwards.
      price("pr-sles-backdated", "M-SLES", "999", "KES", "2026-02-01"),
    ];
    const laterRates = [...input.rates, rate("fx-backdated", "150", "2026-02-01"), rate("fx-jun", "145", "2026-06-01")];
    // Editable records changed in place in the library; the snapshot must not read them.
    const editedProfile = { ...profile, overheadPercent: "25", qcCostPerBatch: "9000" };
    const editedComponents = components.map((c) => ({ ...c, unitPrice: "50" }));
    const relive = buildCostSnapshot("f1", "v1", { ...input, prices: laterPrices, rates: laterRates, profile: editedProfile, packagingComponents: editedComponents, materials: [] }, { code: "live" });
    expect(relive.totalManufacturingCost).not.toBe(saved.totalManufacturingCost);

    const result = reproduceCostSnapshot(saved, { prices: laterPrices, rates: laterRates });
    expect(result.reasons).toEqual([]);
    expect(result.status).toBe("reproduced");
    expect(result.recomputed?.totalManufacturingCost).toBe(saved.totalManufacturingCost);
    expect(result.recomputed?.skuCosts[0].packedUnitCost).toBe(saved.skuCosts[0].packedUnitCost);
  });

  it("says a snapshot cannot be reproduced when a referenced price record is gone, never guessing", () => {
    const result = reproduceCostSnapshot(saved, { prices: input.prices.slice(1), rates: input.rates });
    expect(result.status).toBe("not_reproducible");
    expect(result.reasons).toEqual(["Price record pr-sles-1 is missing."]);
  });

  it("reports a snapshot saved before inputs were frozen as not reproducible", () => {
    const { frozenInputs: _f, asOf: _a, ...legacy } = saved;
    expect(reproduceCostSnapshot(costSnapshotSchema.parse(legacy), input).status).toBe("not_reproducible");
  });

  it("flags a tampered saved figure as differing", () => {
    const result = reproduceCostSnapshot({ ...saved, totalManufacturingCost: "1.00" }, input);
    expect(result.status).toBe("differs");
    expect(result.reasons[0]).toMatch(/^totalManufacturingCost: saved 1.00/);
  });
});

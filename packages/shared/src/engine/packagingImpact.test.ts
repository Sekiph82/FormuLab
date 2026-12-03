import { describe, expect, it } from "vitest";
import { changedFields, packagingImpact } from "./packagingImpact";

// ECO-03.008 — synthetic POVU data.
const study = (id: string, comps: string[], status = "completed", sku = "SKU-500") => ({ id, code: id.toUpperCase(), status, packagingSkuCode: sku, packagingSnapshot: { lines: comps.map((componentCode) => ({ componentCode })) } });
const claim = (id: string, category: string, status = "supported", sku = "SKU-500") => ({ id, claimCode: id.toUpperCase(), claimCategory: category, status, packagingSkuCode: sku, formulaVersionId: "v1" });

describe("packaging impact", () => {
  it("flags stability evidence from the changed pack and pack-dependent claims", () => {
    const flags = packagingImpact({
      packagingSkuCode: "SKU-500",
      currentComponents: ["BOTTLE-HDPE-500", "CAP-28"],
      changes: [{ componentCode: "BOTTLE-HDPE-500", changedFields: [{ field: "description", before: "HDPE", after: "PCR-HDPE 30%" }] }],
      studies: [study("st-1", ["BOTTLE-HDPE-500", "CAP-28"]), study("st-2", ["BOTTLE-PET-500", "CAP-28"], "cancelled"), study("st-3", ["X"], "completed", "SKU-1L")],
      claims: [claim("c-eco", "eco"), claim("c-perf", "performance"), claim("c-old", "eco", "withdrawn"), claim("c-other", "eco", "supported", "SKU-1L")],
    });
    expect(flags.map((f) => [f.kind, f.severity, f.subjectId])).toEqual([
      ["stability_evidence_in_changed_pack", "high", "st-1"],
      ["no_stability_in_current_pack", "review", undefined],
      ["claim_recheck", "high", "c-eco"],
      ["claim_recheck", "review", "c-perf"],
    ]);
  });

  it("raises nothing without a change, and counts a study in the current pack as covering it", () => {
    expect(packagingImpact({ packagingSkuCode: "SKU-500", currentComponents: ["A"], changes: [], studies: [], claims: [claim("c", "eco")] })).toEqual([]);
    const flags = packagingImpact({ packagingSkuCode: "SKU-500", currentComponents: ["CAP-28", "BOTTLE-NEW"], changes: [{ componentCode: "BOTTLE-OLD", changedFields: [] }], studies: [study("st-new", ["BOTTLE-NEW", "CAP-28"], "active")], claims: [] });
    expect(flags).toEqual([]);
  });

  it("lists changed fields of two record versions", () => {
    expect(changedFields({ code: "PK-1", weight_kg: "0.031" }, { code: "PK-1", weight_kg: "0.028", is_active: true })).toEqual([
      { field: "is_active", before: undefined, after: true },
      { field: "weight_kg", before: "0.031", after: "0.028" },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { ERP_OWNED_COMMERCIAL_COLLECTIONS, isErpOwnedCommercialCollection } from "./commercialOwnership";
import { MASTERDATA_COLLECTIONS } from "./masterdataPolicyAreas";
import { resolveCrosswalk, upsertCrosswalk } from "./crosswalk";
import { classifyReimport, fingerprintCanonicalCandidate } from "./dataExchangeIncremental";

const NOW = "2026-11-30T00:00:00Z";
const ERP = { sourceSystemId: "fmcg-erp", sourceEntity: "suppliers", canonicalEntity: "suppliers" };

describe("ECO-01.009 commercial collections pending ERP ownership", () => {
  it("names only real allow-listed collections, and never FormuLab's own chemistry", () => {
    for (const c of ERP_OWNED_COMMERCIAL_COLLECTIONS) expect(MASTERDATA_COLLECTIONS).toContain(c);
    expect(isErpOwnedCommercialCollection("material_prices")).toBe(true);
    expect(isErpOwnedCommercialCollection("materials")).toBe(false);
    expect(isErpOwnedCommercialCollection("cost_snapshots")).toBe(false);
  });

  it("an ERP supplier re-import resolves to the same local record, and a remap is a conflict, not an overwrite", () => {
    const first = upsertCrosswalk([], { ...ERP, sourceRecordId: "SUP-0042", canonicalRecordId: "sup-local-7", now: NOW });
    expect(resolveCrosswalk(first.crosswalks, ERP.sourceSystemId, ERP.sourceEntity, "SUP-0042", ERP.canonicalEntity)).toBe("sup-local-7");

    const again = upsertCrosswalk(first.crosswalks, { ...ERP, sourceRecordId: "SUP-0042", canonicalRecordId: "sup-local-7", now: "2026-12-01T00:00:00Z" });
    expect(again.conflict).toBeUndefined();
    expect(again.crosswalks).toHaveLength(1);

    const remap = upsertCrosswalk(again.crosswalks, { ...ERP, sourceRecordId: "SUP-0042", canonicalRecordId: "sup-other", now: NOW });
    expect(remap.conflict?.existingCanonicalRecordId).toBe("sup-local-7");
    expect(remap.crosswalks).toBe(again.crosswalks);
    // An unknown ERP id stays unresolved; nothing is matched by name.
    expect(resolveCrosswalk(first.crosswalks, ERP.sourceSystemId, ERP.sourceEntity, "SUP-9999", ERP.canonicalEntity)).toBeUndefined();
  });

  it("an ERP change to a supplier that was edited locally is a conflict for a person; unchanged rows stay unchanged", () => {
    const committed = { code: "SUP-0042", name: "Acme Chemicals", currency: "KES" };
    const prior = {
      naturalKey: "SUP-0042", jobId: "job-1", targetCollection: "suppliers", targetRecordId: "sup-local-7",
      sourceRecordId: "SUP-0042", rawRecordFingerprint: "raw-v1", mappingProfileCode: "erp-suppliers::v1",
      canonicalCandidateFingerprint: fingerprintCanonicalCandidate(committed),
    };
    const base = { mappingProfileCode: "erp-suppliers::v1", prior, canonicalStillExists: true };

    expect(classifyReimport({ ...base, rawRecordFingerprint: "raw-v1", canonicalCurrentFingerprint: prior.canonicalCandidateFingerprint })).toBe("UNCHANGED");
    expect(classifyReimport({ ...base, rawRecordFingerprint: "raw-v2", canonicalCurrentFingerprint: prior.canonicalCandidateFingerprint })).toBe("CHANGED");
    const locallyEdited = fingerprintCanonicalCandidate({ ...committed, currency: "USD" });
    expect(classifyReimport({ ...base, rawRecordFingerprint: "raw-v2", canonicalCurrentFingerprint: locallyEdited })).toBe("CANONICAL_LOCAL_CONFLICT");
    expect(classifyReimport({ ...base, rawRecordFingerprint: "raw-v2", canonicalStillExists: false })).toBe("CANONICAL_MISSING");
  });
});

import { describe, expect, it } from "vitest";
import { hazardSummary, selectReleasableSds, type GhsReviewRecord, type SdsReviewRecord } from "./releaseChemicalData";

// ECO-03.005 — synthetic POVU data only.
const ghs: GhsReviewRecord = {
  id: "ghs-1", formulationId: "F-1", versionId: "v3", decision: "approved", reviewerName: "Reg Reviewer", reviewerRole: "regulatory", reviewedAt: "2026-12-01T10:00:00Z",
  classificationDigest: "a".repeat(64),
  classification: { pictograms: ["GHS07_exclamation", "GHS05_corrosion"], signalWord: "Danger", classifications: [{ hCode: "H318" }, { hCode: "H315" }], supplemental: ["EUH208 Contains limonene. May produce an allergic reaction."] },
};
const section = (number: number, text: string) => ({ number, title: `S${number}`, generated: "", guidance: "", text });
const sds = (over: Partial<SdsReviewRecord> = {}): SdsReviewRecord => ({
  id: "sds-1", formulationId: "F-1", versionId: "v3", ghsReviewId: "ghs-1", decision: "approved", reviewerName: "Reg Reviewer", reviewerRole: "regulatory", reviewedAt: "2026-12-02T09:00:00Z",
  documentDigest: "b".repeat(64),
  document: { sections: [section(2, "Danger. H318, H315. P280 + P305+P351+P338, P310."), section(9, "Liquid. pH 8. Flash point: > 93 °C."), section(14, "UN 1760, Corrosive liquid, n.o.s. Transport hazard class: 8. Packing group: III.")] },
  ...over,
});

describe("chemical data with a formula release", () => {
  it("releases only the latest approved SDS of the version with its approved GHS review", () => {
    expect(selectReleasableSds("v3", [sds()], [ghs])).toMatchObject({ ok: true });
    expect(selectReleasableSds("v4", [sds()], [ghs])).toEqual({ ok: false, reason: "This version has no reviewed SDS." });
    expect(selectReleasableSds("v3", [sds(), sds({ id: "sds-2", decision: "rejected", reviewedAt: "2026-12-03T00:00:00Z" })], [ghs]).ok).toBe(false);
    expect(selectReleasableSds("v3", [sds({ ghsReviewId: "nope" })], [ghs]).ok).toBe(false);
    expect(selectReleasableSds("v3", [sds()], [{ ...ghs, decision: "rejected" }]).ok).toBe(false);
    expect(selectReleasableSds("v3", [sds({ documentDigest: undefined })], [ghs]).ok).toBe(false);
    // ECO-03.011: a digest that is not a SHA-256 (for example an unresolved promise stored as {}) is no digest.
    expect(selectReleasableSds("v3", [sds({ documentDigest: {} as never })], [ghs]).ok).toBe(false);
    expect(selectReleasableSds("v3", [sds()], [{ ...ghs, classificationDigest: {} as never }]).ok).toBe(false);
  });

  it("summarizes hazards from the approved texts only", () => {
    expect(hazardSummary(ghs, sds())).toEqual({
      pictograms: ["GHS07", "GHS05"], h_statements: ["H318", "H315", "EUH208"], p_statements: ["P280+P305+P351+P338", "P310"], signal_word: "Danger",
      un_number: "UN1760", transport_hazard_class: "8", packing_group: "III", flash_point: "> 93 °C", sds_revision_date: "2026-12-02",
      decided_by: { display_name: "Reg Reviewer", role: "regulatory" },
      evidence: [{ kind: "ghs_classification_review", id: "ghs-1", digest: "a".repeat(64) }, { kind: "sds_review", id: "sds-1", digest: "b".repeat(64) }],
    });
  });

  it("leaves out what the texts do not state; a product with no hazards is signal word none", () => {
    const plain = hazardSummary({ ...ghs, classification: { pictograms: [], classifications: [] } }, sds({ document: { sections: [section(14, "Not regulated for transport.")] } }));
    expect(plain).not.toHaveProperty("un_number");
    expect(plain).not.toHaveProperty("packing_group");
    expect(plain).not.toHaveProperty("flash_point");
    expect(plain).not.toHaveProperty("sds_language");
    expect(plain.signal_word).toBe("none");
  });
});

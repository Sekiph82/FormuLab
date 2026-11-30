import { describe, expect, it } from "vitest";
import { computeVersionContentHash, verifyVersionContentHash } from "./versionContentHash";
import { formulationVersionSchema, type FormulationVersion } from "../schemas/formulation";

const base = (over: Partial<FormulationVersion> = {}): FormulationVersion =>
  formulationVersionSchema.parse({
    schemaVersion: "1.0", id: "v1", formulationId: "f1", versionNumber: 1, createdAt: "2026-11-30T00:00:00Z",
    lines: [
      { id: "l1", lineNumber: 1, phase: "A", displayName: "Water", percent: "70", isQsToHundred: true, functions: [], provenance: { origin: "chemist_override", evidenceClaimIds: [] } },
      { id: "l2", lineNumber: 2, phase: "A", displayName: "SLES 70%", percent: "30", isQsToHundred: false, functions: [], provenance: { origin: "chemist_override", evidenceClaimIds: [] } },
    ],
    ...over,
  });

describe("formulation version content hash (ECO-01.005)", () => {
  it("is stable, and an approval-only version of the same content has the same digest", async () => {
    const draft = base();
    const approved = base({ id: "v2", versionNumber: 2, status: "production_approved", approvalRecordIds: ["ap-1"] });
    const a = await computeVersionContentHash(draft);
    expect(a.digest).toMatch(/^[a-f0-9]{64}$/);
    expect((await computeVersionContentHash(approved)).digest).toBe(a.digest);
  });

  it("changes when a percentage, material or basis changes", async () => {
    const a = (await computeVersionContentHash(base())).digest;
    const changedPercent = base();
    changedPercent.lines[1] = { ...changedPercent.lines[1]!, percent: "29.5" };
    expect((await computeVersionContentHash(changedPercent)).digest).not.toBe(a);
    expect((await computeVersionContentHash(base({ basisBatchKg: "1000" }))).digest).not.toBe(a);
  });

  it("detects a stored version whose content no longer matches its digest", async () => {
    const v = base();
    v.contentHash = await computeVersionContentHash(v);
    expect(await verifyVersionContentHash(v)).toBe("valid");
    v.lines[0] = { ...v.lines[0]!, percent: "71" };
    expect(await verifyVersionContentHash(v)).toBe("mismatch");
    expect(await verifyVersionContentHash(base())).toBe("absent");
  });
});

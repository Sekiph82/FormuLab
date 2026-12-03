import { describe, expect, it } from "vitest";
import { buildFormulaRelease, contractDecimal, releaseIdFor, type FormulaReleaseInput } from "./formulaRelease";
import { computeVersionContentHash } from "./versionContentHash";
import { canonicalizeForFingerprint, sha256Hex } from "./datasetManifestBuilder";

// ECO-03.007 — synthetic POVU data only.
const ERP_CO = "0b5c2f4e-7a1d-4e6b-9c3a-2f8e1d4c6a01";
const ref = (n: number, code: string) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, code });
const line = (n: number, code: string, percent: string, qs = false) => ({ id: `l${n}`, lineNumber: n, phase: "A", materialCode: code, displayName: code, percent, isQsToHundred: qs, functions: [], provenance: {} });

async function input(over: Partial<FormulaReleaseInput> = {}, lines = [line(1, "MAT-SLES", "12.50"), line(2, "MAT-NACL", "1.0"), line(3, "MAT-WATER", "86.5", true)]): Promise<FormulaReleaseInput> {
  const version = { id: "ver-7", formulationId: "form-1", versionNumber: 7, basisBatchKg: "1000.00", lines } as never as FormulaReleaseInput["version"];
  (version as { contentHash?: unknown }).contentHash = await computeVersionContentHash(version);
  const approval = {
    id: "appr-9", formulationId: "form-1", versionId: "ver-7", status: "production_approved", decision: "approved", approvedBy: "usr_1", approvedAt: "2026-12-02T10:15:30.123Z",
    justification: "Pilot and stability passed (synthetic).", versionContentHash: (version as { contentHash: unknown }).contentHash,
  } as never as FormulaReleaseInput["approval"];
  return {
    companyId: ERP_CO, product: ref(1, "SKU-POVU-DISH-500"), formulation: { id: "form-1", code: "FL-DISH-01" }, version, approval,
    approver: { user_id: "6f1c2d3e-4b5a-4c6d-8e7f-0123456789ab", display_name: "Prod Approver", role: "quality_manager" },
    materialRefs: { "MAT-SLES": ref(2, "RM-SLES-70"), "MAT-NACL": ref(3, "RM-NACL"), "MAT-WATER": ref(4, "RM-WATER") },
    releasedAt: "2026-12-03T08:00:00Z", ...over,
  };
}

describe("formula release package", () => {
  it("builds a contract release whose digest covers exactly {product, source, basis, lines}", async () => {
    const r = await buildFormulaRelease(await input());
    if (!r.ok) throw new Error(r.issues.join("; "));
    const rel = r.release as Record<string, any>;
    expect(rel.lines).toEqual([
      { material: ref(2, "RM-SLES-70"), source_material_id: "MAT-SLES", percent: "12.5", phase: "A", sequence: 1 },
      { material: ref(3, "RM-NACL"), source_material_id: "MAT-NACL", percent: "1", phase: "A", sequence: 2 },
      { material: ref(4, "RM-WATER"), source_material_id: "MAT-WATER", percent: "86.5", phase: "A", sequence: 3 },
    ]);
    expect(rel.basis).toEqual({ value: "1000", unit: "kg" });
    expect(rel.source).toMatchObject({ system: "formulab", formula_code: "FL-DISH-01", version_id: "ver-7", version_number: 7, version_content_sha256: r.versionDigest });
    const expected = await sha256Hex(canonicalizeForFingerprint({ product: rel.product, source: rel.source, basis: rel.basis, lines: rel.lines }));
    expect(rel.content_sha256).toBe(expected);
    expect(rel.approval).toMatchObject({ decision: "approved", content_sha256: expected, decided_at: "2026-12-02T10:15:30Z", source_approval_id: "appr-9" });
    expect(rel.release_id).toBe(await releaseIdFor(ERP_CO, "ver-7"));
    expect(rel.release_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    // Same version → same release (the ERP imports idempotently by release_id).
    const again = await buildFormulaRelease(await input());
    expect(again.ok && again.release).toEqual(rel);
  });

  it("refuses what the ERP must not receive", async () => {
    const issues = async (over: Partial<FormulaReleaseInput>, lines?: Parameters<typeof input>[1]) => {
      const r = await buildFormulaRelease(await input(over, lines));
      return r.ok ? [] : r.issues;
    };
    expect(await issues({ materialRefs: { "MAT-SLES": ref(2, "RM-SLES-70"), "MAT-NACL": ref(3, "RM-NACL") } })).toContain("Line 3 (MAT-WATER) has no active ERP crosswalk; materials are never matched by name.");
    expect((await issues({}, [line(1, "MAT-SLES", "12.5"), line(2, "MAT-NACL", "1"), line(3, "MAT-WATER", "86", true)])).join()).toMatch(/total 99.5, not 100/);
    expect(await issues({ approver: { user_id: "usr_local", display_name: "X" } })).toContain("The approver has no company identity (IdP subject); link their account first.");
    const base = await input();
    expect(await issues({ approval: { ...base.approval, status: "pilot_approved" } as never })).toContain("Only a version approved for production can be released.");
    expect(await issues({ approval: { ...base.approval, versionContentHash: { ...base.approval.versionContentHash!, digest: "0".repeat(64) } } as never })).toContain("The approval is not bound to this version's content digest.");
    const tampered = await input();
    (tampered.version.lines[0] as { percent: string }).percent = "13.5";
    (tampered.version.lines[2] as { percent: string }).percent = "85.5";
    expect((await buildFormulaRelease(tampered)).ok).toBe(false);
  });

  it("normalizes decimals to the contract pattern", () => {
    expect([contractDecimal("12.50"), contractDecimal("1e-7"), contractDecimal("100.000"), contractDecimal(0.5)]).toEqual(["12.5", "0.0000001", "100", "0.5"]);
  });
});

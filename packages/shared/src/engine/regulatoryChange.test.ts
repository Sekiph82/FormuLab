import { describe, expect, it } from "vitest";
import { assessRegulatoryChange, regulatoryChangeSchema, type RegulatoryChange, type RegulatoryReverification } from "./regulatoryChange";
import type { ApprovalRecord, FormulationVersion } from "../schemas/formulation";
import type { RawMaterial } from "../schemas/materials";
import type { RegulatoryRule } from "../schemas/regulatory";

const change: RegulatoryChange = regulatoryChangeSchema.parse({
  schemaVersion: "1.0", id: "chg-1", jurisdiction: "KE", title: "Preservative limit lowered", sourceReference: "Gazette notice 123/2026",
  publishedAt: "2026-11-01", affectedRuleIds: ["rule-mit"], affectedCasNumbers: ["2682-20-4", "not-a-cas"],
});
const version = (id: string, materialCode: string): FormulationVersion =>
  ({ id, formulationId: "f1", lines: [{ id: "l", lineNumber: 1, phase: "A", displayName: `line-${materialCode}`, percent: "1", isQsToHundred: false, functions: [], materialCode, provenance: { origin: "chemist_override", evidenceClaimIds: [] } }] }) as unknown as FormulationVersion;
const materials = [{ code: "M-MIT", casNumbers: ["2682-20-4"] }, { code: "M-W", casNumbers: ["7732-18-5"] }] as unknown as RawMaterial[];
const rules = [{ id: "rule-mit", code: "KE-PRES-01" }] as unknown as RegulatoryRule[];
const approval = (versionId: string): ApprovalRecord =>
  ({ versionId, decision: "approved", regulatorySnapshot: { perJurisdiction: [{ ruleVersionSnapshot: [{ ruleId: "rule-mit", ruleCode: "KE-PRES-01", version: 3, verificationStatus: "verified" }] }] } }) as unknown as ApprovalRecord;

describe("ECO-01.019 regulatory change impact", () => {
  it("flags affected rules and versions by rule snapshot and by substance, open until re-verified", () => {
    const ctx = { rules, materials, versions: [version("v1", "M-MIT"), version("v2", "M-W"), version("v3", "M-W")], approvals: [approval("v2")], reverifications: [] as RegulatoryReverification[] };
    const impact = assessRegulatoryChange(change, ctx);
    expect(impact.rules).toEqual([{ ruleId: "rule-mit", code: "KE-PRES-01", reverification: undefined }]);
    expect(impact.versions.map((v) => [v.versionId, v.reasons])).toEqual([
      ["v1", ["Contains CAS 2682-20-4 (line-M-MIT)."]],
      ["v2", ["Approved against rule KE-PRES-01 v3."]],
    ]);
    expect(impact.openCount).toBe(3);

    const rv: RegulatoryReverification = { schemaVersion: "1.0", id: "r1", changeId: "chg-1", subjectType: "formulation_version", subjectId: "v1", outcome: "action_required", notes: "Reformulate.", verifiedAt: "2026-11-05" };
    const other: RegulatoryReverification = { ...rv, id: "r2", changeId: "chg-OTHER", subjectId: "v2" };
    const after = assessRegulatoryChange(change, { ...ctx, reverifications: [rv, other] });
    expect(after.versions.find((v) => v.versionId === "v1")?.reverification?.outcome).toBe("action_required");
    expect(after.versions.find((v) => v.versionId === "v2")?.reverification).toBeUndefined();
    expect(after.openCount).toBe(2);
  });

  it("refuses a change without a source reference", () => {
    expect(regulatoryChangeSchema.safeParse({ ...change, sourceReference: "" }).success).toBe(false);
  });
});

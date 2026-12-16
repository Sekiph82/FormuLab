import { describe, expect, it } from "vitest";
import { buildStabilityErpResult, nextStabilitySend, sameStudyContent, type StabilityErpInput } from "./stabilityErpResult";
import type { StabilityResult, StabilityStudy } from "../schemas/stability";

const RELEASE = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const study = {
  id: "stab-2026-014", status: "completed", sourceType: "saved_version", sourceFormulaVersionId: "ver-1", hasOpenCriticalFailure: false,
  conditionIds: ["c-lt25", "c-acc40"], timePointIds: ["t0", "m3"],
} as unknown as StabilityStudy;
const result = (id: string, over: Partial<StabilityResult>): StabilityResult =>
  ({ id, studyId: study.id, sampleId: "s", conditionId: "c-lt25", timePointId: "t0", testDefinitionId: "ph", resultType: "numeric", replicates: [], passFail: "pass", unit: "pH", reviewedBy: "qa", reviewedAt: "2026-12-15T09:00:00.000Z", ...over }) as StabilityResult;
const base: StabilityErpInput = {
  study,
  conditions: [
    { id: "c-lt25", code: "LT25", label: "Long term 25C/60%RH", temperatureC: "25", humidityPercent: "60", lightCondition: "none", orientation: "upright" },
    { id: "c-acc40", code: "ACC40", label: "Accelerated 40C", temperatureC: "40", lightCondition: "none", orientation: "not_applicable" },
    { id: "c-other", code: "FT", label: "Freeze-thaw", lightCondition: "none", orientation: "not_applicable" },
  ],
  timePoints: [{ id: "t0", code: "T0", daysFromStart: 0 }, { id: "m3", code: "M3", daysFromStart: 90 }],
  results: [
    result("r1", { stats: { count: 3, mean: "6.8" } }),
    result("r2", { timePointId: "m3", replicates: [{ replicateNumber: 1, numericValue: "6.7", isOutlier: false }] as never }),
    result("r3", { conditionId: "c-acc40", testDefinitionId: "appearance", resultType: "text", textValue: "clear", unit: undefined, passFail: "pass" }),
    result("r4", { conditionId: "c-acc40", timePointId: "m3", reviewedBy: undefined, reviewedAt: undefined }),
    result("r5", { timePointId: "m3", stats: { count: 3, mean: "6.9" }, reviewedAt: "2026-12-16T08:00:00.000Z" }),
    result("r6", { timePointId: "m3", stats: { count: 3, mean: "7.0" }, revisesResultId: "r5", reviewedAt: "2026-12-16T10:00:00.000Z" }),
  ],
  failures: [],
  releaseId: RELEASE,
  reviewer: { user_id: "b8d0a2f1-9e44-4a58-8a3c-2d1f7e6b5c40", display_name: "POVU Stability Reviewer", role: "quality_manager" },
  conclusion: "Stable for 24 months at 25C.",
  shelfLifeDays: 730,
  shelfLifeJustification: "No trend over 3 months; accelerated study supports 24 months.",
};

describe("buildStabilityErpResult (ECO-03.017)", () => {
  it("sends only reviewed, current results of a released version's finished study", () => {
    const r = buildStabilityErpResult(base);
    if (!r.ok) throw new Error(r.issues.join("; "));
    expect(r).toMatchObject({ sentResults: 4, leftOut: 1 });
    const p = r.command.payload as Record<string, any>;
    expect(r.command.type).toBe("formula_release.stability_result");
    expect(p).toMatchObject({ release_id: RELEASE, study_id: "stab-2026-014", status: "completed", has_open_critical_failure: false, reviewed_at: "2026-12-16T10:00:00Z", shelf_life_days: 730 });
    expect(p.conditions.map((c: { code: string }) => c.code)).toEqual(["LT25", "ACC40"]);
    expect(p.conditions[1]).not.toHaveProperty("humidity_percent");
    expect(p.results).toEqual([
      { condition_code: "LT25", time_point_code: "T0", test_code: "ph", value: "6.8", unit: "pH", pass_fail: "pass" },
      { condition_code: "LT25", time_point_code: "M3", test_code: "ph", value: "6.7", unit: "pH", pass_fail: "pass" },
      { condition_code: "ACC40", time_point_code: "T0", test_code: "appearance", value: "clear", pass_fail: "pass" },
      { condition_code: "LT25", time_point_code: "M3", test_code: "ph", value: "7.0", unit: "pH", pass_fail: "pass" },
    ]);
  });

  it("refuses a draft study, an unreleased version, an unfinished study and nothing reviewed", () => {
    expect(buildStabilityErpResult({ ...base, study: { ...study, sourceType: "working_draft", sourceFormulaVersionId: undefined } }).ok).toBe(false);
    expect(buildStabilityErpResult({ ...base, releaseId: undefined })).toMatchObject({ ok: false, issues: [expect.stringContaining("not been released")] });
    expect(buildStabilityErpResult({ ...base, study: { ...study, status: "active" } }).ok).toBe(false);
    expect(buildStabilityErpResult({ ...base, results: [base.results[3]!] })).toMatchObject({ ok: false, leftOut: 1 });
    expect(buildStabilityErpResult({ ...base, shelfLifeDays: 0 }).ok).toBe(false);
  });

  it("reports failure types and never rewrites a code the contract cannot carry", () => {
    const failed = buildStabilityErpResult({ ...base, study: { ...study, status: "failed", hasOpenCriticalFailure: true }, failures: [{ studyId: study.id, type: "phase_separation" }, { studyId: "other", type: "leakage" }] as never });
    expect(failed.ok && (failed.command.payload as { failure_types: string[] }).failure_types).toEqual(["phase_separation"]);
    const bad = buildStabilityErpResult({ ...base, conditions: [{ ...base.conditions[0]!, code: "25 °C / 60 %" }, base.conditions[1]!] });
    expect(bad).toMatchObject({ ok: false, issues: [expect.stringContaining("25 °C / 60 %")] });
  });
});

describe("corrections after the ERP recorded a study (contract 1.8.0)", () => {
  const sent = (studyId: string, state: string, createdAt: string, supersedes?: string) => ({ state, createdAt, payload: { study_id: studyId, ...(supersedes ? { supersedes_study_id: supersedes } : {}) } });

  it("plans the first send, waits while one is on its way, retries a refusal under the same ids, and supersedes the newest recorded one", () => {
    expect(nextStabilitySend("stab-1", [sent("other", "applied", "1")])).toEqual({ kind: "first", send: { studyId: "stab-1" } });
    expect(nextStabilitySend("stab-1", [sent("stab-1", "queued", "1")]).kind).toBe("in_flight");
    expect(nextStabilitySend("stab-1", [sent("stab-1", "rejected", "1")])).toMatchObject({ kind: "retry", send: { studyId: "stab-1" } });
    expect(nextStabilitySend("stab-1", [sent("stab-1", "applied", "1")])).toMatchObject({ kind: "recorded", send: { studyId: "stab-1.r2", supersedesStudyId: "stab-1" } });
    const history = [sent("stab-1", "applied", "1"), sent("stab-1.r2", "applied", "2", "stab-1"), sent("stab-1.r3", "rejected", "3", "stab-1.r2")];
    expect(nextStabilitySend("stab-1", history)).toMatchObject({ kind: "retry", send: { studyId: "stab-1.r3", supersedesStudyId: "stab-1.r2" } });
    expect(nextStabilitySend("stab-1", history.slice(0, 2))).toMatchObject({ kind: "recorded", send: { studyId: "stab-1.r3", supersedesStudyId: "stab-1.r2" } });
    // Another study whose id starts the same is not this study's send.
    expect(nextStabilitySend("stab-1", [sent("stab-10", "applied", "1"), sent("stab-1x.r2", "applied", "2")]).kind).toBe("first");
  });

  it("sends a correction under the planned ids and tells whether anything changed", () => {
    const first = buildStabilityErpResult(base);
    const plan = nextStabilitySend(study.id, [{ state: "applied", createdAt: "1", payload: first.ok ? (first.command.payload as Record<string, unknown>) : null }]);
    if (plan.kind !== "recorded") throw new Error(plan.kind);
    const same = buildStabilityErpResult({ ...base, send: plan.send });
    if (!first.ok || !same.ok) throw new Error("not built");
    expect(same.command.payload).toMatchObject({ study_id: "stab-2026-014.r2", supersedes_study_id: "stab-2026-014" });
    // Key order from the server (jsonb) does not matter; a changed value does.
    const reordered = Object.fromEntries(Object.entries(first.command.payload as Record<string, unknown>).reverse());
    expect(sameStudyContent(reordered, same.command.payload as Record<string, unknown>)).toBe(true);
    const changed = buildStabilityErpResult({ ...base, send: plan.send, shelfLifeDays: 548 });
    expect(changed.ok && sameStudyContent(first.command.payload as Record<string, unknown>, changed.command.payload as Record<string, unknown>)).toBe(false);
  });
});

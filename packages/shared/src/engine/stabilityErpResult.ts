/**
 * ECO-03.017 — a reviewed stability study of a released formula version, as contract 1.7.0
 * `stability_study_result_payload` (command `formula_release.stability_result`, FormuLab → ERP).
 *
 * - Only a study of a saved version that was released to the ERP can be sent: the payload is keyed by
 *   that release's `release_id`. A study of a working draft is refused.
 * - The study must be finished (completed or failed). Its status is the verdict; nothing is recomputed.
 * - Only reviewed results are sent (reviewedBy and reviewedAt present); a result replaced by a revision
 *   is left out. The count of results left out is returned so the person sees it.
 * - Values are what was measured: the replicate mean, or the single replicate, or the text / category /
 *   boolean recorded. A missing value stays absent; codes the contract cannot carry are refused, never
 *   rewritten.
 * - Shelf life is the person's statement (days, justification, conclusion), never derived here.
 */
import type { StabilityCondition, StabilityFailure, StabilityResult, StabilityStudy, StabilityTimePoint } from "../schemas/stability";
import { validateErpCommand, type ErpCommandInput } from "./erpCommands";

const CODE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,63}$/;
const DECIMAL = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;

export interface StabilityErpInput {
  study: StabilityStudy;
  conditions: Pick<StabilityCondition, "id" | "code" | "label" | "temperatureC" | "humidityPercent" | "lightCondition" | "orientation">[];
  timePoints: Pick<StabilityTimePoint, "id" | "code" | "daysFromStart">[];
  results: StabilityResult[];
  failures: StabilityFailure[];
  /** The ERP release of `study.sourceFormulaVersionId`. */
  releaseId: string | undefined;
  /** The person sending, who attests the review (company IdP subject). */
  reviewer: { user_id: string; display_name: string; role?: string };
  conclusion?: string;
  shelfLifeDays?: number;
  shelfLifeJustification?: string;
}

export type StabilityErpResult =
  | { ok: true; command: ErpCommandInput; sentResults: number; leftOut: number }
  | { ok: false; issues: string[]; leftOut: number };

function valueOf(r: StabilityResult): string | undefined {
  const v =
    r.stats?.mean ??
    (r.replicates.filter((x) => !x.isOutlier).length === 1 ? r.replicates.find((x) => !x.isOutlier)?.numericValue : undefined) ??
    r.textValue ??
    r.categoricalValue ??
    (r.booleanValue === undefined ? undefined : String(r.booleanValue));
  return v === undefined || v === "" ? undefined : v.slice(0, 200);
}

export function buildStabilityErpResult(input: StabilityErpInput): StabilityErpResult {
  const { study } = input;
  const issues: string[] = [];
  const mine = input.results.filter((r) => r.studyId === study.id);
  const revised = new Set(mine.map((r) => r.revisesResultId).filter(Boolean));
  const current = mine.filter((r) => !revised.has(r.id));
  const reviewed = current.filter((r) => r.reviewedBy && r.reviewedAt);
  const leftOut = current.length - reviewed.length;
  if (study.sourceType !== "saved_version" || !study.sourceFormulaVersionId) issues.push("The study is of a working draft; only a study of a saved, released version can go to the ERP.");
  else if (!input.releaseId) issues.push("The study's formula version has not been released to the ERP.");
  if (study.status !== "completed" && study.status !== "failed") issues.push("Finish the study (completed or failed) before sending it.");
  if (reviewed.length === 0) issues.push("No reviewed result to send.");
  if (input.shelfLifeDays !== undefined && !(Number.isInteger(input.shelfLifeDays) && input.shelfLifeDays >= 1)) issues.push("Shelf life must be a whole number of days.");

  const conditions = input.conditions.filter((c) => study.conditionIds.includes(c.id));
  const timePoints = input.timePoints.filter((t) => study.timePointIds.includes(t.id));
  const cond = new Map(conditions.map((c) => [c.id, c]));
  const tp = new Map(timePoints.map((t) => [t.id, t]));
  for (const c of conditions) if (!CODE.test(c.code)) issues.push(`Condition code "${c.code}" cannot be sent to the ERP.`);
  for (const t of timePoints) if (!CODE.test(t.code)) issues.push(`Time point code "${t.code}" cannot be sent to the ERP.`);

  const rows = reviewed.flatMap((r) => {
    const c = cond.get(r.conditionId);
    const t = tp.get(r.timePointId);
    if (!c || !t) {
      issues.push(`Result ${r.id} is at a condition or time point outside the study.`);
      return [];
    }
    if (!CODE.test(r.testDefinitionId)) {
      issues.push(`Test code "${r.testDefinitionId}" cannot be sent to the ERP.`);
      return [];
    }
    const value = valueOf(r);
    return [{ condition_code: c.code, time_point_code: t.code, test_code: r.testDefinitionId, ...(value !== undefined ? { value } : {}), ...(r.unit ? { unit: r.unit.slice(0, 20) } : {}), pass_fail: r.passFail }];
  });
  if (issues.length) return { ok: false, issues, leftOut };

  const reviewedAt = reviewed.map((r) => new Date(r.reviewedAt!)).filter((d) => !Number.isNaN(d.getTime())).sort((a, b) => b.getTime() - a.getTime())[0];
  const failureTypes = [...new Set(input.failures.filter((f) => f.studyId === study.id).map((f) => f.type))];
  const command: ErpCommandInput = {
    type: "formula_release.stability_result",
    payload: {
      release_id: input.releaseId!,
      study_id: study.id.slice(0, 200),
      status: study.status,
      has_open_critical_failure: study.hasOpenCriticalFailure,
      ...(failureTypes.length ? { failure_types: failureTypes } : {}),
      reviewer: { user_id: input.reviewer.user_id, display_name: input.reviewer.display_name.slice(0, 200), ...(input.reviewer.role ? { role: input.reviewer.role.slice(0, 100) } : {}) },
      reviewed_at: (reviewedAt ?? new Date(0)).toISOString().replace(/\.\d{3}Z$/, "Z"),
      conditions: conditions.map((c) => ({
        code: c.code,
        label: c.label.slice(0, 200),
        ...(c.temperatureC && DECIMAL.test(c.temperatureC) ? { temperature_c: c.temperatureC } : {}),
        ...(c.humidityPercent && DECIMAL.test(c.humidityPercent) ? { humidity_percent: c.humidityPercent } : {}),
        ...(c.lightCondition ? { light_condition: c.lightCondition } : {}),
        ...(c.orientation ? { orientation: c.orientation } : {}),
      })),
      time_points: timePoints.map((t) => ({ code: t.code, days_from_start: t.daysFromStart })),
      results: rows,
      ...(input.conclusion?.trim() ? { conclusion: input.conclusion.trim().slice(0, 4000) } : {}),
      ...(input.shelfLifeJustification?.trim() ? { shelf_life_justification: input.shelfLifeJustification.trim().slice(0, 4000) } : {}),
      ...(input.shelfLifeDays !== undefined ? { shelf_life_days: input.shelfLifeDays } : {}),
    },
  };
  const check = validateErpCommand(command);
  return check.ok ? { ok: true, command, sentResults: rows.length, leftOut } : { ok: false, issues: check.issues, leftOut };
}

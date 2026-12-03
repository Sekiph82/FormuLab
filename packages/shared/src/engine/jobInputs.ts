/**
 * ECO-02.005 — one input contract per engine job, used by the desktop before it starts an engine and by
 * FormuLab Server before it queues a job. Validation only: callers pass the original input on, so an
 * engine sees exactly what it saw before (schema defaults are not injected).
 */
import { z } from "zod";
import { formulationProblemSchema } from "../schemas/optimization";
import { processParameterSchema } from "../schemas/dataExchange";
import { formulationLineSchema } from "../schemas/formulation";
import { rawMaterialSchema } from "../schemas/materials";
import { materialHazardRecordSchema } from "../schemas/safety";
import { decimalString } from "../schemas/primitives";
import { compatibilityRuleSchema } from "../schemas/compatibility";

const optionalDecimal = decimalString.optional();

export const equipmentItemSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  equipmentType: z.string().min(1),
  workingVolumeMinL: optionalDecimal,
  workingVolumeMaxL: optionalDecimal,
  temperatureMinC: optionalDecimal,
  temperatureMaxC: optionalDecimal,
  speedMinRpm: optionalDecimal,
  speedMaxRpm: optionalDecimal,
});

export const productionLineSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  source: z.enum(["fixture", "erp"]),
  equipment: z.array(equipmentItemSchema),
});

export const scaleUpCheckInputSchema = z.object({
  batchKg: decimalString,
  densityKgPerL: optionalDecimal,
  steps: z.array(processParameterSchema),
  line: productionLineSchema,
});

export const ghsCheckInputSchema = z.object({
  lines: z.array(formulationLineSchema),
  materials: z.array(rawMaterialSchema),
  hazards: z.array(materialHazardRecordSchema),
});

/** ECO-03.006: compatibility findings for a formula (shared `evaluateCompatibility`). */
export const compatibilityCheckInputSchema = z.object({
  lines: z.array(formulationLineSchema),
  rules: z.array(compatibilityRuleSchema),
  context: z
    .object({
      materials: z.array(rawMaterialSchema),
      phTarget: optionalDecimal,
      processTempC: optionalDecimal,
      productDomain: z.string().optional(),
      packagingComponentTypes: z.array(z.string()).optional(),
    })
    .passthrough(),
});

const substitutionMaterial = z.object({ materialId: z.string().min(1), materialCode: z.string().min(1), functions: z.array(z.string()) }).passthrough();
/** ECO-03.006: candidates scored against a target material (shared `scoreCandidate`). */
export const substitutionRankInputSchema = z.object({
  target: substitutionMaterial.extend({ linePercent: decimalString }),
  candidates: z.array(substitutionMaterial.extend({ name: z.string().min(1) })).min(1).max(500),
  weights: z.record(z.string(), z.number().min(0)).optional(),
});

/** Kinds without an entry (e.g. `discover.formulation`, validated by the pipeline itself) are not checked here. */
export const JOB_INPUT_SCHEMAS: Record<string, z.ZodTypeAny> = {
  "optimize.advanced": formulationProblemSchema,
  "check.scale_up": scaleUpCheckInputSchema,
  "check.ghs": ghsCheckInputSchema,
  "check.compatibility": compatibilityCheckInputSchema,
  "rank.substitution": substitutionRankInputSchema,
};

export type JobInputCheck = { ok: true } | { ok: false; issues: string[] };

export function validateJobInput(kind: string, input: unknown): JobInputCheck {
  const schema = JOB_INPUT_SCHEMAS[kind];
  if (!schema) return { ok: true };
  const r = schema.safeParse(input);
  if (r.success) return { ok: true };
  return { ok: false, issues: r.error.issues.slice(0, 20).map((i) => `${i.path.join(".") || "(input)"}: ${i.message}`) };
}

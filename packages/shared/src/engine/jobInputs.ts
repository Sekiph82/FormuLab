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

/** Kinds without an entry (e.g. `discover.formulation`, validated by the pipeline itself) are not checked here. */
export const JOB_INPUT_SCHEMAS: Record<string, z.ZodTypeAny> = {
  "optimize.advanced": formulationProblemSchema,
  "check.scale_up": scaleUpCheckInputSchema,
  "check.ghs": ghsCheckInputSchema,
};

export type JobInputCheck = { ok: true } | { ok: false; issues: string[] };

export function validateJobInput(kind: string, input: unknown): JobInputCheck {
  const schema = JOB_INPUT_SCHEMAS[kind];
  if (!schema) return { ok: true };
  const r = schema.safeParse(input);
  if (r.success) return { ok: true };
  return { ok: false, issues: r.error.issues.slice(0, 20).map((i) => `${i.path.join(".") || "(input)"}: ${i.message}`) };
}

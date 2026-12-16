/**
 * ECO-03.004 — commands FormuLab sends to the ERP (contract povu-ecosystem v1 `command`). The ERP owns the
 * records: FormuLab proposes (prices, draft BOMs, crosswalk links) or books ledger movements (stock), and
 * the ERP re-authorizes the person, applies, refuses or queues for an ERP person's approval.
 * The same checks run on the desktop before queueing and on FormuLab Server before forwarding.
 */
import { z } from "zod";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/, "must be a lowercase UUID");
const code = z.string().min(1).max(64).regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]*$/);
const decimal = z.string().regex(/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/, "must be a decimal string");
const positive = z.string().regex(/^(0|[1-9][0-9]*)(\.[0-9]+)?$/, "must be a non-negative decimal string").refine((v) => Number(v) > 0, "must be greater than zero");
const date = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
const timestamp = z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$/);
/** Shared unit vocabulary; aliases (ml, l, piece) are converted before sending, never sent. */
export const ERP_UNITS = ["g", "kg", "t", "mg", "mL", "L", "m3", "mm", "cm", "m", "m2", "pcs", "%", "g/m2", "kN/m", "N"] as const;
const unit = z.enum(ERP_UNITS);
const erpRef = z.object({ id: uuid, code }).strict();
const quantity = z.object({ value: decimal, unit }).strict();
const positiveQuantity = z.object({ value: positive, unit }).strict();
const money = z.object({ amount: positive, currency: z.string().regex(/^[A-Z]{3}$/) }).strict();

export const supplierPriceProposalSchema = z
  .object({
    supplier: erpRef.optional(),
    item: erpRef.optional(),
    price: money,
    per: positiveQuantity,
    moq: positiveQuantity.optional(),
    effective_from: date,
    effective_to: date.optional(),
  })
  .strict()
  .refine((p) => !p.effective_to || p.effective_to >= p.effective_from, { message: "effective_to is before effective_from", path: ["effective_to"] });

export const stockMovementPayloadSchema = z
  .object({
    item: erpRef,
    warehouse: erpRef,
    location_code: code.optional(),
    lot_no: z.string().max(64).optional(),
    quantity: positiveQuantity,
    direction: z.enum(["in", "out"]).optional(),
    counted: z.boolean().optional(),
    reverses_movement_id: uuid.optional(),
    reason: z.string().min(1).max(500),
    /** Contract 1.7.0: destination bin of an in-warehouse transfer (reason_code TRANSFER). */
    to_location_code: code.optional(),
    /** Contract 1.7.0: the ERP movement class; raw-material movements wait for an ERP manager's approval. */
    reason_code: z.enum(["COUNT", "TRANSFER", "SCRAP", "SAMPLE_DRAW", "LAB_SAMPLE", "LAB_TRIAL", "STABILITY"]).optional(),
    /** Contract 1.7.0: the laboratory trial or stability study id (required with LAB_TRIAL and STABILITY). */
    reference: z.string().min(1).max(64).optional(),
  })
  .strict();

/** ECO-03.015: what a lab movement needs (decided with the ERP for M59): out, from a named lot. */
export const LAB_REASON_CODES = ["LAB_SAMPLE", "LAB_TRIAL", "STABILITY"] as const;
export type LabReasonCode = (typeof LAB_REASON_CODES)[number];

/**
 * ECO-03.017 — contract 1.7.0 `stability_study_result_payload`, sent with command
 * `formula_release.stability_result`: a reviewed stability study of a released formula version.
 */
export const stabilityStudyResultPayloadSchema = z
  .object({
    release_id: uuid,
    study_id: z.string().min(1).max(200),
    /** Contract 1.8.0: the earlier study of the same release this corrected study replaces. */
    supersedes_study_id: z.string().min(1).max(200).optional(),
    status: z.string().regex(/^[a-z][a-z_]{0,39}$/),
    has_open_critical_failure: z.boolean(),
    failure_types: z.array(z.string().max(100)).optional(),
    reviewer: z.object({ user_id: uuid, display_name: z.string().min(1).max(200), role: z.string().max(100).optional() }).strict(),
    reviewed_at: timestamp,
    conditions: z
      .array(
        z
          .object({
            code,
            label: z.string().max(200),
            temperature_c: decimal.optional(),
            humidity_percent: decimal.optional(),
            light_condition: z.string().max(100).optional(),
            orientation: z.string().max(100).optional(),
          })
          .strict(),
      )
      .min(1),
    time_points: z.array(z.object({ code, days_from_start: z.number().int().min(0) }).strict()).min(1),
    results: z
      .array(
        z
          .object({
            condition_code: code,
            time_point_code: code,
            test_code: code,
            value: z.string().max(200).optional(),
            unit: z.string().max(20).optional(),
            pass_fail: z.enum(["pass", "fail", "not_evaluated"]),
          })
          .strict(),
      )
      .min(1),
    conclusion: z.string().max(4000).optional(),
    shelf_life_justification: z.string().max(4000).optional(),
    shelf_life_days: z.number().int().min(1).optional(),
  })
  .strict();

export const bomProposeDraftPayloadSchema = z
  .object({
    bom_kind: z.enum(["product", "packaging"]),
    parent: erpRef,
    basis: positiveQuantity,
    lines: z
      .array(
        z
          .object({
            line_no: z.number().int().min(1),
            item_kind: z.enum(["material", "packaging_item"]),
            item: erpRef,
            quantity: quantity,
            scrap_percent: z.string().regex(/^(0|[1-9][0-9]*)(\.[0-9]+)?$/).optional(),
            source_ref: z.string().min(1).max(200).optional(),
          })
          .strict(),
      )
      .min(1),
    source: z.object({ system: z.literal("formulab"), revision_id: z.string().min(1).max(200), release_id: uuid.optional() }).strict(),
    notes: z.string().max(2000).optional(),
  })
  .strict()
  .refine((p) => new Set(p.lines.map((l) => l.line_no)).size === p.lines.length, { message: "line numbers must be unique", path: ["lines"] });

export const crosswalkLinkPayloadSchema = z
  .object({
    entity: z.enum(["product", "material", "packaging_item", "supplier"]),
    erp: erpRef,
    system: z.literal("formulab"),
    external_id: z.string().min(1).max(200),
    status: z.literal("active"),
    linked_at: timestamp,
  })
  .strict();

/** Command types FormuLab sends now. `recipe.import_formula_release` comes with the release package (ECO-03.007). */
export const ERP_COMMAND_RULES = {
  "supplier_price.propose": { area: "rawMaterials", payload: supplierPriceProposalSchema, targetEntity: "supplier_price" },
  "bom.propose_draft": { area: "productionEngineering", payload: bomProposeDraftPayloadSchema, targetEntity: "bom" },
  "stock.movement": { area: "production", payload: stockMovementPayloadSchema, targetEntity: undefined },
  "stock.count": { area: "production", payload: stockMovementPayloadSchema, targetEntity: undefined },
  "stock.correction": { area: "production", payload: stockMovementPayloadSchema, targetEntity: undefined },
  "crosswalk.link": { area: "rawMaterials", payload: crosswalkLinkPayloadSchema, targetEntity: undefined },
  "formula_release.stability_result": { area: "stability", payload: stabilityStudyResultPayloadSchema, targetEntity: undefined },
} as const;
export type ErpCommandType = keyof typeof ERP_COMMAND_RULES;
export const isErpCommandType = (s: unknown): s is ErpCommandType => typeof s === "string" && s in ERP_COMMAND_RULES;

export interface ErpCommandInput {
  type: string;
  target?: { entity: string; id?: string };
  expectedVersion?: number;
  payload: unknown;
}

export type ErpCommandCheck = { ok: true } | { ok: false; issues: string[] };

/** Contract and ledger rules a command must meet before it is queued or sent. */
export function validateErpCommand(input: ErpCommandInput): ErpCommandCheck {
  const issues: string[] = [];
  if (!isErpCommandType(input?.type)) return { ok: false, issues: [`type: FormuLab does not send ${String(input?.type)}`] };
  const rule = ERP_COMMAND_RULES[input.type];
  const parsed = rule.payload.safeParse(input.payload);
  if (!parsed.success) issues.push(...parsed.error.issues.slice(0, 20).map((i) => `payload.${i.path.join(".")}: ${i.message}`));
  if (input.target) {
    if (input.target.entity !== rule.targetEntity) issues.push(`target.entity: ${input.type} targets ${rule.targetEntity ?? "no record"}`);
    if (input.target.id !== undefined && !uuid.safeParse(input.target.id).success) issues.push("target.id: must be a lowercase UUID");
    if (input.target.id !== undefined && !(Number.isInteger(input.expectedVersion) && (input.expectedVersion as number) >= 0)) {
      issues.push("expectedVersion: required when changing an existing record (the version you edited)");
    }
  }
  const p = (input.payload ?? {}) as Record<string, unknown>;
  if (input.type === "supplier_price.propose" && !input.target?.id && (!p.supplier || !p.item)) issues.push("payload: a new price needs supplier and item");
  // Stock is a ledger: movements, counts and corrections; never an absolute balance.
  if (input.type === "stock.movement" && (!p.direction || p.counted || p.reverses_movement_id)) issues.push("payload: a stock movement needs direction in/out and is neither a count nor a correction");
  if (input.type === "stock.count" && (p.counted !== true || p.direction || p.reverses_movement_id)) issues.push("payload: a stock count has counted: true and no direction (the ERP books the difference)");
  if (input.type === "stock.correction" && !p.reverses_movement_id) issues.push("payload: a stock correction names the movement it reverses");
  // Contract 1.7.0 movement classes.
  if (p.reason_code === "TRANSFER" && !(p.location_code && p.to_location_code)) issues.push("payload: a transfer names the source location_code and the to_location_code");
  if (p.to_location_code !== undefined && p.reason_code !== "TRANSFER") issues.push("payload: to_location_code is only for reason_code TRANSFER");
  if ((p.reason_code === "LAB_TRIAL" || p.reason_code === "STABILITY") && !p.reference) issues.push(`payload: reason_code ${p.reason_code} needs the trial or study id in reference`);
  if ((LAB_REASON_CODES as readonly unknown[]).includes(p.reason_code)) {
    if (input.type !== "stock.movement" || p.direction !== "out") issues.push("payload: a lab movement is a stock.movement out of stock");
    if (!p.lot_no) issues.push("payload: a lab movement names the lot it was taken from");
  }
  return issues.length ? { ok: false, issues } : { ok: true };
}

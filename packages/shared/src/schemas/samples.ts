/**
 * ECO-01.015 — laboratory sample register. A sample's receipt record is immutable; everything that
 * happens afterwards (moves, hand-overs, use, disposal) is an append-only custody event. The desktop
 * backend stamps who recorded each record and when, and refuses events for unknown or disposed
 * samples.
 */
import { z } from "zod";

export const SAMPLE_TYPES = ["raw_material", "trial_batch", "retained_sample", "stability_sample", "competitor_product", "other"] as const;
export const SAMPLE_EVENT_TYPES = ["moved", "transferred", "used", "disposed"] as const;

const quantity = z.string().regex(/^\d+(\.\d+)?$/);

export const labSampleSchema = z.object({
  schemaVersion: z.literal("1.0"),
  id: z.string().min(1),
  sampleCode: z.string().min(1),
  sampleType: z.enum(SAMPLE_TYPES),
  description: z.string().min(1),
  formulationId: z.string().optional(),
  versionId: z.string().optional(),
  materialCode: z.string().optional(),
  trialId: z.string().optional(),
  supplierLot: z.string().optional(),
  receivedQuantity: quantity.optional(),
  unit: z.string().optional(),
  location: z.string().min(1),
  custodian: z.string().min(1),
  expiresAt: z.string().optional(),
  receivedBy: z.string().optional(),
  receivedAt: z.string().optional(),
});
export type LabSample = z.infer<typeof labSampleSchema>;

export const labSampleEventSchema = z.object({
  schemaVersion: z.literal("1.0"),
  id: z.string().min(1),
  sampleCode: z.string().min(1),
  eventType: z.enum(SAMPLE_EVENT_TYPES),
  location: z.string().optional(),
  custodian: z.string().optional(),
  quantityUsed: quantity.optional(),
  reason: z.string().optional(),
  recordedBy: z.string().optional(),
  recordedAt: z.string().optional(),
});
export type LabSampleEvent = z.infer<typeof labSampleEventSchema>;

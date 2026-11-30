/** ECO-01.015 — current state and chain of custody of a laboratory sample, derived from its events. */
import Decimal from "decimal.js";
import type { LabSample, LabSampleEvent } from "../schemas/samples";

export interface SampleState {
  status: "in_storage" | "disposed";
  location: string;
  custodian: string;
  /** Absent when the received quantity was not recorded: unknown stays unknown. */
  remainingQuantity?: string;
  expired: boolean;
  chain: LabSampleEvent[];
}

export function deriveSampleState(sample: LabSample, events: LabSampleEvent[], asOf: string): SampleState {
  const chain = events.filter((e) => e.sampleCode === sample.sampleCode).sort((a, b) => (a.recordedAt ?? "").localeCompare(b.recordedAt ?? ""));
  let location = sample.location;
  let custodian = sample.custodian;
  let remaining = sample.receivedQuantity ? new Decimal(sample.receivedQuantity) : undefined;
  let disposed = false;
  for (const e of chain) {
    if (e.location) location = e.location;
    if (e.custodian) custodian = e.custodian;
    if (e.eventType === "used" && e.quantityUsed && remaining) remaining = remaining.minus(e.quantityUsed);
    if (e.eventType === "disposed") disposed = true;
  }
  return {
    status: disposed ? "disposed" : "in_storage",
    location,
    custodian,
    remainingQuantity: remaining?.toString(),
    expired: Boolean(sample.expiresAt && sample.expiresAt < asOf),
    chain,
  };
}

/** Reasons a new event cannot be recorded; empty when it can. */
export function sampleEventProblems(state: SampleState, event: Pick<LabSampleEvent, "eventType" | "location" | "custodian" | "quantityUsed" | "reason">): string[] {
  const problems: string[] = [];
  if (state.status === "disposed") problems.push("The sample has been disposed of; no further events can be recorded.");
  if (event.eventType === "moved" && !event.location?.trim()) problems.push("A move needs the new location.");
  if (event.eventType === "transferred" && !event.custodian?.trim()) problems.push("A hand-over needs the new custodian.");
  if (event.eventType === "used") {
    if (!event.quantityUsed) problems.push("Use needs the quantity taken.");
    else if (state.remainingQuantity !== undefined && new Decimal(event.quantityUsed).gt(state.remainingQuantity)) problems.push(`Only ${state.remainingQuantity} remains.`);
  }
  if (event.eventType === "disposed" && !event.reason?.trim()) problems.push("Disposal needs a reason.");
  return problems;
}

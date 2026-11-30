import { describe, expect, it } from "vitest";
import { deriveSampleState, sampleEventProblems } from "./sampleRegister";
import type { LabSample, LabSampleEvent } from "../schemas/samples";

const sample: LabSample = { schemaVersion: "1.0", id: "s1", sampleCode: "S-001", sampleType: "trial_batch", description: "Trial batch 3", receivedQuantity: "500", unit: "g", location: "Fridge A", custodian: "usr_a", expiresAt: "2027-01-01" };
const ev = (id: string, at: string, over: Partial<LabSampleEvent>): LabSampleEvent => ({ schemaVersion: "1.0", id, sampleCode: "S-001", eventType: "moved", recordedAt: at, ...over });

describe("ECO-01.015 sample register", () => {
  it("derives location, custodian and remaining quantity from the chain in time order", () => {
    const s = deriveSampleState(sample, [
      ev("e3", "2026-03-03", { eventType: "used", quantityUsed: "120" }),
      ev("e1", "2026-03-01", { eventType: "moved", location: "Shelf 2" }),
      ev("e2", "2026-03-02", { eventType: "transferred", custodian: "usr_b" }),
      { ...ev("x", "2026-03-04", { eventType: "used", quantityUsed: "999" }), sampleCode: "OTHER" },
    ], "2026-06-01");
    expect(s).toMatchObject({ status: "in_storage", location: "Shelf 2", custodian: "usr_b", remainingQuantity: "380", expired: false });
    expect(s.chain.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  });

  it("keeps an unrecorded quantity unknown and flags expiry", () => {
    const s = deriveSampleState({ ...sample, receivedQuantity: undefined }, [ev("e1", "2026-03-01", { eventType: "used", quantityUsed: "5" })], "2027-02-01");
    expect(s.remainingQuantity).toBeUndefined();
    expect(s.expired).toBe(true);
  });

  it("refuses incomplete events, over-use and anything after disposal", () => {
    const s = deriveSampleState(sample, [], "2026-06-01");
    expect(sampleEventProblems(s, { eventType: "moved" })).toEqual(["A move needs the new location."]);
    expect(sampleEventProblems(s, { eventType: "used", quantityUsed: "600" })).toEqual(["Only 500 remains."]);
    expect(sampleEventProblems(s, { eventType: "disposed" })).toEqual(["Disposal needs a reason."]);
    const gone = deriveSampleState(sample, [ev("d", "2026-04-01", { eventType: "disposed", reason: "Expired" })], "2026-06-01");
    expect(gone.status).toBe("disposed");
    expect(sampleEventProblems(gone, { eventType: "moved", location: "X" })).toEqual(["The sample has been disposed of; no further events can be recorded."]);
  });
});

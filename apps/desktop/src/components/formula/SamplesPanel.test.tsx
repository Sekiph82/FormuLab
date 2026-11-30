/** ECO-01.015: register a sample, record custody events, and stop at disposal. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LabSample, LabSampleEvent } from "@formulab/shared";
import { SamplesPanel } from "./SamplesPanel";

let samples: LabSample[] = [];
let events: LabSampleEvent[] = [];
const upsert = vi.fn();
vi.mock("@/lib/masterdata", () => ({
  listRecords: async (c: string) => (c === "lab_samples" ? samples : events),
  upsertRecords: (c: string, r: unknown[]) => upsert(c, r),
}));

const sample: LabSample = { schemaVersion: "1.0", id: "s1", sampleCode: "S-001", sampleType: "trial_batch", description: "Trial batch 3", receivedQuantity: "500", unit: "g", location: "Fridge A", custodian: "Ayse", receivedBy: "usr_a", receivedAt: "2026-03-01T08:00:00Z" };

beforeEach(() => {
  samples = [];
  events = [];
  upsert.mockReset().mockResolvedValue({ inserted: 1 });
});

describe("SamplesPanel", () => {
  it("registers a receipt without supplying who received it", async () => {
    render(<SamplesPanel formulationId="f1" versionId="v1" />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Sample code"), "S-002");
    await user.type(screen.getByLabelText("Description"), "Retained");
    await user.type(screen.getByLabelText("Location"), "Shelf 1");
    await user.type(screen.getByLabelText("Custodian"), "Ayse");
    await user.click(screen.getByRole("button", { name: "Register receipt" }));
    const [collection, records] = upsert.mock.calls[0];
    expect(collection).toBe("lab_samples");
    expect(records[0]).toMatchObject({ sampleCode: "S-002", formulationId: "f1", versionId: "v1", location: "Shelf 1" });
    expect(records[0]).not.toHaveProperty("receivedBy");
    expect(records[0].receivedQuantity).toBeUndefined();
  });

  it("shows the custody chain, refuses over-use, and records a use", async () => {
    samples = [sample];
    events = [{ schemaVersion: "1.0", id: "e1", sampleCode: "S-001", eventType: "moved", location: "Shelf 2", recordedBy: "usr_b", recordedAt: "2026-03-02T00:00:00Z" }];
    render(<SamplesPanel formulationId="f1" />);
    const user = userEvent.setup();
    await user.click(await screen.findByText("S-001"));
    expect(screen.getByText(/Received by usr_a/)).toBeInTheDocument();
    expect(screen.getByText(/Moved: Shelf 2 — usr_b/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Event"), "used");
    await user.type(screen.getByLabelText("Quantity used"), "600");
    expect(screen.getByText("Only 500 remains.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record" })).toBeDisabled();
    await user.clear(screen.getByLabelText("Quantity used"));
    await user.type(screen.getByLabelText("Quantity used"), "120");
    await user.click(screen.getByRole("button", { name: "Record" }));
    expect(upsert.mock.calls[0][1][0]).toMatchObject({ sampleCode: "S-001", eventType: "used", quantityUsed: "120" });
  });

  it("offers no further events once a sample is disposed of", async () => {
    samples = [sample];
    events = [{ schemaVersion: "1.0", id: "d", sampleCode: "S-001", eventType: "disposed", reason: "Expired", recordedAt: "2026-04-01T00:00:00Z" }];
    render(<SamplesPanel />);
    await userEvent.setup().click(await screen.findByText("S-001"));
    expect(screen.getAllByText("Disposed").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Record" })).not.toBeInTheDocument();
  });
});

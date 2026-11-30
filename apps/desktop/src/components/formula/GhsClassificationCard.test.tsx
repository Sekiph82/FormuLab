/** ECO-01.011: the draft is shown to everyone; only a regulatory approver can decide, and the
 *  renderer never supplies the reviewer identity. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormulationLine, MaterialHazardRecord, RawMaterial } from "@formulab/shared";
import { GhsClassificationCard } from "./GhsClassificationCard";

let actor: { userId: string; role: string; displayName: string } | null = null;
const bridge = { listRecords: vi.fn(), upsertRecords: vi.fn() };
vi.mock("@/lib/currentActor", () => ({ useTrustedActor: () => actor }));
vi.mock("@/lib/masterdata", () => ({
  listRecords: (c: string) => bridge.listRecords(c),
  upsertRecords: (c: string, r: unknown[]) => bridge.upsertRecords(c, r),
}));

const hazard: MaterialHazardRecord = {
  schemaVersion: "1.0", id: "hz-1", casNumber: "64-17-5", hazardClass: "skin_corrosion", category: "1B",
  statementCode: "H314", pictograms: [], verificationStatus: "verified", effectiveFrom: "2026-01-01",
};
const materials = [
  { code: "M-ACID", casNumbers: ["64-17-5"], ecNumbers: [] },
  { code: "M-BLEND", casNumbers: ["64-17-5", "7732-18-5"], ecNumbers: [] },
] as unknown as RawMaterial[];
const line = (id: string, materialCode: string, percent: string): FormulationLine => ({
  id, lineNumber: 1, phase: "A", displayName: id, percent, isQsToHundred: false, functions: [], materialCode,
  provenance: { origin: "chemist_override", evidenceClaimIds: [] },
});

beforeEach(() => {
  bridge.listRecords.mockImplementation(async (c: string) => (c === "material_hazard_records" ? [hazard] : []));
  bridge.upsertRecords.mockResolvedValue({ inserted: 1 });
});

describe("GhsClassificationCard", () => {
  it("shows the draft and withholds the decision from a role that cannot approve regulatory work", async () => {
    actor = { userId: "u1", role: "researcher", displayName: "R" };
    render(<GhsClassificationCard formulationId="f1" versionId="v1" lines={[line("acid", "M-ACID", "3")]} materials={materials} />);
    expect(await screen.findByText("H318")).toBeInTheDocument();
    expect(screen.getByText("H315")).toBeInTheDocument();
    expect(screen.getByText(/It is not a classification until a qualified person approves it/)).toBeInTheDocument();
    expect(screen.getByText(/Only a role allowed to approve regulatory work/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Approve classification/ })).not.toBeInTheDocument();
  });

  it("lets a regulatory approver approve a complete draft without supplying reviewer fields", async () => {
    actor = { userId: "u2", role: "regulatory", displayName: "Reg" };
    render(<GhsClassificationCard formulationId="f1" versionId="v1" lines={[line("acid", "M-ACID", "3")]} materials={materials} />);
    await screen.findByText("H318");
    const user = userEvent.setup();
    const approve = screen.getByRole("button", { name: /Approve classification/ });
    expect(approve).toBeDisabled();
    await user.type(screen.getByLabelText(/Reason for your decision/), "Matches supplier SDS data.");
    await user.click(approve);
    const [collection, records] = bridge.upsertRecords.mock.calls[0];
    expect(collection).toBe("ghs_classification_reviews");
    expect(records[0]).toMatchObject({ formulationId: "f1", versionId: "v1", decision: "approved" });
    expect(records[0]).not.toHaveProperty("reviewerName");
    expect(records[0].classification.complete).toBe(true);
  });

  it("does not allow approving an incomplete draft or deciding on unsaved edits", async () => {
    actor = { userId: "u2", role: "regulatory", displayName: "Reg" };
    const { unmount } = render(<GhsClassificationCard formulationId="f1" versionId="v1" lines={[line("blend", "M-BLEND", "5")]} materials={materials} />);
    expect(await screen.findByText(/no recorded composition/)).toBeInTheDocument();
    await userEvent.setup().type(screen.getByLabelText(/Reason for your decision/), "x");
    expect(screen.getByRole("button", { name: /Approve classification/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Reject/ })).not.toBeDisabled();
    unmount();
    render(<GhsClassificationCard formulationId="f1" versionId="v1" lines={[]} materials={materials} unsavedChanges />);
    expect(await screen.findByText(/Save your edits as a version first/)).toBeInTheDocument();
  });
});

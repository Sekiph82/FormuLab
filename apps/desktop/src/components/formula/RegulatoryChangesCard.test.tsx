/** ECO-01.019: recording a regulatory change and re-verifying the versions it flags. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FormulationVersion, RawMaterial, RegulatoryChange } from "@formulab/shared";
import { RegulatoryChangesCard } from "./RegulatoryChangesCard";

let actor: { userId: string; role: string; displayName: string } | null = null;
let changes: RegulatoryChange[] = [];
const upsert = vi.fn();
vi.mock("@/lib/currentActor", () => ({ useTrustedActor: () => actor }));
vi.mock("@/lib/formulations", () => ({ listApprovalRecords: async () => [] }));
vi.mock("@/lib/masterdata", () => ({
  listRecords: async (c: string) => (c === "regulatory_changes" ? changes : []),
  listRecordsSeeded: async () => [],
  upsertRecords: (c: string, r: unknown[]) => upsert(c, r),
}));

const versions = [{ id: "v1", formulationId: "f1", versionNumber: 4, lines: [{ id: "l", lineNumber: 1, phase: "A", displayName: "MIT 1.5%", percent: "0.1", isQsToHundred: false, functions: [], materialCode: "M-MIT", provenance: { origin: "chemist_override", evidenceClaimIds: [] } }] }] as unknown as FormulationVersion[];
const materials = [{ code: "M-MIT", casNumbers: ["2682-20-4"] }] as unknown as RawMaterial[];

beforeEach(() => {
  changes = [];
  upsert.mockReset().mockResolvedValue({ inserted: 1 });
});

describe("RegulatoryChangesCard", () => {
  it("records a change with its source and affected substance, without a recorder field", async () => {
    actor = { userId: "u1", role: "regulatory", displayName: "R" };
    render(<RegulatoryChangesCard formulationId="f1" versions={versions} materials={materials} />);
    const user = userEvent.setup();
    const record = screen.getByRole("button", { name: "Record change" });
    await user.type(screen.getByLabelText("Change"), "MIT limit lowered");
    await user.type(screen.getByLabelText(/^Source/), "Gazette 123/2026");
    await user.type(screen.getByLabelText("Published"), "2026-11-01");
    expect(record).toBeDisabled();
    await user.type(screen.getByLabelText("Affected CAS numbers"), "2682-20-4");
    await user.click(record);
    const [collection, records] = upsert.mock.calls[0];
    expect(collection).toBe("regulatory_changes");
    expect(records[0]).toMatchObject({ title: "MIT limit lowered", sourceReference: "Gazette 123/2026", affectedCasNumbers: ["2682-20-4"] });
    expect(records[0]).not.toHaveProperty("recordedBy");
  });

  it("flags the affected version and lets a verifier record an outcome with notes", async () => {
    changes = [{ schemaVersion: "1.0", id: "chg-1", jurisdiction: "KE", title: "MIT limit lowered", sourceReference: "Gazette 123", publishedAt: "2026-11-01", affectedRuleIds: [], affectedCasNumbers: ["2682-20-4"] }];
    actor = { userId: "u1", role: "researcher", displayName: "R" };
    const { unmount } = render(<RegulatoryChangesCard formulationId="f1" versions={versions} materials={materials} />);
    expect(await screen.findByText(/Contains CAS 2682-20-4 \(MIT 1.5%\)/)).toBeInTheDocument();
    expect(screen.getByText("1 awaiting re-verification")).toBeInTheDocument();
    expect(screen.getByText("Awaiting re-verification")).toBeInTheDocument();
    unmount();

    actor = { userId: "u2", role: "regulatory", displayName: "Reg" };
    render(<RegulatoryChangesCard formulationId="f1" versions={versions} materials={materials} />);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Re-verification notes"), "0.1% is below the new limit.");
    await user.click(screen.getByRole("button", { name: "Still compliant" }));
    expect(upsert.mock.calls[0][1][0]).toMatchObject({ changeId: "chg-1", subjectType: "formulation_version", subjectId: "v1", outcome: "still_compliant" });
    expect(upsert.mock.calls[0][1][0]).not.toHaveProperty("verifiedBy");
  });
});

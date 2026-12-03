/** ECO-03.011 — releasing a production-approved version to the ERP from the Approval workspace. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ErpReleaseCard, releasableApprovals } from "./ErpReleaseCard";

const bridge = { status: vi.fn(), records: vi.fn(), releases: vi.fn(), release: vi.fn() };
vi.mock("@/lib/tauri", async (orig) => ({ ...(await orig<typeof import("@/lib/tauri")>()), isTauri: true }));
vi.mock("@/lib/formulations", () => ({ listApprovalRecords: (id: string) => bridge.records(id) }));
vi.mock("@/lib/serverClient", () => ({
  serverClientStatus: () => bridge.status(),
  serverClientReleases: (id: string) => bridge.releases(id),
  serverClientReleaseFormula: (...a: unknown[]) => bridge.release(...a),
}));

const formulation = { id: "f1", code: "FL-POVU-DS-750", name: "POVU lemon dish soap 750 ml" } as never;
const version = (id: string, n: number) => ({ id, formulationId: "f1", versionNumber: n, lines: [] }) as never;
const record = (versionId: string, status: string, decision: string, approvedAt: string) => ({ id: `a-${versionId}-${approvedAt}`, formulationId: "f1", versionId, status, decision, approvedBy: "QM", approvedAt }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  bridge.status.mockResolvedValue({ signedIn: true });
  bridge.releases.mockResolvedValue({ records: [], source: "server", fetchedAt: 1 });
});

describe("ErpReleaseCard", () => {
  it("offers only versions whose latest decision grants production approval", () => {
    const out = releasableApprovals([version("v1", 1), version("v2", 2), version("v3", 3)], [
      record("v1", "production_approved", "approved", "2026-12-01T00:00:00Z"),
      record("v2", "production_approved", "approved", "2026-12-01T00:00:00Z"),
      record("v2", "production_approved", "rejected", "2026-12-02T00:00:00Z"),
      record("v3", "pilot_approved", "approved", "2026-12-01T00:00:00Z"),
    ]);
    expect(out.map((c) => c.version.id)).toEqual(["v1"]);
  });

  it("releases an approved version through the server and shows the ERP's answer", async () => {
    const approval = record("v1", "production_approved", "approved", "2026-12-03T09:00:00Z");
    bridge.records.mockResolvedValue([approval]);
    bridge.release.mockResolvedValue({});
    const user = userEvent.setup();
    bridge.releases.mockResolvedValueOnce({ records: [], source: "server", fetchedAt: 1 }).mockResolvedValue({ records: [{ releaseId: "r-1", versionId: "v1", state: "imported", releaseSha256: "ab".repeat(32), events: [{ event: "imported", at: "2026-12-03T10:00:00Z" }] }], source: "server", fetchedAt: 2 });
    render(<ErpReleaseCard formulation={formulation} versions={[version("v1", 1)]} />);
    await user.click(await screen.findByRole("button", { name: "Release to ERP" }));
    expect(bridge.release).toHaveBeenCalledWith({ id: "f1", code: "FL-POVU-DS-750", name: "POVU lemon dish soap 750 ml" }, expect.objectContaining({ id: "v1" }), approval);
    expect(await screen.findByTestId("release-state-v1")).toHaveTextContent("Imported by the ERP");
  });

  it("asks for a server sign-in instead of offering a release", async () => {
    bridge.status.mockResolvedValue({ signedIn: false });
    bridge.records.mockResolvedValue([record("v1", "production_approved", "approved", "2026-12-03T09:00:00Z")]);
    render(<ErpReleaseCard formulation={formulation} versions={[version("v1", 1)]} />);
    expect(await screen.findByText(/Sign in to FormuLab Server/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Release to ERP" })).not.toBeInTheDocument();
  });
});

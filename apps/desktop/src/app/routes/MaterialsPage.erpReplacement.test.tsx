/** ECO-03.009 — local editing of an ERP-owned collection retires once the ERP replacement is verified. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MaterialsPage } from "./MaterialsPage";

const bridge = { listRecords: vi.fn(), erp: vi.fn() };
vi.mock("@/lib/masterdata", () => ({
  listRecords: (...a: [string]) => bridge.listRecords(...a),
  upsertRecords: vi.fn(),
  newMaterial: vi.fn(),
  newSupplier: vi.fn(),
  nowIso: () => "2026-01-01T00:00:00.000Z",
}));
vi.mock("@/lib/tauri", async (orig) => ({ ...(await orig<typeof import("@/lib/tauri")>()), isTauri: true }));
vi.mock("@/lib/serverClient", () => ({ serverClientReadErp: (e: string) => bridge.erp(e) }));

beforeEach(() => {
  vi.clearAllMocks();
  bridge.listRecords.mockResolvedValue([]);
});

describe("MaterialsPage — ERP replacement", () => {
  it("retires local supplier editing when the server reports a verified ERP replacement", async () => {
    bridge.erp.mockResolvedValue({ source: "server", fetchedAt: 1, records: { configured: true, verifiedReplacements: ["suppliers"] } });
    const user = userEvent.setup();
    render(<MaterialsPage />);
    await user.click(await screen.findByRole("button", { name: "Suppliers" }));
    expect(await screen.findByText(/maintained in the ERP now/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /New supplier/ })).not.toBeInTheDocument();
    expect(bridge.erp).toHaveBeenCalledWith("status");
  });

  it("keeps local editing while no verified replacement exists", async () => {
    bridge.erp.mockRejectedValue(new Error("not-desktop"));
    const user = userEvent.setup();
    render(<MaterialsPage />);
    await user.click(await screen.findByRole("button", { name: "Suppliers" }));
    expect(await screen.findByTestId("erp-owned-note")).toHaveTextContent(/provisional/);
    expect(screen.getByRole("button", { name: /New supplier/ })).toBeInTheDocument();
  });
});

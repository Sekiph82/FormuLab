/** ECO-03.009 — local editing of an ERP-owned collection retires once the ERP replacement is verified. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MaterialsPage, describeErpRecord } from "./MaterialsPage";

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

  it("shows the ERP's own records read-only in place of the retired local table", async () => {
    const status = { source: "server", fetchedAt: 1, records: { configured: true, verifiedReplacements: ["suppliers", "material_prices"] } };
    const rows: Record<string, unknown[]> = {
      supplier: [{ recordId: "s1", version: 1, data: { id: "s1", code: "M52-SUP-01", name: "POVU rehearsal supplier" } }],
      supplier_price: [{ recordId: "p1", version: 2, data: { supplier: { id: "s1", code: "M52-SUP-01" }, item: { id: "m1", code: "M52-MAT-LABSA" }, price: { amount: "179.00", currency: "KES" }, per: { value: "1", unit: "kg" }, effective_from: "2026-12-10" } }],
    };
    bridge.erp.mockImplementation(async (e: string) => (e === "status" ? status : { source: "server", fetchedAt: 2, records: rows[e] }));
    bridge.listRecords.mockImplementation(async (c: string) => (c === "suppliers" ? [{ code: "LOCAL-SUP", displayName: "Old local", currency: "KES", qualityStatus: "approved", active: true }] : []));
    const user = userEvent.setup();
    render(<MaterialsPage />);
    await user.click(await screen.findByRole("button", { name: "Suppliers" }));
    expect(await screen.findByText("M52-SUP-01")).toBeInTheDocument();
    expect(screen.getByText("POVU rehearsal supplier")).toBeInTheDocument();
    expect(screen.queryByText("LOCAL-SUP")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Import/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Price history" }));
    expect(await screen.findByText("M52-SUP-01 · M52-MAT-LABSA")).toBeInTheDocument();
    expect(screen.getByText("179.00 KES / 1 kg")).toBeInTheDocument();
    expect(screen.getByText("2026-12-10")).toBeInTheDocument();
    expect(screen.getByText("v2")).toBeInTheDocument();
    expect(bridge.erp).toHaveBeenCalledWith("supplier_price");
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

describe("MaterialsPage — ERP stock and packaging BOMs (ECO-03.013)", () => {
  it("shows the ERP-derived packaging BOMs and inventory in their own tables, read-only", async () => {
    bridge.erp.mockResolvedValue({ source: "server", fetchedAt: 1, records: { configured: true, verifiedReplacements: ["inventory", "packaging_boms"] } });
    const bom = { code: "ERP-FT-500", skuCode: "KE-SPRAY-500", fillQuantity: "500", fillUnit: "ml", lines: [{ componentCode: "PKG-BOTTLE-500", quantityPerUnit: "1" }] };
    bridge.listRecords.mockImplementation(async (c: string) => (c === "packaging_boms" ? [bom] : []));
    const user = userEvent.setup();
    render(<MaterialsPage />);
    await user.click(await screen.findByRole("button", { name: "Packaging BOMs" }));
    expect(await screen.findByText("ERP-FT-500")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ERP-FT-500" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /New BOM/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("erp-records")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Inventory" }));
    expect(screen.queryByRole("button", { name: /Import/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("erp-records")).not.toBeInTheDocument();
    expect(bridge.erp).not.toHaveBeenCalledWith("stock_balance");
  });
});

describe("describeErpRecord", () => {
  it("reads the ERP feed's flat supplier_price as it arrives (gate run, sequence 635)", () => {
    const data = { id: "248eb9f4", moq: 200, uom: "kg", currency: "KES", unit_price: 179, valid_from: "2026-12-10", valid_to: null, supplier_id: "8d63b0be", material_id: "07e5ee0c" };
    expect(describeErpRecord({ recordId: "248eb9f4", version: 2, data })).toEqual({ code: "248eb9f4", description: "179 KES / kg", effectiveFrom: "2026-12-10" });
  });

  it("leaves a missing price and date missing", () => {
    expect(describeErpRecord({ recordId: "x", version: 1, data: { currency: "KES" } })).toEqual({ code: "x", description: "—", effectiveFrom: null });
  });
});

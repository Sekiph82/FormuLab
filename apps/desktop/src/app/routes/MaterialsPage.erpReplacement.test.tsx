/** ECO-03.009 — local editing of an ERP-owned collection retires once the ERP replacement is verified. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MaterialsPage, describeErpRecord } from "./MaterialsPage";

const bridge = { listRecords: vi.fn(), erp: vi.fn(), queue: vi.fn(), commands: vi.fn() };
vi.mock("@/lib/masterdata", () => ({
  listRecords: (...a: [string]) => bridge.listRecords(...a),
  upsertRecords: vi.fn(),
  newMaterial: vi.fn(),
  newSupplier: vi.fn(),
  nowIso: () => "2026-01-01T00:00:00.000Z",
}));
vi.mock("@/lib/tauri", async (orig) => ({ ...(await orig<typeof import("@/lib/tauri")>()), isTauri: true }));
vi.mock("@/lib/serverClient", () => ({
  serverClientReadErp: (e: string) => bridge.erp(e),
  serverClientQueueErpCommand: (c: unknown) => bridge.queue(c),
  serverClientErpCommands: () => bridge.commands(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  bridge.listRecords.mockResolvedValue([]);
  bridge.commands.mockResolvedValue({ source: "server", fetchedAt: 1, records: [] });
  bridge.queue.mockResolvedValue({});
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

describe("MaterialsPage — lab movements to the ERP (ECO-03.015)", () => {
  const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const feed: Record<string, unknown[]> = {
    stock_balance: [{ recordId: u(1), version: 1, data: { stock_type: "MATERIAL", material_id: u(2), warehouse_id: u(3), lot_id: u(4), quantity_on_hand: "500", quantity_reserved: "0", is_blocked: false } }],
    material: [{ recordId: u(2), version: 1, data: { code: "RM-SLES-70", uom: "KG" } }],
    warehouse: [{ recordId: u(3), version: 1, data: { code: "WH-MAIN" } }],
    lot: [{ recordId: u(4), version: 1, data: { lot_number: "LOT-2611-07" } }],
  };

  it("sends a stability draw from an ERP lot and lists it as waiting for QC approval", async () => {
    bridge.erp.mockImplementation(async (e: string) => ({ source: "server", fetchedAt: 1, records: e === "status" ? { verifiedReplacements: ["inventory"] } : feed[e] ?? [] }));
    bridge.listRecords.mockImplementation(async (c: string) => (c === "inventory" ? [{ code: `ERP-${u(1)}`, materialCode: "SLES-70", warehouse: "WH-MAIN", lot: "LOT-2611-07", quantity: "500", unit: "kg", reservedQuantity: "0", quarantined: false, released: true, coaStatus: "pending", updatedAt: "" }] : []));
    const user = userEvent.setup();
    render(<MaterialsPage />);
    await user.click(await screen.findByRole("button", { name: "Inventory" }));
    await user.click(await screen.findByRole("button", { name: "Take for lab" }));
    const dialog = await screen.findByRole("dialog", { name: "Take material for the lab" });
    expect(dialog).toHaveTextContent("Quantity (kg)");
    await user.selectOptions(screen.getByRole("combobox"), "STABILITY");
    await user.type(screen.getByRole("textbox", { name: "Trial or study id" }), "stab-2026-014");
    await user.type(screen.getByRole("textbox", { name: "Quantity (kg)" }), "0.25");
    await user.type(screen.getByRole("textbox", { name: "Reason" }), "Fill stability samples");
    await user.click(screen.getByRole("button", { name: "Send to ERP" }));
    expect(bridge.queue).toHaveBeenCalledWith({
      type: "stock.movement",
      payload: { item: { id: u(2), code: "RM-SLES-70" }, warehouse: { id: u(3), code: "WH-MAIN" }, lot_no: "LOT-2611-07", quantity: { value: "0.25", unit: "kg" }, direction: "out", reason: "Fill stability samples", reason_code: "STABILITY", reference: "stab-2026-014" },
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/waits for the ERP QC manager/);
    bridge.commands.mockResolvedValue({ source: "server", fetchedAt: 2, records: [
      { id: "c1", type: "stock.movement", state: "pending_approval", result: { status: "pending_approval", approval_request_id: u(601) }, lastError: null, payload: { item: { code: "RM-SLES-70" }, lot_no: "LOT-2611-07", quantity: { value: "0.25", unit: "kg" }, reason_code: "STABILITY", reference: "stab-2026-014" }, createdAt: "", updatedAt: "" },
      { id: "c2", type: "stock.movement", state: "applied", result: null, lastError: null, payload: { reason_code: "COUNT" }, createdAt: "", updatedAt: "" },
    ] });
    await user.click(screen.getByRole("button", { name: "Close" }));
    const list = await screen.findByRole("region", { name: "Your lab movements" });
    expect(list).toHaveTextContent("Waiting for QC approval");
    expect(list).toHaveTextContent(`approval ${u(601)}`);
    expect(list).not.toHaveTextContent("Booked");
  });

  it("offers no lab action on local inventory", async () => {
    bridge.erp.mockResolvedValue({ source: "server", fetchedAt: 1, records: { verifiedReplacements: [] } });
    bridge.listRecords.mockImplementation(async (c: string) => (c === "inventory" ? [{ code: "INV-1", materialCode: "SLES-70", warehouse: "main", quantity: "5", unit: "kg", reservedQuantity: "0", quarantined: false, released: true, coaStatus: "pending", updatedAt: "" }] : []));
    const user = userEvent.setup();
    render(<MaterialsPage />);
    await user.click(await screen.findByRole("button", { name: "Inventory" }));
    expect(await screen.findByText("SLES-70")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take for lab" })).not.toBeInTheDocument();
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

describe("MaterialsPage — ERP quality records (ECO-03.018)", () => {
  const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  it("shows the ERP's supplier CoA results and finished-product release specs, read-only", async () => {
    const quality: Record<string, unknown[]> = {
      lot: [{ recordId: u(4), version: 1, data: { lot_number: "LOT-2611-07" } }],
      coa_result: [{ recordId: u(20), version: 1, data: { lot_id: u(4), supplier_id: u(9), coa_number: "SUP-COA-1", issued_date: "2026-11-02", retest_date: "2027-11-02", expiry_date: "2028-11-02", results: [{ attribute: "purity", value: "98.6", unit: "%", spec_min: "98.0", spec_max: "100", in_spec: true }, { attribute: "water", value: "3.1", unit: "%", spec_max: "3.0", in_spec: false }] } }],
      product_release_spec: [
        { recordId: u(31), version: 1, data: { product_id: u(8), template_name: "POVU-ALC-1L finished goods release", attribute: "Viscosity", parameter_type: "NUMERIC", unit: "mPa.s", min: "1200", max: "1800", is_critical: false, method: "Brookfield", display_order: 2 } },
        { recordId: u(30), version: 1, data: { product_id: u(8), template_name: "POVU-ALC-1L finished goods release", attribute: "pH", parameter_type: "NUMERIC", unit: "pH", target: "7.0", min: "6", max: "7.5", is_critical: true, method: "pH meter, 25 C", method_reference: "ISO 4316", display_order: 1 } },
        { recordId: u(32), version: 2, data: null },
      ],
    };
    bridge.erp.mockImplementation(async (e: string) => ({ source: "server", fetchedAt: 1, records: e === "status" ? { verifiedReplacements: ["inventory"] } : quality[e] ?? [] }));
    bridge.listRecords.mockImplementation(async () => []);
    const user = userEvent.setup();
    render(<MaterialsPage />);
    await user.click(await screen.findByRole("button", { name: "Inventory" }));
    const coa = await screen.findByRole("region", { name: "Supplier certificates of analysis (from the ERP)" });
    expect(coa).toHaveTextContent("CoA SUP-COA-1 · lot LOT-2611-07");
    expect(coa).toHaveTextContent("issued 2026-11-02 · retest 2027-11-02 · expires 2028-11-02");
    expect(coa).toHaveTextContent("purity: 98.6 % (98.0 – 100)");
    expect(coa).toHaveTextContent("water: 3.1 % (… – 3.0) · out of spec");
    const spec = screen.getByRole("region", { name: "Finished-product release specifications (from the ERP)" });
    expect(spec.textContent).toMatch(/pH · critical: target 7\.0 pH \(6 – 7\.5\) · pH meter, 25 C, ISO 4316.*Viscosity: mPa\.s \(1200 – 1800\) · Brookfield/);
    expect(screen.queryByRole("textbox", { name: /purity/i })).not.toBeInTheDocument();
  });
});

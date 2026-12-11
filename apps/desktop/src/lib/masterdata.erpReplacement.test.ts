/** ECO-03.013 — once the ERP replacement is verified, inventory and packaging BOMs are read from the ERP. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const erp = vi.fn();
const invoke = vi.fn();
vi.mock("./tauri", async (orig) => ({ ...(await orig<typeof import("./tauri")>()), isTauri: true }));
vi.mock("./serverClient", () => ({ serverClientReadErp: (e: string) => erp(e) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

const { listRecords } = await import("./masterdata");

const at = (records: unknown) => ({ source: "server", fetchedAt: 1, records });
const row = (recordId: string, data: Record<string, unknown>) => ({ recordId, version: 1, committedAt: "2026-12-10T08:00:00Z", data });
const feed: Record<string, unknown[]> = {
  stock_balance: [row("s1", { stock_type: "MATERIAL", material_id: "m1", quantity_on_hand: "500", quantity_reserved: "50", is_blocked: false })],
  material: [row("m1", { code: "RM-SLES", uom: "kg" })],
  crosswalk: [row("c1", { entity: "material", system: "formulab", external_id: "SLES-70", erp_id: "m1", status: "active" })],
};

beforeEach(() => {
  vi.clearAllMocks();
  invoke.mockResolvedValue([{ code: "LOCAL-INV", materialCode: "SLES-70" }]);
});

describe("listRecords with an ERP replacement", () => {
  it("serves the ERP's stock for inventory and leaves the local records unread", async () => {
    erp.mockImplementation(async (e: string) => (e === "status" ? at({ verifiedReplacements: ["inventory"] }) : at(feed[e] ?? [])));
    const records = await listRecords("inventory");
    expect(records).toMatchObject([{ code: "ERP-s1", materialCode: "SLES-70", quantity: "500", reservedQuantity: "50", released: true }]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("reads the local collection while the replacement is not verified or no server answers", async () => {
    erp.mockResolvedValueOnce(at({ verifiedReplacements: ["suppliers"] }));
    expect(await listRecords("inventory")).toEqual([{ code: "LOCAL-INV", materialCode: "SLES-70" }]);
    erp.mockRejectedValueOnce(new Error("no server"));
    expect(await listRecords("packaging_boms")).toEqual([{ code: "LOCAL-INV", materialCode: "SLES-70" }]);
    expect(invoke).toHaveBeenCalledWith("list_master_records", expect.objectContaining({ collection: "packaging_boms" }));
  });

  it("gives no records, not stale local ones, when the ERP entities cannot be read", async () => {
    erp.mockImplementation(async (e: string) => {
      if (e === "status") return at({ verifiedReplacements: ["packaging_boms"] });
      throw new Error("403 forbidden");
    });
    expect(await listRecords("packaging_boms")).toEqual([]);
    expect(invoke).not.toHaveBeenCalled();
  });
});

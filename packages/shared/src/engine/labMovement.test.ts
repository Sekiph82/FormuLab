import { describe, expect, it } from "vitest";
import { buildLabMovement, contractUnitFor } from "./labMovement";
import type { ErpProjection } from "./erpStockAndBoms";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const row = (n: number, data: Record<string, unknown>): ErpProjection => ({ recordId: uuid(n), version: 1, data });
const feed = {
  stockBalances: [
    row(1, { stock_type: "MATERIAL", material_id: uuid(2), warehouse_id: uuid(3), lot_id: uuid(4), quantity_on_hand: "500", quantity_reserved: "0", is_blocked: false }),
    row(5, { stock_type: "MATERIAL", material_id: uuid(2), warehouse_id: uuid(3), quantity_on_hand: "5", quantity_reserved: "0", is_blocked: false }),
    row(6, { stock_type: "PRODUCT", product_id: uuid(9), warehouse_id: uuid(3), lot_id: uuid(4), quantity_on_hand: "5" }),
  ],
  materials: [row(2, { code: "RM-SLES-70", uom: "KG" })],
  warehouses: [row(3, { code: "WH-MAIN" })],
  lots: [row(4, { lot_number: "LOT-2611-07" })],
};

describe("buildLabMovement (ECO-03.015)", () => {
  it("builds a contract stock.movement out of the ERP lot, in the ERP unit", () => {
    const r = buildLabMovement({ ...feed, stockRecordId: uuid(1), kind: "STABILITY", quantity: "0.250", reference: "stab-2026-014", reason: "Fill stability samples" });
    expect(r).toEqual({
      ok: true,
      unit: "kg",
      command: {
        type: "stock.movement",
        payload: {
          item: { id: uuid(2), code: "RM-SLES-70" },
          warehouse: { id: uuid(3), code: "WH-MAIN" },
          lot_no: "LOT-2611-07",
          quantity: { value: "0.25", unit: "kg" },
          direction: "out",
          reason: "Fill stability samples",
          reason_code: "STABILITY",
          reference: "stab-2026-014",
        },
      },
    });
  });

  it("refuses what the ERP would refuse: no lot, product stock, no trial id, zero, unknown unit", () => {
    const base = { ...feed, kind: "LAB_SAMPLE" as const, quantity: "1", reason: "Retain sample" };
    expect(buildLabMovement({ ...base, stockRecordId: uuid(5) })).toMatchObject({ ok: false, issues: [expect.stringContaining("lot")] });
    expect(buildLabMovement({ ...base, stockRecordId: uuid(6) }).ok).toBe(false);
    expect(buildLabMovement({ ...base, stockRecordId: uuid(1), kind: "LAB_TRIAL" })).toMatchObject({ ok: false, issues: ["Enter the trial or study id."] });
    expect(buildLabMovement({ ...base, stockRecordId: uuid(1), quantity: "0" }).ok).toBe(false);
    expect(buildLabMovement({ ...base, stockRecordId: uuid(1), reason: " " }).ok).toBe(false);
    expect(buildLabMovement({ ...base, stockRecordId: uuid(99) }).ok).toBe(false);
    expect(buildLabMovement({ ...base, materials: [row(2, { code: "RM-SLES-70", uom: "DRUM" })], stockRecordId: uuid(1) })).toMatchObject({ ok: false, issues: [expect.stringContaining("DRUM")] });
  });

  it("maps ERP units to the contract vocabulary", () => {
    expect([contractUnitFor("KG"), contractUnitFor("ML"), contractUnitFor("L"), contractUnitFor("PCS"), contractUnitFor("DRUM"), contractUnitFor(undefined)]).toEqual(["kg", "mL", "L", "pcs", undefined, undefined]);
  });
});

import { describe, expect, it } from "vitest";
import { evaluateMaterialAvailability } from "./inventoryAvailability";
import { inventoryFromErp, packagingBomsFromErp, type ErpProjection } from "./erpStockAndBoms";

const row = (recordId: string, data: Record<string, unknown>, version = 1): ErpProjection => ({ recordId, version, committedAt: "2026-12-10T08:00:00Z", data });
const cw = (entity: string, erpId: string, code: string, status = "active") =>
  row(`cw-${erpId}`, { entity, system: "formulab", external_id: code, erp_id: erpId, erp_code: `ERP-${code}`, status });

describe("inventoryFromErp", () => {
  const base = {
    lots: [row("lot-ok", { lot_number: "L-1", expiry_date: "2027-12-01", manufacture_date: "2026-11-01", is_quarantine: false }), row("lot-q", { lot_number: "L-2", is_quarantine: true })],
    warehouses: [row("wh-1", { code: "WH-NBO" })],
    materials: [row("m-sles", { code: "RM-SLES", uom: "kg" }), row("m-x", { code: "RM-X", uom: "kg" }), row("m-nouom", { code: "RM-N" })],
    crosswalks: [cw("material", "m-sles", "SLES-70"), cw("material", "m-nouom", "NO-UOM"), cw("material", "m-x", "X-OLD", "revoked")],
  };

  it("turns ERP material stock into availability records through crosswalks only", () => {
    const { records, skipped } = inventoryFromErp({
      ...base,
      stockBalances: [
        row("s1", { stock_type: "MATERIAL", material_id: "m-sles", warehouse_id: "wh-1", lot_id: "lot-ok", quantity_on_hand: "500", quantity_reserved: "50", is_blocked: false }),
        row("s2", { stock_type: "MATERIAL", material_id: "m-sles", warehouse_id: "wh-1", lot_id: "lot-q", quantity_on_hand: "200", quantity_reserved: "0", is_blocked: false }),
        row("s3", { stock_type: "MATERIAL", material_id: "m-sles", warehouse_id: "wh-1", lot_id: "lot-unknown", quantity_on_hand: "80", quantity_reserved: "0", is_blocked: false }),
        row("s4", { stock_type: "MATERIAL", material_id: "m-x", quantity_on_hand: "10", quantity_reserved: "0", is_blocked: false }),
        row("s5", { stock_type: "MATERIAL", material_id: "m-nouom", quantity_on_hand: "10", quantity_reserved: "0", is_blocked: false }),
        row("s6", { stock_type: "MATERIAL", material_id: "m-sles", quantity_on_hand: "10", is_blocked: false }),
        row("s7", { stock_type: "PRODUCT", product_id: "p1", quantity_on_hand: "99", quantity_reserved: "0", is_blocked: false }),
      ],
    });
    expect(records.map((r) => r.code)).toEqual(["ERP-s1", "ERP-s2", "ERP-s3"]);
    expect(records[0]).toMatchObject({ materialCode: "SLES-70", warehouse: "WH-NBO", lot: "L-1", quantity: "500", reservedQuantity: "50", unit: "kg", expiresAt: "2027-12-01", quarantined: false, released: true });
    expect(records[1]).toMatchObject({ quarantined: true, released: false });
    // A lot the feed has not delivered: not released, so not usable — never assumed fine.
    expect(records[2]).toMatchObject({ quarantined: false, released: false });
    expect(skipped.map((s) => [s.recordId, s.reason])).toEqual([
      ["s4", "material has no active FormuLab crosswalk"],
      ["s5", "the material's ERP unit is missing"],
      ["s6", "quantity on hand or reserved is missing"],
    ]);
    // Only the released, unexpired lot is usable: 500 on hand less 50 reserved.
    expect(evaluateMaterialAvailability(records, "SLES-70", "2026-12-11").usableQuantity?.toString()).toBe("450");
  });

  it("treats blocked stock as quarantined", () => {
    const { records } = inventoryFromErp({ ...base, stockBalances: [row("s1", { stock_type: "MATERIAL", material_id: "m-sles", quantity_on_hand: "5", quantity_reserved: "0", is_blocked: true })] });
    expect(records[0]).toMatchObject({ quarantined: true, released: false, warehouse: "erp" });
  });

  it("follows the ERP's QC status and lot retest, and marks CoA received from ERP CoA results (contract 1.7.0)", () => {
    const stock = (id: string, lotId: string, extra: Record<string, unknown> = {}) =>
      row(id, { stock_type: "MATERIAL", material_id: "m-sles", lot_id: lotId, quantity_on_hand: "100", quantity_reserved: "0", is_blocked: false, ...extra });
    const lots = [
      row("q-rel", { lot_number: "R", is_quarantine: false, qc_status: "released", retest_date: "2027-06-01", retest_overdue: false }),
      row("q-pend", { lot_number: "P", is_quarantine: false, qc_status: "pending" }),
      row("q-rej", { lot_number: "X", is_quarantine: false, qc_status: "rejected" }),
      row("q-due", { lot_number: "D", is_quarantine: false, qc_status: "released", retest_date: "2026-12-01", retest_overdue: false }),
      row("q-flag", { lot_number: "F", is_quarantine: false, qc_status: "released", retest_overdue: true }),
      row("q-old", { lot_number: "O", is_quarantine: false }),
    ];
    const { records } = inventoryFromErp({
      ...base,
      lots,
      stockBalances: [stock("a", "q-rel"), stock("b", "q-pend"), stock("c", "q-rej"), stock("d", "q-due"), stock("e", "q-flag"), stock("f", "q-old")],
      coaResults: [row("coa-1", { lot_id: "q-rel", coa_number: "SUP-COA-1", results: [] })],
      asOf: "2026-12-16",
    });
    const by = Object.fromEntries(records.map((r) => [r.lot, r]));
    expect(by.R).toMatchObject({ released: true, quarantined: false, coaStatus: "received" });
    expect(by.R!.notes).toContain("ERP QC released; retest 2027-06-01");
    expect(by.P).toMatchObject({ released: false, quarantined: false, coaStatus: "pending" });
    expect(by.X).toMatchObject({ released: false, quarantined: true });
    expect(by.D).toMatchObject({ released: false });
    expect(by.D!.notes).toContain("retest overdue");
    expect(by.F).toMatchObject({ released: false });
    // An ERP that does not send QC status keeps the earlier rule.
    expect(by.O).toMatchObject({ released: true, quarantined: false });
    expect(evaluateMaterialAvailability(records, "SLES-70", "2026-12-16").usableQuantity?.toString()).toBe("200");
  });
});

describe("packagingBomsFromErp", () => {
  const boms = [
    row("bom-pk", { bom_code: "PB-500", bom_name: "500 ml spray pack", bom_type: "PACKAGING", base_qty: "12", base_uom: "pcs" }, 3),
    row("bom-f", { bom_code: "FB-1", bom_type: "FORMULA", base_qty: "1000" }),
  ];
  const bomLines = [
    row("l1", { bom_id: "bom-pk", line_no: 1, item_id: "pi-bottle", required_qty: "12", wastage_pct: "1.5" }),
    row("l2", { bom_id: "bom-pk", line_no: 2, item_id: "pi-carton", item_code: "CTN-12", required_qty: "1" }),
    row("l3", { bom_id: "bom-pk", line_no: 3, item_id: "pi-insert", item_code: "INS-1", required_qty: "1", is_optional: true }),
  ];
  const input = {
    boms,
    bomLines,
    products: [row("prod-1", { code: "SKU-SPRAY-500" })],
    packagingItems: [row("pi-bottle", { code: "PI-BTL-500" })],
    crosswalks: [cw("packaging_item", "pi-bottle", "PKG-BOTTLE-500"), cw("product", "prod-1", "KE-SPRAY-500")],
  };

  it("builds one packaging BOM per active fill profile, per unit, from crosswalked codes", () => {
    const { boms: out, skipped } = packagingBomsFromErp({
      ...input,
      fillingTargets: [
        row("ft-1", { profile_code: "FT-500", profile_name: "Spray 500 ml", target_product_id: "prod-1", linked_packaging_bom_id: "bom-pk", standard_fill_volume: "500", fill_volume_uom: "ML", fill_tolerance_pct: "2", is_active: true }),
        row("ft-2", { profile_code: "FT-F", target_product_id: "prod-1", linked_packaging_bom_id: "bom-f", standard_fill_volume: "500", fill_volume_uom: "ml" }),
        row("ft-3", { profile_code: "FT-NOFILL", target_product_id: "prod-1", linked_packaging_bom_id: "bom-pk", fill_volume_uom: "ml" }),
        row("ft-4", { profile_code: "FT-OFF", is_active: false }),
      ],
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ code: "ERP-FT-500", skuCode: "KE-SPRAY-500", description: "Spray 500 ml", fillQuantity: "500", fillUnit: "ml", fillLossPercent: "0" });
    expect(out[0]!.lines).toEqual([
      { componentCode: "PKG-BOTTLE-500", quantityPerUnit: "1", notes: "ERP wastage 1.5%" },
      { componentCode: "CTN-12", quantityPerUnit: "0.08333333333333333333333333333" },
    ]);
    expect(out[0]!.notes).toContain("fill tolerance ±2%");
    expect(out[0]!.notes).toContain("optional components not counted: INS-1");
    expect(skipped.map((s) => [s.recordId, s.reason])).toEqual([
      ["ft-2", "its packaging BOM is not synchronized"],
      ["ft-3", "the fill volume or its unit is missing or not supported"],
    ]);
  });

  it("skips a whole BOM when a line cannot be resolved, and uses the ERP SKU code without a crosswalk", () => {
    const { boms: out, skipped } = packagingBomsFromErp({
      ...input,
      crosswalks: [],
      bomLines: [...bomLines, row("l4", { bom_id: "bom-pk", line_no: 4, required_qty: "1" })],
      fillingTargets: [row("ft-1", { profile_code: "FT-500", target_product_id: "prod-1", linked_packaging_bom_id: "bom-pk", standard_fill_volume: "500", fill_volume_uom: "ml" })],
    });
    expect(out).toEqual([]);
    expect(skipped).toEqual([{ entity: "filling_target", recordId: "ft-1", reason: "line 4 has no component or quantity" }]);
    const ok = packagingBomsFromErp({ ...input, crosswalks: [], fillingTargets: [row("ft-1", { target_product_id: "prod-1", linked_packaging_bom_id: "bom-pk", standard_fill_volume: "1", fill_volume_uom: "L" })] });
    expect(ok.boms[0]).toMatchObject({ skuCode: "SKU-SPRAY-500", fillUnit: "L", code: "ERP-ft-1" });
    expect(ok.boms[0]!.lines[0]!.componentCode).toBe("PI-BTL-500");
  });
});

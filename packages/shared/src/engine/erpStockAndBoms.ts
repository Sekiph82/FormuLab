/**
 * ECO-03.013 — FormuLab inventory and packaging BOMs read from the ERP feed (contract 1.6.0).
 *
 * Once the ERP replacement of `inventory` / `packaging_boms` is verified (ECO-03.009), availability and
 * packaging cost read these records instead of the frozen local collections. Pure and read-only: the
 * ERP's projections are reshaped, never written back, and the local records stay untouched.
 *
 * - Materials and packaging items are linked through active FormuLab crosswalks only, never by name.
 *   A stock record of an uncrosswalked material is skipped and reported.
 * - Missing stays missing: a record without the quantities, unit or fill it needs is skipped and reported,
 *   never filled in. A BOM with a line that cannot be resolved is skipped whole (a partial pack would
 *   understate cost).
 * - ERP stock is usable when it is not blocked and its lot is not quarantined. A lot the feed has not
 *   delivered yet counts as not released.
 * - ECO-03.018 (contract 1.7.0): when the ERP states a QC status (lot `qc_status`, else the stock
 *   balance's), only `released` is usable; `quarantine` and `rejected` are quarantined; `pending` is
 *   neither. A lot whose retest is overdue (the ERP's `retest_overdue`, or its `retest_date` before
 *   `asOf`) is not usable. An ERP without these fields keeps the rule above.
 * - A lot with an ERP CoA result counts as CoA received; the CoA values stay the supplier's.
 */
import { tryDec } from "./decimal";
import type { InventoryRecord } from "../schemas/materials";
import type { PackagingBom, PackagingBomLine } from "../schemas/costing";

/** One active ERP projection as the server returns it (`GET /v1/erp/:entity`). */
export interface ErpProjection {
  recordId: string;
  version: number;
  committedAt?: string;
  data?: Record<string, unknown> | null;
}

export interface ErpSkip {
  entity: string;
  recordId: string;
  reason: string;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v : undefined);
const decimal = (v: unknown) => (typeof v === "string" || typeof v === "number" ? tryDec(v)?.toString() : undefined);
const byId = (rows: ErpProjection[]) => new Map(rows.map((r) => [r.recordId, r]));

/** ERP id → FormuLab code, from active FormuLab crosswalks of one entity. */
export function crosswalkByErpId(crosswalks: ErpProjection[], entity: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const { data: d } of crosswalks) {
    if (!d || d.entity !== entity || d.system !== "formulab" || d.status !== "active") continue;
    const erpId = text(d.erp_id);
    const code = text(d.external_id);
    if (erpId && code) out.set(erpId, code);
  }
  return out;
}

export function inventoryFromErp(input: {
  stockBalances: ErpProjection[];
  lots: ErpProjection[];
  warehouses: ErpProjection[];
  materials: ErpProjection[];
  crosswalks: ErpProjection[];
  coaResults?: ErpProjection[];
  /** Today's date (YYYY-MM-DD) for the retest check; without it only the ERP's own overdue flag counts. */
  asOf?: string;
}): { records: InventoryRecord[]; skipped: ErpSkip[] } {
  const coaLots = new Set((input.coaResults ?? []).map((r) => text(r.data?.lot_id)).filter((v): v is string => !!v));
  const materialCodes = crosswalkByErpId(input.crosswalks, "material");
  const materials = byId(input.materials);
  const lots = byId(input.lots);
  const warehouses = byId(input.warehouses);
  const records: InventoryRecord[] = [];
  const skipped: ErpSkip[] = [];
  for (const row of input.stockBalances) {
    const d = row.data ?? {};
    if (d.stock_type !== "MATERIAL") continue; // finished-product stock is not a formulation input
    const skip = (reason: string) => skipped.push({ entity: "stock_balance", recordId: row.recordId, reason });
    const materialId = text(d.material_id);
    const materialCode = materialId ? materialCodes.get(materialId) : undefined;
    if (!materialCode) {
      skip("material has no active FormuLab crosswalk");
      continue;
    }
    const quantity = decimal(d.quantity_on_hand);
    const reserved = decimal(d.quantity_reserved);
    if (quantity === undefined || reserved === undefined) {
      skip("quantity on hand or reserved is missing");
      continue;
    }
    const unit = text(materials.get(materialId!)?.data?.uom);
    if (!unit) {
      skip("the material's ERP unit is missing");
      continue;
    }
    const lotId = text(d.lot_id);
    const lot = lotId ? lots.get(lotId)?.data ?? undefined : undefined;
    const qc = text(lot?.qc_status) ?? text(d.qc_status);
    const retestDate = text(lot?.retest_date);
    const retestOverdue = lot?.retest_overdue === true || (!!retestDate && !!input.asOf && retestDate.slice(0, 10) < input.asOf);
    const quarantined = d.is_blocked === true || lot?.is_quarantine === true || qc === "quarantine" || qc === "rejected";
    const released =
      !retestOverdue &&
      (qc !== undefined
        ? d.is_blocked !== true && qc === "released" && lot?.is_quarantine !== true
        : d.is_blocked === false && (!lotId || lot?.is_quarantine === false));
    const warehouseId = text(d.warehouse_id);
    records.push({
      schemaVersion: "1.0",
      code: `ERP-${row.recordId}`,
      materialCode,
      warehouse: text(warehouseId ? warehouses.get(warehouseId)?.data?.code : undefined) ?? warehouseId ?? "erp",
      ...(text(lot?.lot_number) ? { lot: text(lot?.lot_number) } : {}),
      quantity,
      unit,
      reservedQuantity: reserved,
      ...(text(lot?.manufacture_date) ? { manufacturedAt: text(lot?.manufacture_date) } : {}),
      ...(text(lot?.expiry_date) ? { expiresAt: text(lot?.expiry_date) } : {}),
      coaStatus: lotId && coaLots.has(lotId) ? "received" : "pending",
      quarantined,
      released,
      updatedAt: row.committedAt ?? "",
      notes: [
        `ERP stock_balance v${row.version}`,
        lotId && !lot ? "lot not synchronized yet" : undefined,
        qc ? `ERP QC ${qc}` : undefined,
        retestDate ? `retest ${retestDate.slice(0, 10)}` : undefined,
        retestOverdue ? "retest overdue" : undefined,
      ]
        .filter(Boolean)
        .join("; "),
    });
  }
  return { records, skipped };
}

const FILL_UNITS: Record<string, PackagingBom["fillUnit"]> = { g: "g", kg: "kg", ml: "ml", l: "L", pcs: "pieces", pieces: "pieces" };

/** One FormuLab packaging BOM per active ERP fill profile: its packaging BOM's lines plus its fill. */
export function packagingBomsFromErp(input: {
  fillingTargets: ErpProjection[];
  boms: ErpProjection[];
  bomLines: ErpProjection[];
  products: ErpProjection[];
  packagingItems: ErpProjection[];
  crosswalks: ErpProjection[];
}): { boms: PackagingBom[]; skipped: ErpSkip[] } {
  const productCodes = crosswalkByErpId(input.crosswalks, "product");
  const componentCodes = crosswalkByErpId(input.crosswalks, "packaging_item");
  const boms = byId(input.boms);
  const products = byId(input.products);
  const items = byId(input.packagingItems);
  const out: PackagingBom[] = [];
  const skipped: ErpSkip[] = [];
  for (const ft of input.fillingTargets) {
    const f = ft.data ?? {};
    if (f.is_active === false) continue;
    const skip = (reason: string) => skipped.push({ entity: "filling_target", recordId: ft.recordId, reason });
    const bomId = text(f.linked_packaging_bom_id);
    const bom = bomId ? boms.get(bomId) : undefined;
    if (!bom || bom.data?.bom_type !== "PACKAGING") {
      skip("its packaging BOM is not synchronized");
      continue;
    }
    const productId = text(f.target_product_id);
    const skuCode = productId ? productCodes.get(productId) ?? text(products.get(productId)?.data?.code) : undefined;
    if (!skuCode) {
      skip("the finished SKU is not synchronized");
      continue;
    }
    const fillQuantity = decimal(f.standard_fill_volume);
    const fillUnit = FILL_UNITS[String(f.fill_volume_uom ?? "").toLowerCase()];
    if (fillQuantity === undefined || !fillUnit) {
      skip("the fill volume or its unit is missing or not supported");
      continue;
    }
    const base = tryDec(bom.data?.base_qty as string | number | undefined);
    if (!base || base.lte(0)) {
      skip("the packaging BOM has no base quantity");
      continue;
    }
    const lines: PackagingBomLine[] = [];
    const optional: string[] = [];
    let broken: string | undefined;
    for (const l of input.bomLines.filter((x) => x.data?.bom_id === bomId)) {
      const d = l.data ?? {};
      const itemId = text(d.item_id);
      const componentCode = (itemId && (componentCodes.get(itemId) ?? text(items.get(itemId)?.data?.code))) || text(d.item_code);
      const qty = tryDec(d.required_qty as string | number | undefined);
      if (!componentCode || !qty) {
        broken = `line ${String(d.line_no ?? l.recordId)} has no component or quantity`;
        break;
      }
      if (d.is_optional === true) {
        optional.push(componentCode);
        continue;
      }
      const wastage = decimal(d.wastage_pct);
      lines.push({ componentCode, quantityPerUnit: qty.div(base).toString(), ...(wastage ? { notes: `ERP wastage ${wastage}%` } : {}) });
    }
    if (broken || lines.length === 0) {
      skip(broken ?? "its packaging BOM has no lines");
      continue;
    }
    const tolerance = decimal(f.fill_tolerance_pct);
    out.push({
      schemaVersion: "1.0",
      code: `ERP-${text(f.profile_code) ?? ft.recordId}`,
      skuCode,
      ...(text(f.profile_name) ?? text(bom.data?.bom_name) ? { description: text(f.profile_name) ?? text(bom.data?.bom_name) } : {}),
      lines,
      fillQuantity,
      fillUnit,
      // The ERP fill profile carries a symmetric tolerance, not a loss: no loss is recorded here.
      fillLossPercent: "0",
      tags: ["erp"],
      notes: [
        `ERP fill profile v${ft.version}, packaging BOM ${text(bom.data?.bom_code) ?? bomId} v${bom.version}`,
        tolerance ? `fill tolerance ±${tolerance}%` : null,
        optional.length ? `optional components not counted: ${optional.join(", ")}` : null,
      ].filter(Boolean).join("; "),
      updatedAt: [ft.committedAt, bom.committedAt].filter((x): x is string => !!x).sort().pop() ?? "",
    });
  }
  return { boms: out, skipped };
}

/**
 * ECO-03.015 — a lab sample draw or lab consumption, sent to the ERP as a contract 1.7.0 `stock.movement`.
 *
 * Built from the ERP's own stock record (the `ERP-<recordId>` inventory rows of ECO-03.013): the ERP item,
 * warehouse and lot come from the feed, never from a FormuLab name. The person states the quantity in the
 * material's ERP unit; nothing is derived. The ERP books it only after its QC manager approves, so the
 * answer is `pending_approval`; FormuLab's view of stock changes only when the ERP's stock_balance does.
 */
import { tryDec } from "./decimal";
import { ERP_UNITS, LAB_REASON_CODES, validateErpCommand, type ErpCommandInput, type LabReasonCode } from "./erpCommands";
import type { ErpProjection } from "./erpStockAndBoms";

const ALIASES: Record<string, (typeof ERP_UNITS)[number]> = { kg: "kg", g: "g", mg: "mg", t: "t", l: "L", ml: "mL", pcs: "pcs", pc: "pcs", piece: "pcs", pieces: "pcs", ea: "pcs" };

/** The contract unit for an ERP unit of measure (KG → kg, ML → mL); undefined when there is none. */
export function contractUnitFor(uom: unknown): (typeof ERP_UNITS)[number] | undefined {
  return typeof uom === "string" ? ALIASES[uom.trim().toLowerCase()] : undefined;
}

export const isLabReasonCode = (s: unknown): s is LabReasonCode => (LAB_REASON_CODES as readonly unknown[]).includes(s);

export interface LabMovementInput {
  /** The ERP stock_balance record the material is taken from. */
  stockRecordId: string;
  stockBalances: ErpProjection[];
  lots: ErpProjection[];
  materials: ErpProjection[];
  warehouses: ErpProjection[];
  kind: LabReasonCode;
  /** Decimal string, in the material's ERP unit. */
  quantity: string;
  /** Trial or study id (required for LAB_TRIAL and STABILITY). */
  reference?: string;
  reason: string;
}

export type LabMovementResult = { ok: true; command: ErpCommandInput; unit: string } | { ok: false; issues: string[] };

export function buildLabMovement(input: LabMovementInput): LabMovementResult {
  const issues: string[] = [];
  const find = (rows: ErpProjection[], id: unknown) => (typeof id === "string" ? rows.find((r) => r.recordId === id)?.data ?? undefined : undefined);
  const stock = find(input.stockBalances, input.stockRecordId);
  if (!stock) return { ok: false, issues: ["This stock record is not in the ERP feed (any more)."] };
  if (stock.stock_type !== "MATERIAL") issues.push("Only raw-material stock can be drawn for the lab.");
  const material = find(input.materials, stock.material_id);
  const warehouse = find(input.warehouses, stock.warehouse_id);
  const lot = find(input.lots, stock.lot_id);
  const materialCode = typeof material?.code === "string" ? material.code : undefined;
  const warehouseCode = typeof warehouse?.code === "string" ? warehouse.code : undefined;
  const lotNo = typeof lot?.lot_number === "string" ? lot.lot_number : undefined;
  if (!materialCode) issues.push("The ERP material of this stock is not synchronized.");
  if (!warehouseCode) issues.push("The ERP warehouse of this stock is not synchronized.");
  if (!lotNo) issues.push("A lab movement needs the lot, and this stock has no synchronized lot.");
  const unit = contractUnitFor(material?.uom);
  if (material && !unit) issues.push(`The material's ERP unit (${String(material.uom ?? "none")}) has no contract unit.`);
  const qty = tryDec(input.quantity.trim());
  if (!qty || qty.lte(0)) issues.push("Enter a quantity greater than zero.");
  if (!isLabReasonCode(input.kind)) issues.push("Choose what the material is for.");
  const reference = input.reference?.trim();
  if ((input.kind === "LAB_TRIAL" || input.kind === "STABILITY") && !reference) issues.push("Enter the trial or study id.");
  if (!input.reason.trim()) issues.push("Enter the reason.");
  if (issues.length) return { ok: false, issues };
  const command: ErpCommandInput = {
    type: "stock.movement",
    payload: {
      item: { id: stock.material_id as string, code: materialCode! },
      warehouse: { id: stock.warehouse_id as string, code: warehouseCode! },
      lot_no: lotNo!,
      quantity: { value: qty!.toString(), unit: unit! },
      direction: "out",
      reason: input.reason.trim().slice(0, 500),
      reason_code: input.kind,
      ...(reference ? { reference: reference.slice(0, 64) } : {}),
    },
  };
  const check = validateErpCommand(command);
  return check.ok ? { ok: true, command, unit: unit! } : { ok: false, issues: check.issues };
}

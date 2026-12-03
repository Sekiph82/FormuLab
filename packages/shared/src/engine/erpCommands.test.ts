import { describe, expect, it } from "vitest";
import { validateErpCommand } from "./erpCommands";

// ECO-03.004 — commands FormuLab may send to the ERP.
const ref = (n: number, code: string) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, code });
const move = { item: ref(2, "RM-SLES-70"), warehouse: ref(7, "WH-MAIN"), quantity: { value: "25", unit: "kg" }, reason: "Trial batch T-12" };

describe("validateErpCommand", () => {
  it("accepts the contract's price proposal and requires the edited version for an existing record", () => {
    const payload = { price: { amount: "190.00", currency: "KES" }, per: { value: "1", unit: "kg" }, effective_from: "2027-01-01" };
    expect(validateErpCommand({ type: "supplier_price.propose", target: { entity: "supplier_price", id: ref(401, "x").id }, expectedVersion: 2, payload })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "supplier_price.propose", target: { entity: "supplier_price", id: ref(401, "x").id }, payload }).ok).toBe(false);
    const fresh = validateErpCommand({ type: "supplier_price.propose", payload });
    expect(!fresh.ok && fresh.issues).toContain("payload: a new price needs supplier and item");
    expect(validateErpCommand({ type: "supplier_price.propose", payload: { ...payload, per: { value: "1", unit: "ml" } } }).ok).toBe(false);
  });

  it("keeps stock a ledger: movement, count and correction, never an absolute balance", () => {
    expect(validateErpCommand({ type: "stock.movement", payload: { ...move, direction: "out" } })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "stock.movement", payload: move }).ok).toBe(false);
    expect(validateErpCommand({ type: "stock.count", payload: { ...move, counted: true } })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "stock.count", payload: { ...move, counted: true, direction: "in" } }).ok).toBe(false);
    expect(validateErpCommand({ type: "stock.correction", payload: { ...move, reverses_movement_id: ref(9, "m").id } })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "stock.movement", payload: { ...move, direction: "in", balance: "100" } }).ok).toBe(false);
    expect(validateErpCommand({ type: "stock.movement", payload: { ...move, direction: "in", quantity: { value: "0", unit: "kg" } } }).ok).toBe(false);
  });

  it("checks draft BOM proposals and crosswalk links, and refuses types FormuLab does not send", () => {
    const bom = { bom_kind: "product", parent: ref(1, "SKU-1"), basis: { value: "1000", unit: "kg" }, source: { system: "formulab", revision_id: "formulation-version:v7" },
      lines: [{ line_no: 1, item_kind: "material", item: ref(2, "RM-SLES-70"), quantity: { value: "120", unit: "kg" } }, { line_no: 2, item_kind: "material", item: ref(3, "RM-WATER"), quantity: { value: "880", unit: "kg" } }] };
    expect(validateErpCommand({ type: "bom.propose_draft", payload: bom })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "bom.propose_draft", payload: { ...bom, lines: [bom.lines[0], bom.lines[0]] } }).ok).toBe(false);
    expect(validateErpCommand({ type: "bom.propose_draft", payload: { ...bom, source: { system: "packlab", revision_id: "x" } } }).ok).toBe(false);
    expect(validateErpCommand({ type: "crosswalk.link", payload: { entity: "material", erp: ref(2, "RM-SLES-70"), system: "formulab", external_id: "MAT-0042", status: "active", linked_at: "2026-12-03T10:00:00Z" } })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "recipe.import_formula_release", payload: {} }).ok).toBe(false);
    expect(validateErpCommand({ type: "stock.movement", target: { entity: "material" }, payload: { ...move, direction: "in" } }).ok).toBe(false);
  });
});

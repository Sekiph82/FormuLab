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

  // Contract 1.7.0 fixtures (fmcg-erp-system 4ce46fc7, contracts/v1/fixtures), copied verbatim.
  const fixtureMove = { item: { id: "00000000-0000-4000-8000-000000000002", code: "RM-SLES-70" }, warehouse: { id: "00000000-0000-4000-8000-000000000006", code: "WH-MAIN" }, location_code: "A-01-02", lot_no: "LOT-2611-07", quantity: { value: "50", unit: "kg" }, direction: "out", reason: "Issue to batch DW-LEMON pilot (synthetic)" };
  const fixtureStability = { release_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7", study_id: "stab-2026-014", status: "completed", has_open_critical_failure: false, failure_types: [], reviewer: { user_id: "b8d0a2f1-9e44-4a58-8a3c-2d1f7e6b5c40", display_name: "POVU Stability Reviewer" }, reviewed_at: "2026-12-15T09:00:00.000Z", conditions: [{ code: "LT25", label: "Long term 25C/60%RH", temperature_c: "25", humidity_percent: "60", light_condition: "dark", orientation: "upright" }], time_points: [{ code: "T0", days_from_start: 0 }, { code: "M3", days_from_start: 90 }], results: [{ condition_code: "LT25", time_point_code: "T0", test_code: "ph", value: "6.8", unit: "pH", pass_fail: "pass" }, { condition_code: "LT25", time_point_code: "M3", test_code: "ph", value: "6.7", unit: "pH", pass_fail: "pass" }], conclusion: "Stable for 24 months at 25C.", shelf_life_justification: "No trend over 3 months; accelerated study supports 24 months.", shelf_life_days: 730 };

  it("accepts the contract 1.7.0 stock movement and lab movement classes (ECO-03.015)", () => {
    expect(validateErpCommand({ type: "stock.movement", payload: fixtureMove })).toEqual({ ok: true });
    const lab = { ...fixtureMove, reason: "Sample for retained library" };
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, reason_code: "LAB_SAMPLE" } })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, reason_code: "LAB_TRIAL", reference: "trial-42" } })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, reason_code: "STABILITY", reference: "stab-2026-014" } })).toEqual({ ok: true });
    // A trial or stability draw names its trial or study; every lab movement names its lot and goes out.
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, reason_code: "LAB_TRIAL" } }).ok).toBe(false);
    const { lot_no: _lot, ...noLot } = lab;
    expect(validateErpCommand({ type: "stock.movement", payload: { ...noLot, reason_code: "LAB_SAMPLE" } }).ok).toBe(false);
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, direction: "in", reason_code: "LAB_SAMPLE" } }).ok).toBe(false);
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, reason_code: "LAB_OTHER" } }).ok).toBe(false);
    // Transfers name both bins; a destination bin belongs only to a transfer.
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, reason_code: "TRANSFER", to_location_code: "B-02-01" } })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, reason_code: "TRANSFER" } }).ok).toBe(false);
    expect(validateErpCommand({ type: "stock.movement", payload: { ...lab, to_location_code: "B-02-01" } }).ok).toBe(false);
  });

  it("accepts the contract 1.7.0 stability study result and refuses the invalid fixture (ECO-03.017)", () => {
    expect(validateErpCommand({ type: "formula_release.stability_result", payload: fixtureStability })).toEqual({ ok: true });
    const bad = { ...fixtureStability, results: [{ ...fixtureStability.results[0], pass_fail: "maybe" }, fixtureStability.results[1]] };
    expect(validateErpCommand({ type: "formula_release.stability_result", payload: bad }).ok).toBe(false);
    expect(validateErpCommand({ type: "formula_release.stability_result", payload: { ...fixtureStability, results: [] } }).ok).toBe(false);
    expect(validateErpCommand({ type: "formula_release.stability_result", payload: { ...fixtureStability, extra: 1 } }).ok).toBe(false);
    // Contract 1.8.0 fixture stability_study_result_payload__supersedes (fmcg-erp-system 846fba0c): the
    // 1.7.0 fixture under a new study id, naming the study it replaces.
    const supersedes = { ...fixtureStability, study_id: "stab-2026-015", supersedes_study_id: "stab-2026-014" };
    expect(validateErpCommand({ type: "formula_release.stability_result", payload: supersedes })).toEqual({ ok: true });
    expect(validateErpCommand({ type: "formula_release.stability_result", payload: { ...supersedes, supersedes_study_id: "" } }).ok).toBe(false);
  });
});

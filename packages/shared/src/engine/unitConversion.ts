/**
 * FVL-04.018 hardening (F1/F2) — the ONE generic, deterministic authority
 * for simple same-dimension physical unit conversion (mass<->mass,
 * volume<->volume) in this codebase. A repository-wide audit
 * (`MASS_UNITS`/`VOLUME_UNITS`/`convertUnit`/"unit conversion"/density)
 * found no pre-existing generic authority — `engine/cost.ts` has its own
 * inline mass/volume-via-density arithmetic, but that is deliberately
 * DIFFERENT: business-specific costing logic that needs a material's own
 * density to cross from volume to mass for pricing purposes, not a general
 * conversion utility. This module is created once, here, and
 * `engine/transformation.ts` is the only consumer — its own former local
 * `MASS_UNITS`/`VOLUME_UNITS` tables are deleted, not duplicated.
 *
 * Responsibility boundary (kept deliberately narrow):
 *   - This module: generic, density-free dimensional conversion (g<->kg,
 *     mL<->L, etc).
 *   - `engine/cost.ts`: costing- and density-specific business logic
 *     (volume-to-mass via a material's own recorded density). Untouched by
 *     this module; never migrated here.
 *   - `engine/inventoryAvailability.ts`: inventory availability semantics.
 *     Untouched.
 *
 * Cross-dimension conversion (L -> kg, mL -> g) is always refused here —
 * no guessed density, ever. A caller that legitimately needs a
 * density-aware conversion must use the existing authoritative path in
 * `cost.ts`, not this module.
 */

import Decimal from "decimal.js";

// Exact factors to the dimension's base unit (g, ml). International avoirdupois pound and
// ounce are exact by definition; "t"/"tonne" is the metric tonne. "ton" is deliberately absent:
// it is ambiguous (short, long or metric) and a wrong guess is a silent 10% cost error.
const MASS_FACTORS: Record<string, string> = { mg: "0.001", g: "1", kg: "1000", t: "1000000", lb: "453.59237", oz: "28.349523125" };
const VOLUME_FACTORS: Record<string, string> = { ml: "1", cl: "10", dl: "100", l: "1000", m3: "1000000" };
const ALIASES: Record<string, string> = {
  gram: "g", grams: "g", kilogram: "kg", kilograms: "kg", kgs: "kg", tonne: "t", tonnes: "t", mt: "t",
  lbs: "lb", litre: "l", liter: "l", litres: "l", liters: "l", ltr: "l", millilitre: "ml", milliliter: "ml", "m³": "m3", cbm: "m3",
};
const MASS_UNITS: Record<string, number> = Object.fromEntries(Object.entries(MASS_FACTORS).map(([k, v]) => [k, Number(v)]));
const VOLUME_UNITS: Record<string, number> = Object.fromEntries(Object.entries(VOLUME_FACTORS).map(([k, v]) => [k, Number(v)]));

/** The canonical token for a unit as written ("Litre" -> "l", "KGS" -> "kg"), or the trimmed lower-case input. */
export function canonicalUnit(unit: string): string {
  const u = unit.trim().toLowerCase();
  return ALIASES[u] ?? u;
}

/** The real, complete set of unit tokens this authority actually converts
 *  between — read directly from the same tables `convertUnit()` uses, so a
 *  UI picker (e.g. the Mapping Profile editor's `convert_unit` step) can
 *  never drift from what conversion genuinely supports. */
export const KNOWN_UNITS = [...Object.keys(MASS_UNITS), ...Object.keys(VOLUME_UNITS)] as const;

export type UnitDimension = "mass" | "volume";

export function unitDimension(unit: string): UnitDimension | undefined {
  const u = canonicalUnit(unit);
  if (u in MASS_UNITS) return "mass";
  if (u in VOLUME_UNITS) return "volume";
  return undefined;
}

export function isKnownUnit(unit: string): boolean {
  return unitDimension(unit) !== undefined;
}

export interface UnitConversionOutcome {
  value?: number;
  error?: "unknown_unit" | "incompatible_unit_conversion" | "not_a_number";
}

/** Converts `quantity` from `from` to `to`. Refuses silently across
 *  dimensions — `error: "incompatible_unit_conversion"` — rather than
 *  guessing a density. Refuses an unrecognized unit token outright. */
export function convertUnit(quantity: number, from: string, to: string): UnitConversionOutcome {
  if (!Number.isFinite(quantity)) return { error: "not_a_number" };
  const fromDim = unitDimension(from);
  const toDim = unitDimension(to);
  if (!fromDim || !toDim) return { error: "unknown_unit" };
  if (fromDim !== toDim) return { error: "incompatible_unit_conversion" };
  const table = fromDim === "mass" ? MASS_UNITS : VOLUME_UNITS;
  const base = quantity * table[canonicalUnit(from)];
  return { value: base / table[canonicalUnit(to)] };
}

/** Exact Decimal factor that turns a quantity in `from` into `to` (same dimension only), for
 *  money and formula arithmetic where a binary float would drift. Undefined across dimensions
 *  or for an unknown unit — never a guess. */
export function unitFactor(from: string, to: string): Decimal | undefined {
  const fromDim = unitDimension(from);
  if (!fromDim || fromDim !== unitDimension(to)) return undefined;
  const table = fromDim === "mass" ? MASS_FACTORS : VOLUME_FACTORS;
  return new Decimal(table[canonicalUnit(from)]).dividedBy(table[canonicalUnit(to)]);
}

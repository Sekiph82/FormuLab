/**
 * ECO-01.013 — fragrance allergen labelling and IFRA use-level checks.
 *
 * Rights and standards gate: FormuLab ships no IFRA Standards tables and no allergen lists. The
 * inputs are the fragrance supplier's own declarations (allergen content and the IFRA Certificate
 * of Conformity use levels), recorded per fragrance material in `fragrance_declarations` with the
 * document they come from. A declaration is used only once a person has verified it against that
 * document; an unverified declaration is reported, not used.
 *
 * Allergen labelling thresholds default to the EU Cosmetics Regulation (EC) No 1223/2009 Annex III
 * values (0.001 % in leave-on and 0.01 % in rinse-off products) and can be overridden per market.
 */
import Decimal from "decimal.js";
import { resolvedPercent } from "./formula";
import { normalizeCasIdentifier } from "../schemas/chemicalIdentifiers";
import type { FormulationLine } from "../schemas/formulation";
import type { FragranceDeclaration } from "../schemas/regulatory";

export const EU_ALLERGEN_LABEL_THRESHOLDS = {
  leave_on: "0.001",
  rinse_off: "0.01",
  source: "Regulation (EC) No 1223/2009, Annex III (fragrance allergen labelling thresholds)",
} as const;

export interface FragranceAllergenRow {
  name: string;
  casNumber?: string;
  /** Concentration in the finished product, % w/w. */
  productPercent: string;
  labelRequired: boolean;
  fromMaterials: string[];
}

export interface FragranceComplianceResult {
  allergens: FragranceAllergenRow[];
  /** Blocking: a fragrance used above its certified IFRA level for the product category. */
  ifraExceedances: string[];
  /** Missing or unusable inputs; the check is incomplete while any exist. */
  gaps: string[];
  thresholdPercent: string;
  thresholdSource: string;
  complete: boolean;
}

/** Latest verified declaration per material (by `issuedAt`), plus unverified ones for reporting. */
function pickDeclarations(declarations: FragranceDeclaration[]) {
  const latest = new Map<string, FragranceDeclaration>();
  for (const d of declarations) {
    if (d.verificationStatus !== "verified") continue;
    const cur = latest.get(d.materialCode);
    if (!cur || d.issuedAt > cur.issuedAt) latest.set(d.materialCode, d);
  }
  return latest;
}

export function checkFragranceCompliance(input: {
  lines: FormulationLine[];
  /** Codes of materials used as fragrance (perfume compounds). */
  fragranceMaterialCodes: string[];
  declarations: FragranceDeclaration[];
  productType?: "leave_on" | "rinse_off";
  /** IFRA product category from the certificate scheme, e.g. "9" or "5A". */
  ifraCategory?: string;
  /** Market-specific threshold overriding the EU default, with its source. */
  thresholdOverride?: { percent: string; source: string };
}): FragranceComplianceResult {
  const gaps: string[] = [];
  const ifraExceedances: string[] = [];
  const verified = pickDeclarations(input.declarations);
  const threshold = input.thresholdOverride?.percent ?? (input.productType ? EU_ALLERGEN_LABEL_THRESHOLDS[input.productType] : undefined);
  const thresholdSource = input.thresholdOverride?.source ?? EU_ALLERGEN_LABEL_THRESHOLDS.source;
  if (!threshold) gaps.push("Product type (leave-on or rinse-off) is not set, so the labelling threshold is unknown.");
  if (!input.ifraCategory) gaps.push("IFRA product category is not set, so certified use levels cannot be checked.");

  const rows = new Map<string, { name: string; casNumber?: string; pct: Decimal; from: Set<string> }>();
  for (const line of input.lines) {
    if (!line.materialCode || !input.fragranceMaterialCodes.includes(line.materialCode)) continue;
    const pct = resolvedPercent(line, input.lines);
    if (pct.lte(0)) continue;
    const decl = verified.get(line.materialCode);
    if (!decl) {
      const unverified = input.declarations.some((d) => d.materialCode === line.materialCode);
      gaps.push(`${line.displayName}: ${unverified ? "the supplier declaration is not verified yet" : "no supplier allergen/IFRA declaration recorded"}; its allergens and IFRA level are not checked.`);
      continue;
    }
    if (input.ifraCategory) {
      const max = decl.ifraMaxUsePercent[input.ifraCategory];
      if (max === undefined) gaps.push(`${line.displayName}: the IFRA certificate (${decl.documentReference}) gives no level for category ${input.ifraCategory}.`);
      else if (pct.gt(max)) ifraExceedances.push(`${line.displayName} at ${pct.toString()}% exceeds its certified IFRA level of ${max}% for category ${input.ifraCategory} (${decl.documentReference}, IFRA amendment ${decl.ifraAmendment ?? "not stated"}).`);
    }
    for (const a of decl.allergens) {
      const cas = a.casNumber ? normalizeCasIdentifier(a.casNumber) : undefined;
      const key = cas?.ok ? cas.normalizedValue : a.name.trim().toLowerCase();
      const contribution = pct.times(a.percentInFragrance).dividedBy(100);
      const row = rows.get(key) ?? { name: a.name, casNumber: cas?.ok ? cas.normalizedValue : a.casNumber, pct: new Decimal(0), from: new Set<string>() };
      row.pct = row.pct.plus(contribution);
      row.from.add(line.materialCode);
      rows.set(key, row);
    }
  }

  const allergens = [...rows.values()]
    .map((r) => ({
      name: r.name,
      casNumber: r.casNumber,
      productPercent: r.pct.toSignificantDigits(6).toString(),
      labelRequired: threshold ? r.pct.gt(threshold) : false,
      fromMaterials: [...r.from],
    }))
    .sort((a, b) => new Decimal(b.productPercent).comparedTo(a.productPercent));
  return { allergens, ifraExceedances, gaps, thresholdPercent: threshold ?? "", thresholdSource, complete: gaps.length === 0 };
}

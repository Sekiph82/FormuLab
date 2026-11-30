/**
 * ECO-01.010 — identifier checks for Material Master records.
 *
 * CAS and EC numbers are validated with their check digits (`schemas/chemicalIdentifiers.ts`).
 * INCI/CAS consistency is checked against the library itself: no external dictionary is assumed.
 * One INCI name can legitimately carry several CAS numbers (a generic and a specific one), so a
 * library mismatch is a review flag for a person, never an automatic correction.
 */
import { normalizeCasIdentifier, normalizeEcIdentifier, type IdentifierNormalizationError } from "../schemas/chemicalIdentifiers";
import type { RawMaterial } from "../schemas/materials";

export type MaterialIdentifierIssue =
  | { kind: "invalid_cas" | "invalid_ec"; value: string; error: IdentifierNormalizationError }
  /** Another material with the same INCI name has CAS numbers, none shared with this one. */
  | { kind: "inci_cas_mismatch"; inciName: string; otherMaterialCode: string; otherCasNumbers: string[] }
  /** Another material sharing a CAS number carries a different INCI name. */
  | { kind: "cas_inci_mismatch"; casNumber: string; otherMaterialCode: string; otherInciName: string };

type IdentityFields = Pick<RawMaterial, "code" | "inciName" | "casNumbers" | "ecNumbers">;

/** Format and check-digit errors. Any of these blocks saving the identifier as entered. */
export function validateMaterialIdentifiers(material: Pick<RawMaterial, "casNumbers" | "ecNumbers">): MaterialIdentifierIssue[] {
  const issues: MaterialIdentifierIssue[] = [];
  for (const value of material.casNumbers) {
    const r = normalizeCasIdentifier(value);
    if (!r.ok) issues.push({ kind: "invalid_cas", value, error: r.error });
  }
  for (const value of material.ecNumbers) {
    const r = normalizeEcIdentifier(value);
    if (!r.ok) issues.push({ kind: "invalid_ec", value, error: r.error });
  }
  return issues;
}

const validCas = (values: string[]) =>
  values.flatMap((v) => {
    const r = normalizeCasIdentifier(v);
    return r.ok ? [r.normalizedValue] : [];
  });
const inciKey = (name: string | undefined) => name?.trim().replace(/\s+/g, " ").toLowerCase() || undefined;

/** Review flags against the rest of the library (at most `limit`). */
export function findInciCasInconsistencies(material: IdentityFields, library: IdentityFields[], limit = 5): MaterialIdentifierIssue[] {
  const issues: MaterialIdentifierIssue[] = [];
  const ownInci = inciKey(material.inciName);
  const ownCas = validCas(material.casNumbers);
  for (const other of library) {
    if (issues.length >= limit) break;
    if (other.code === material.code) continue;
    const otherCas = validCas(other.casNumbers);
    const otherInci = inciKey(other.inciName);
    if (ownInci && otherInci === ownInci && ownCas.length && otherCas.length && !ownCas.some((c) => otherCas.includes(c))) {
      issues.push({ kind: "inci_cas_mismatch", inciName: material.inciName!.trim(), otherMaterialCode: other.code, otherCasNumbers: otherCas });
      continue;
    }
    const shared = ownCas.find((c) => otherCas.includes(c));
    if (shared && ownInci && otherInci && otherInci !== ownInci) {
      issues.push({ kind: "cas_inci_mismatch", casNumber: shared, otherMaterialCode: other.code, otherInciName: other.inciName!.trim() });
    }
  }
  return issues;
}

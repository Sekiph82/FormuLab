/**
 * ECO-03.008 — what a packaging change means for stability evidence and claims.
 *
 * In contract v1 FormuLab sees packaging changes only indirectly: ERP `packaging_item` records (PackLab's
 * approved revisions land there) and their crosswalks to FormuLab packaging components. A change to a
 * component used by a packaging SKU raises flags for a person to act on; nothing is invalidated
 * automatically and no study or claim is changed:
 * - stability evidence gathered in the old pack (studies whose packaging snapshot contains the changed
 *   component, or that do not match the SKU's current pack) needs a decision on re-testing;
 * - claims made for that SKU need re-checking, and claims that usually depend on the pack (child-safe,
 *   eco, biodegradable, flushable, long-lasting, concentrated) are marked as such.
 */
export interface PackagingChange {
  /** FormuLab packaging component code (resolved through the ERP crosswalk). */
  componentCode: string;
  erpItem?: { id: string; code: string; version: number };
  /** Fields of the ERP record that changed, previous → current (missing stays missing). */
  changedFields: Array<{ field: string; before: unknown; after: unknown }>;
}

export interface ImpactStudy {
  id: string;
  code: string;
  status: string;
  packagingSkuCode: string;
  packagingSnapshot: { lines?: Array<{ componentCode: string }> };
}
export interface ImpactClaim {
  id: string;
  claimCode: string;
  claimCategory: string;
  status: string;
  packagingSkuCode?: string;
  formulaVersionId: string;
}

export interface ImpactFlag {
  kind: "stability_evidence_in_changed_pack" | "no_stability_in_current_pack" | "claim_recheck";
  severity: "review" | "high";
  packagingSkuCode: string;
  subjectId?: string;
  message: string;
}

/** Claim categories whose truth usually depends on the pack, not only on the formula. */
export const PACKAGING_DEPENDENT_CLAIMS = ["child_safe", "eco", "biodegradable", "flushable", "long_lasting", "concentrated"];
const LIVE_STUDY = ["active", "paused", "completed"];
const LIVE_CLAIM = ["proposed", "under_review", "supported", "supported_with_conditions", "restricted"];

export function packagingImpact(input: {
  packagingSkuCode: string;
  /** The SKU's current packaging components (its packaging BOM). */
  currentComponents: string[];
  changes: PackagingChange[];
  studies: ImpactStudy[];
  claims: ImpactClaim[];
}): ImpactFlag[] {
  const sku = input.packagingSkuCode;
  const changed = new Set(input.changes.map((c) => c.componentCode));
  const current = [...new Set(input.currentComponents)].sort();
  const flags: ImpactFlag[] = [];
  const studies = input.studies.filter((s) => s.packagingSkuCode === sku && LIVE_STUDY.includes(s.status));
  let coveringCurrent = 0;
  for (const s of studies) {
    const comps = [...new Set((s.packagingSnapshot.lines ?? []).map((l) => l.componentCode))].sort();
    const hit = comps.filter((c) => changed.has(c));
    const sameAsCurrent = comps.length === current.length && comps.every((c, i) => c === current[i]);
    if (hit.length) {
      flags.push({ kind: "stability_evidence_in_changed_pack", severity: "high", packagingSkuCode: sku, subjectId: s.id, message: `Stability study ${s.code} ran in a pack whose component${hit.length > 1 ? "s" : ""} ${hit.join(", ")} changed in the ERP; decide whether to re-test.` });
    } else if (sameAsCurrent) {
      coveringCurrent += 1;
    }
  }
  if (input.changes.length && !coveringCurrent) {
    flags.push({ kind: "no_stability_in_current_pack", severity: "review", packagingSkuCode: sku, message: `No stability study covers ${sku}'s current pack (${current.join(", ") || "no components recorded"}).` });
  }
  if (input.changes.length) {
    for (const c of input.claims.filter((x) => x.packagingSkuCode === sku && LIVE_CLAIM.includes(x.status))) {
      const dependent = PACKAGING_DEPENDENT_CLAIMS.includes(c.claimCategory);
      flags.push({ kind: "claim_recheck", severity: dependent ? "high" : "review", packagingSkuCode: sku, subjectId: c.id, message: `Claim ${c.claimCode} (${c.claimCategory}) was made for ${sku}; ${dependent ? "it usually depends on the pack, re-check it" : "check it still holds"} after the packaging change.` });
    }
  }
  return flags;
}

/** Fields that differ between two versions of an ERP record (keys from both). */
export function changedFields(before: Record<string, unknown> | null | undefined, after: Record<string, unknown> | null | undefined) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])].sort();
  return keys
    .filter((k) => JSON.stringify((before ?? {})[k]) !== JSON.stringify((after ?? {})[k]))
    .map((field) => ({ field, before: (before ?? {})[field], after: (after ?? {})[field] }));
}

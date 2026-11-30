/**
 * ECO-01.009 — commercial collections that duplicate ERP masters
 * (`docs/audits/FORMULAB_DATA_OWNERSHIP_MATRIX.csv`: ERP is the source of truth, FormuLab reads).
 *
 * Frozen pending ERP ownership: no new FormuLab features are built on them, and local entries are
 * shown as provisional. Local editing stays available until a verified ERP synchronization replaces
 * it (POVU handoff, FL-INTEGRATION: "deprecate duplicate commercial editing only after verified
 * synchronized replacements"). ERP rows arrive through Data Exchange with external-id crosswalks;
 * an ERP change to a locally edited row is a CANONICAL_LOCAL_CONFLICT for a person to resolve.
 */
export const ERP_OWNED_COMMERCIAL_COLLECTIONS = [
  "suppliers",
  "material_prices",
  "inventory",
  "exchange_rates",
  "factory_profiles",
  "packaging_components",
  "packaging_boms",
  "label_artworks",
] as const;

export type ErpOwnedCommercialCollection = (typeof ERP_OWNED_COMMERCIAL_COLLECTIONS)[number];

export function isErpOwnedCommercialCollection(collection: string): collection is ErpOwnedCommercialCollection {
  return (ERP_OWNED_COMMERCIAL_COLLECTIONS as readonly string[]).includes(collection);
}

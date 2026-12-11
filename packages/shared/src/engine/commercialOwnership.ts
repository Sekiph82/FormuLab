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

/**
 * ECO-03.009 — the ERP feed entity that replaces each ERP-owned collection in contract v1. Collections
 * without one keep local editing: factory profiles and label artwork are not in the feed. From contract
 * 1.6.0 (ECO-03.013) inventory is replaced by stock_balance and packaging BOMs by filling_target (an ERP
 * fill profile links its packaging BOM and carries the fill); availability and packaging cost then read
 * them through `inventoryFromErp` / `packagingBomsFromErp`.
 */
export const ERP_REPLACEMENTS: Record<ErpOwnedCommercialCollection, string | null> = {
  suppliers: "supplier",
  material_prices: "supplier_price",
  exchange_rates: "fx_rate",
  packaging_components: "packaging_item",
  inventory: "stock_balance",
  factory_profiles: null,
  packaging_boms: "filling_target",
  label_artworks: null,
};

/** How old the last successful ERP synchronization may be for a replacement to count as verified. */
export const ERP_REPLACEMENT_MAX_AGE_HOURS = 24;

export interface ErpSyncStatusForReplacement {
  state?: { last_success_at?: string | null; last_error_at?: string | null } | null;
  entities?: Array<{ entity: string; active: number }>;
}

/** Collections whose local editing is retired: the replacing ERP entity has records and the feed was
 *  synchronized successfully within the allowed age, with no error since. */
export function verifiedReplacements(status: ErpSyncStatusForReplacement, now: Date = new Date()): ErpOwnedCommercialCollection[] {
  const ok = status.state?.last_success_at ? new Date(status.state.last_success_at) : undefined;
  if (!ok || now.getTime() - ok.getTime() > ERP_REPLACEMENT_MAX_AGE_HOURS * 3_600_000) return [];
  if (status.state?.last_error_at && new Date(status.state.last_error_at) > ok) return [];
  const active = new Map((status.entities ?? []).map((e) => [e.entity, e.active]));
  return ERP_OWNED_COMMERCIAL_COLLECTIONS.filter((c) => {
    const entity = ERP_REPLACEMENTS[c];
    return entity !== null && (active.get(entity) ?? 0) > 0;
  });
}

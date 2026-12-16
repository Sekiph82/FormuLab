/**
 * ECO-03.003 — ERP master data FormuLab reads from the ERP change feed (contract povu-ecosystem v1,
 * `change_feed_page` / `snapshot_manifest`). FormuLab keeps read-only projections of these records; the
 * ERP owns them. Each entity is readable with the same policy area as the FormuLab collection it informs.
 * Contract 1.6.0 adds bom, bom_line, lot, stock_balance and filling_target (no costs; ECO-03.012/.013);
 * 1.7.0 adds pilot_batch_result, formula_release_decision, coa_result and product_release_spec (ECO-03.014);
 * product_barcode and packaging_qc_result are PackLab's and are counted as ignored.
 */
export const ERP_FEED_ENTITIES = ["product", "material", "packaging_item", "supplier", "supplier_price", "warehouse", "fx_rate", "crosswalk", "bom", "bom_line", "lot", "stock_balance", "filling_target", "pilot_batch_result", "formula_release_decision", "coa_result", "product_release_spec"] as const;
export type ErpFeedEntity = (typeof ERP_FEED_ENTITIES)[number];

export const ERP_ENTITY_AREAS: Record<ErpFeedEntity, string> = {
  product: "formulation",
  material: "rawMaterials",
  packaging_item: "rawMaterials",
  supplier: "rawMaterials",
  supplier_price: "rawMaterials",
  warehouse: "rawMaterials",
  fx_rate: "formulation",
  crosswalk: "rawMaterials",
  bom: "productionEngineering",
  bom_line: "productionEngineering",
  lot: "rawMaterials",
  stock_balance: "rawMaterials",
  filling_target: "productionEngineering",
  pilot_batch_result: "productionEngineering",
  formula_release_decision: "productionEngineering",
  coa_result: "rawMaterials",
  // Same area as FormuLab's own finished-product specifications.
  product_release_spec: "rawMaterials",
};

export const isErpFeedEntity = (s: string): s is ErpFeedEntity => (ERP_FEED_ENTITIES as readonly string[]).includes(s);

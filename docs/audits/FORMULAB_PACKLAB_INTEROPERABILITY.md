# FormuLab ↔ PackLab interoperability

Audit only. Commits: FormuLab `dbe64bb`, PackLab `f8cf9ae1` (read-only). PackLab paths below are relative to the PackLab repository.

## 1. Bottom line

- **PackLab has no integration with FormuLab or the ERP and no business-data API.**
  - It is a Python/PySide6 Windows studio with a Qt-free core and an iPhone capture app.
  - It stores content-addressed JSON in local project folders.
  - Its only network endpoint is the iPhone scan-transfer receiver (`apps/windows-studio/src/packlab_studio/receiver.py:298-387`).
- **PackLab holds nothing that FormuLab needs urgently.** It has no chemical compatibility, food-contact/migration, stability, cost, BOM quantities, claims or artwork approval data. Its useful data for FormuLab is limited to:
  - packaging identity;
  - nominal volume and dimensions, all marked unverified;
  - immutable label artwork revisions.
- **PackLab needs nothing from FormuLab today.** It deliberately refuses to infer formulation (`formulation_inferred: False`, `component_visual_assignments.py:154,213`).
- **Recommendation: no direct FormuLab↔PackLab link.** Route packaging data through the ERP: PackLab → ERP → FormuLab. FormuLab should only store references to ERP packaging SKU/material codes, plus the PackLab packaging-SKU revision id when the ERP carries it. FormuLab must not build packaging engineering.

## 2. Item-by-item

| Item | PackLab today | FormuLab today | Needed by FormuLab? | Route |
|---|---|---|---|---|
| Product/packaging identifiers | `PackagingAsset.asset_id`, `PackagingSkuRevision.sku_id` (`packaging_asset.py:347-373`, `packaging_sku_library.py:150-163`); no GTIN or ERP code | packaging BOM `skuCode` (`packages/shared/src/schemas/costing.ts:128`) | Yes, as a reference | ERP sku is the join key; ERP stores the PackLab revision id |
| Packaging BOM | components CAP/TRIGGER/PUMP only, no quantities | local packaging BOM (0 records) — redundant | For costing and stability snapshots | ERP BOM type PACKAGING → FormuLab read-only |
| Packaging cost | absent | local component prices — redundant | For SKU cost | ERP only |
| Material compatibility (product vs package) | absent (only body/closure mechanical fit, `packaging_components.py:33-51`) | absent (compatibility engine covers ingredients only) | Yes, later | FormuLab rule set once ERP carries contact material; this is FormuLab's scientific domain |
| Product-contact materials | base material enum only; food-contact/barrier flags hard-coded false (`visual_material_library.py:131-139`) | none | Yes, for compatibility and stability | ERP material spec field, sourced from supplier declarations |
| Dimensions and capacity | nominal volume, height, diameter; capacity from mesh, litres only when METRIC_VERIFIED (`capacity_estimation.py:174-181`); real results still METRIC_UNVERIFIED | fill quantity on packaging BOM | Fill volume for net content and fill weight | ERP product (net content, fill) ← PackLab verified capacity |
| Stability-study packaging references | absent | frozen packaging snapshot from the local BOM (`schemas/stability.ts:81-86`) | Yes | Snapshot ERP packaging code + PackLab revision id instead of local BOM |
| Labels and claims | label zones and dielines (geometry only); no text | claims, label content blocks, consistency checks (`engine/labels.ts:344`) | FormuLab is the source of regulated label text | FormuLab → ERP → artwork owner |
| Approved artwork versions | immutable hash-identified artwork, no approval (`label_artwork.py:178-196`) | local artwork register — redundant | Reference only | ERP BrandAsset version (+ PackLab hash) |
| Packaging change impact | revision history, `skus_for_geometry` lookup (`packaging_sku_library.py:373`); no change workflow | none | Yes: a packaging change must reopen affected stability/claims | ERP change request referencing SKU → FormuLab flags formula versions whose stability snapshot used that packaging |

## 3. Data FormuLab could later give PackLab (via ERP)

PackLab computes no fill weight. If it ever needs one, the inputs are product density from the FormuLab material/finished-product spec plus PackLab verified capacity. This should be one numeric field on the ERP product, not a direct link.

## 4. Integration work (all small, all through ERP)

1. FormuLab: replace local packaging component/BOM editing with a read-only ERP packaging import keyed by ERP sku (backlog INT-07).
2. FormuLab: store the ERP packaging code and the PackLab revision id in stability packaging snapshots (backlog INT-08).
3. FormuLab: a packaging-change impact query listing the formula versions, stability studies and claims linked to a packaging code (backlog INT-09).
4. ERP (other repo): carry PackLab `packaging-sku` revision id and verified capacity on the product/packaging material.

No PackLab code change is required for FormuLab's needs.

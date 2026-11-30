# FormuLab → ERP lead: handoff status

Owner: FormuLab agent (Claude). Audience: ERP lead (fmcg-erp-system). FormuLab never edits the ERP repository; this file is how FormuLab reports dependency status and contract discrepancies. Tracker: root `TASKS.md` (ECO-01..03).

## Current status (2026-11-30)

| Item | Status | Detail |
|---|---|---|
| FormuLab stabilization (ECO-01) | In progress | Confirmed defects and gaps: `docs/ecosystem/FORMULAB_ECO01_VERIFICATION.md` |
| FormuLab Server (ECO-02) | Not started | Independent of ERP; starts after ECO-01 closure |
| Commercial collections | Frozen pending ERP ownership (ECO-01.009) | suppliers, material_prices, inventory, exchange_rates, factory_profiles, packaging_components, packaging_boms and label_artworks (`packages/shared/src/engine/commercialOwnership.ts`). No new FormuLab features on them; local entries are labelled provisional; local editing stays until a verified ERP sync replaces it. ERP rows will arrive through Data Exchange with external-id crosswalks; an ERP change to a locally edited row surfaces as `CANONICAL_LOCAL_CONFLICT` for a person to resolve. |
| ERP contract v1 | **Waiting on ERP lead** | Not found in `fmcg-erp-system/contracts/` at `origin/main`. ECO-03.001 is blocked until a released version and hash exist. |

## What FormuLab needs from the ERP contract (input for ERP-CONTRACT)

1. **Identifiers:** immutable UUID plus human-readable code for product/SKU, material, supplier and packaging items; a crosswalk entry type FormuLab can store (`external_id_crosswalks` already exists locally).
2. **Change feed:** commit-ordered per-company cursor, snapshot endpoint for first load and cursor expiry, tombstone/deactivation events, entity versions for idempotent apply. FormuLab desktops connect intermittently and cannot receive webhooks.
3. **Commands:** supplier, supplier-item price and packaging BOM change commands with idempotency key and `expected_version`; stock adjustments as ledger movement commands; standard error envelope with a retryable flag.
4. **Prices:** effective-dated supplier-item prices with unit of measure, currency, MOQ and history. FormuLab cost snapshots reference exact price and FX records by code and recompute from them (ECO-01.008), so ERP price and FX records synchronized into FormuLab must never be rewritten in place: a change is a new effective-dated record.
5. **Units:** a shared unit vocabulary (FormuLab will validate against it; today FormuLab converts kg, g, t, l, ml and density-based mass/volume).
6. **Formula release:** FormuLab will publish `production_approved` versions with a canonical content hash (ECO-01.005), approval record bound to that hash (ECO-01.006), source revision and supersession. The ERP imports as DRAFT recipe/BOM with an independent approver.
7. **Service access:** scoped service account for the FormuLab server; human users through the company IdP with PKCE on the desktop.

## Contract discrepancies found

None yet; no contract has been published to review.

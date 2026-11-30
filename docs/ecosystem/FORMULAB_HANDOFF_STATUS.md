# FormuLab → ERP lead: handoff status

Owner: FormuLab agent (Claude). Audience: ERP lead (fmcg-erp-system). FormuLab never edits the ERP repository; this file is how FormuLab reports dependency status and contract discrepancies. Tracker: root `TASKS.md` (ECO-01..03).

## Current status (2026-11-30)

| Item | Status | Detail |
|---|---|---|
| FormuLab stabilization (ECO-01) | In progress | Confirmed defects and gaps: `docs/ecosystem/FORMULAB_ECO01_VERIFICATION.md` |
| FormuLab Server (ECO-02) | Not started | Independent of ERP; starts after ECO-01 closure |
| Commercial collections | Frozen pending ERP ownership (ECO-01.009) | suppliers, material_prices, inventory, exchange_rates, factory_profiles, packaging_components, packaging_boms and label_artworks (`packages/shared/src/engine/commercialOwnership.ts`). No new FormuLab features on them; local entries are labelled provisional; local editing stays until a verified ERP sync replaces it. ERP rows will arrive through Data Exchange with external-id crosswalks; an ERP change to a locally edited row surfaces as `CANONICAL_LOCAL_CONFLICT` for a person to resolve. |
| ERP contract v1 | **Pinned (ECO-03.001)** | `povu-ecosystem` 1.0.0, `content_sha256` `9ad4385e56a0bfb5c493df0d4faa6b1be1aa299f1abe89e66662ebd54942dad6`, released in fmcg-erp-system `b77a43f` (2026-11-30). Hash reproduced independently from the 19 files under `contracts/v1/` with the `contracts/release.py` rule. |

## What FormuLab needs from the ERP contract (input for ERP-CONTRACT)

1. **Identifiers:** immutable UUID plus human-readable code for product/SKU, material, supplier and packaging items; a crosswalk entry type FormuLab can store (`external_id_crosswalks` already exists locally).
2. **Change feed:** commit-ordered per-company cursor, snapshot endpoint for first load and cursor expiry, tombstone/deactivation events, entity versions for idempotent apply. FormuLab desktops connect intermittently and cannot receive webhooks.
3. **Commands:** supplier, supplier-item price and packaging BOM change commands with idempotency key and `expected_version`; stock adjustments as ledger movement commands; standard error envelope with a retryable flag.
4. **Prices:** effective-dated supplier-item prices with unit of measure, currency, MOQ and history. FormuLab cost snapshots reference exact price and FX records by code and recompute from them (ECO-01.008), so ERP price and FX records synchronized into FormuLab must never be rewritten in place: a change is a new effective-dated record.
5. **Units:** a shared unit vocabulary (FormuLab will validate against it; today FormuLab converts kg, g, t, l, ml and density-based mass/volume).
6. **Formula release:** FormuLab will publish `production_approved` versions with a canonical content hash (ECO-01.005), approval record bound to that hash (ECO-01.006), source revision and supersession. The ERP imports as DRAFT recipe/BOM with an independent approver.
7. **Service access:** scoped service account for the FormuLab server; human users through the company IdP with PKCE on the desktop.

## Contract v1 pin (ECO-03.001)

| Field | Value |
|---|---|
| Contract | `povu-ecosystem` |
| Version | `1.0.0` |
| content_sha256 | `9ad4385e56a0bfb5c493df0d4faa6b1be1aa299f1abe89e66662ebd54942dad6` |
| Source | `Sekiph82/fmcg-erp-system` `contracts/RELEASE.json` at `b77a43f4c4966fd2343a209c55d7768d18666d16` |
| Verification | Recomputed by FormuLab (read-only, GitHub API): SHA-256 over every file under `contracts/v1/` in sorted path order, each as `<path>\n<sha256 of LF-normalised bytes>\n`; 19 files (schema, 12 valid and 6 invalid fixtures); result equals the pin. |
| Compatibility rule | 1.x adds optional fields or `$defs` only; anything breaking is 2.0.0. FormuLab accepts 1.x and refuses 2.x until re-pinned. |

The requests in the list above are covered by v1 (identifiers and crosswalk, change feed and snapshot, commands with idempotency key and `expected_version`, stock as ledger movements, append-only supplier prices, shared units, `formula_release`), except service access (item 7).

## Contract discrepancies and FormuLab adapter rules

1. **Approver identity (blocking for release export).** `approval_evidence.approver.user_id` must be a UUID from the shared identity provider. FormuLab approvers today are local accounts (`usr_…`). FormuLab cannot emit a conformant `formula_release` until ECO-03.002 (company IdP, PKCE) maps approvers to IdP UUIDs. ERP readiness gate E3 / task M57.S03.T003 is the dependency.
2. **Meaning of `content_sha256` on `formula_release` (needs ERP confirmation).** FormuLab will send its version content digest (`formulab.version-content.v1`, canonical JSON over formulation id, basis batch and lines with FormuLab material codes, lowercase hex, no prefix) in both `content_sha256` and `approval.content_sha256`. The ERP cannot recompute it from the release lines, because those carry ERP material references; it is an opaque, FormuLab-verifiable pin of the approved version. Please confirm that is the intended meaning, or state the payload the ERP expects the hash to cover.
3. **Lines.** A release is refused unless every line maps to an ERP material through an active crosswalk (never by name). Quantum-satis lines are resolved to a number; decimals are normalised to the contract pattern.
4. **Units.** On the wire FormuLab sends only the shared vocabulary: `ml`→`mL`, `l`→`L`, `piece`→`pcs`. FormuLab units outside it (`cl`, `dl`, `lb`, `oz`) are converted to `g`/`kg`/`mL`/`L` before sending, or the message is refused.
5. **Roles.** `actor.role` is free text; FormuLab sends its role names unchanged (for example `research_manager`).
6. **Service access.** Not in v1. The FormuLab server (ECO-02) is planned with this as a pending dependency.

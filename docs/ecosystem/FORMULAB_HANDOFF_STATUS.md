# FormuLab → ERP lead: handoff status

Owner: FormuLab agent (Claude). Audience: ERP lead (fmcg-erp-system). FormuLab never edits the ERP repository; this file is how FormuLab reports dependency status and contract discrepancies. Tracker: root `TASKS.md` (ECO-01..03).

## Current status (2026-11-30)

| Item | Status | Detail |
|---|---|---|
| FormuLab stabilization (ECO-01) | In progress | Confirmed defects and gaps: `docs/ecosystem/FORMULAB_ECO01_VERIFICATION.md` |
| FormuLab Server (ECO-02) | Not started | Independent of ERP; starts after ECO-01 closure |
| Commercial collections | Frozen pending ERP ownership (ECO-01.009) | suppliers, material_prices, inventory, exchange_rates, factory_profiles, packaging_components, packaging_boms and label_artworks (`packages/shared/src/engine/commercialOwnership.ts`). No new FormuLab features on them; local entries are labelled provisional; local editing stays until a verified ERP sync replaces it. ERP rows will arrive through Data Exchange with external-id crosswalks; an ERP change to a locally edited row surfaces as `CANONICAL_LOCAL_CONFLICT` for a person to resolve. |
| ERP contract v1 | **Pinned (ECO-03.019, 2026-12-16)** | `povu-ecosystem` 1.8.0, `content_sha256` `b730ae4c286458564ce699a0a0c54e675483cdec0f3dc3784a6bcf10efe452a2`, released in fmcg-erp-system `846fba0c`; previously 1.7.0 / `0f1767cf…edfef` (`4ce46fc7`), 1.6.0 / `45ffcb34…17bd4` (`2ce2e06b`), 1.2.1 / `f43902fe…bc3bc` (`7ab5d8b7`), 1.2.0 / `e031a588…efc3` (`7977e97`), 1.1.0 / `ad60eaa5…863c` (`8cdab7f`) and 1.0.0 / `9ad4385e…dad6` (`b77a43f`). Each hash reproduced independently with the `contracts/release.py` rule. |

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
| Version | `1.8.0` (current pin, ECO-03.019) |
| content_sha256 | `b730ae4c286458564ce699a0a0c54e675483cdec0f3dc3784a6bcf10efe452a2` |
| Source | `Sekiph82/fmcg-erp-system` `contracts/RELEASE.json` at `846fba0c` |
| Verification (1.8.0) | Recomputed by FormuLab from the git tree at `846fba0c` (read-only, no checkout): same rule as below; 44 files; result equals the pin. |
| Verification (1.7.0) | Recomputed by FormuLab from the git tree at `4ce46fc7` (read-only, no checkout): same rule as below; 43 files; result equals the pin. |
| Verification (1.6.0) | Recomputed by FormuLab from the git tree at `2ce2e06b` (read-only, no checkout): same rule as below; 34 files; result equals the pin. |
| Change 1.2.1 → 1.6.0 | All additive; no payload or digest FormuLab sends changes. 1.3.0: PackLab QC result and revision evidence commands, entity `packaging_qc_result`. 1.4.0/1.5.0: entity `product_barcode` (GS1 symbology, carton/pallet types). 1.6.0: feed and snapshot entities `bom`, `bom_line`, `lot`, `stock_balance`, `filling_target`, no costs. |
| FormuLab use of 1.6.0 | The FormuLab Server keeps `bom`, `bom_line`, `lot`, `stock_balance` and `filling_target` as read-only projections (`packages/shared/src/engine/erpProjections.ts`; `bom`, `bom_line`, `filling_target` readable under `productionEngineering`, `lot`, `stock_balance` under `rawMaterials`). `product_barcode` and `packaging_qc_result` are PackLab's and are counted as ignored. ECO-03.013: `inventory` is replaced by `stock_balance` and `packaging_boms` by `filling_target` (ECO-03.009 rule: records present, fresh error-free sync). Once verified, every desktop reader gets ERP stock (usable when not blocked and the lot is not quarantined; a lot not yet synchronized counts as not released) and one packaging BOM per active fill profile (lines per unit = `required_qty / base_qty`, optional lines not counted, no fill loss recorded because the ERP gives a tolerance, not a loss). Materials and packaging items link through active crosswalks only; the SKU falls back to the ERP product code. Records missing a quantity, unit, fill or resolvable line are skipped, never filled in. Local inventory and packaging BOM records are left untouched and their editing retires. |
| Change 1.7.0 → 1.8.0 (FormuLab use) | All additive. `stability_study_result_payload.supersedes_study_id` (optional): after the ERP recorded a study, a changed study (revised result, conclusion or shelf life) is sent as a correction under `<study id>.rN` naming the newest recorded send; a refused send goes again under the same ids; an unchanged study offers no send (`nextStabilitySend`, `sameStudyContent`, fixture `stability_study_result_payload__supersedes`). ERP refusals `unknown_study`, `invalid_supersedes`, `study_already_superseded` and the new error code `packaging_spec_not_approved` (PackLab only) are kept as refusals with their code and detail. Every 1.7.x payload stays valid. |
| Change 1.6.0 → 1.7.0 (FormuLab use) | All additive (ERP plan M59/M60). FormuLab (ECO-03.014..018, design `docs/ecosystem/FORMULAB_M59_DESIGN.md`): keeps the new feed entities `pilot_batch_result`, `formula_release_decision` (`productionEngineering`), `coa_result` and `product_release_spec` (`rawMaterials`, same area as FormuLab's finished-product specifications) as read-only projections; acknowledges every applied sequence with `POST /api/v1/sync/feed/ack` after each run (best effort: an ERP without it is reported, not an error; `410 cursor_expired` already re-snapshots); validates `stock_movement_payload.reason_code` / `reference` / `to_location_code` (lab movements LAB_SAMPLE, LAB_TRIAL, STABILITY are `stock.movement` out, from a named lot; LAB_TRIAL and STABILITY name the trial or study; TRANSFER names both bins) and the new command `formula_release.stability_result` against the contract fixtures. |
| 1.2.1 pin | `f43902fe5a61a8e2d93251eacbaf2ef2b3fe155091614d4261d1dbab406bc3bc` at `7ab5d8b7d202b4dca9622fe546e314f32cd26cdc`, verified as follows: |
| Verification | Recomputed by FormuLab (read-only, GitHub API): SHA-256 over every file under `contracts/v1/` in sorted path order, each as `<path>\n<sha256 of LF-normalised bytes>\n`; 28 files; result equals the pin. |
| Change in 1.2.1 | Packaging releases without artifacts only; `formula_release` unchanged. |
| 1.2.0 pin | `e031a588e6ec0ffa5c11a3a072502b736c49c2ea55693c1ce6219b9fe478efc3` at `7977e97` (27 files, reproduced). |
| Change in 1.2.0 | `formula_release` unchanged. Shared units gain `g/m2`, `kN/m`, `N` (not used by FormuLab formulas); `actor.user_id` stated as the IdP subject UUID (discrepancy 1); PackLab packaging messages; `artifact_upload_request` → `artifact_upload_grant`, available to FormuLab for evidence files. |
| 1.1.0 pin | `ad60eaa560a46a402b4176dcfe2f3d5f2eec3b6e26ec1769c651a189b6ef863c` at `8cdab7f` (20 files, reproduced); still valid. |
| Change in 1.1.0 | Optional `formula_release.source.version_content_sha256` (FormuLab request). When sent it is inside `source`, so it is part of the canonical `{product, source, basis, lines}` digest the ERP recomputes. FormuLab will send it on every release. |
| Previous pin | 1.0.0 / `9ad4385e56a0bfb5c493df0d4faa6b1be1aa299f1abe89e66662ebd54942dad6` at `b77a43f` (19 files, reproduced); still valid. |
| Compatibility rule | 1.x adds optional fields or `$defs` only; anything breaking is 2.0.0. FormuLab accepts 1.x and refuses 2.x until re-pinned. |

The requests in the list above are covered by v1 (identifiers and crosswalk, change feed and snapshot, commands with idempotency key and `expected_version`, stock as ledger movements, append-only supplier prices, shared units, `formula_release`), except service access (item 7).

## ERP endpoints reported available (2026-12-01, ERP lead)

Tested by the ERP against contract fixtures and a mock IdP only. Real acceptance needs the FormuLab server (ECO-02) and a real company IdP.

| Endpoint | Scope | ERP commit | Behaviour relevant to FormuLab |
|---|---|---|---|
| `POST /api/v1/ecosystem/formula-releases` | `formula_release.import` | `f2060c3f` | Validates against the contract; recomputes `content_sha256` over canonical `{product, source, basis, lines}` and answers 409 on mismatch; approver must be an IdP subject linked to an ERP user; product and materials matched only by UUID + code; idempotent by `release_id`; creates a DRAFT recipe `FL<version>` with its own independent ERP approval (the FormuLab approver is refused, step-up required); composition is field-level secret. |
| `POST /api/v1/ecosystem/artifacts/upload-requests` | `artifacts.write` | `9a11f587` | Returns `artifact_upload_grant`; the file is then PUT to the signed single-use URL. |
| Authentication | — | `3ab40b75` | FormuLab server: IdP client-credentials token, `azp` = registered ERP service account, audience `povu-erp-api`. Desktops: authorization code + PKCE, audience `povu-erp-api`, `X-Device-Id` on every request (device registered through `POST /api/v1/identity/devices`). |

Added 2026-12-01 (ERP `d9dbc926`, contract still 1.2.1; mock IdP and fixtures only):

| Endpoint | Scope | ERP commit | Behaviour relevant to FormuLab |
|---|---|---|---|
| `GET /api/v1/sync/feed?cursor=&limit=` → `change_feed_page`; `POST /api/v1/sync/snapshots` → `snapshot_manifest`; `GET /api/v1/sync/snapshots/{snapshot_id}/{entity}?page=` → `change_event` upserts (500 per page) | `feed.read` | `2056e8ab` | Entities: product, material, packaging_item, supplier, supplier_price, warehouse, fx_rate, crosswalk. First load from a snapshot, then follow `resume_cursor`. `410 cursor_expired` → take a new snapshot (superseded events pruned after 30 days; snapshots valid 60 minutes). Per-company sequence gapless in commit order; every record has `version`; tombstones on deactivation or delete. |
| `POST /api/v1/sync/commands` | `commands.write` | `21cafe64` | Same idempotency key + same command → stored result replayed; different command → `409 idempotency_conflict`; stale `expected_version` → `409 version_conflict` with the current version; re-authorised on receipt against the issuing person's linked ERP user. Price, BOM and crosswalk proposals → `pending_approval` until a different ERP person decides; unexpected errors → `rejected`, retryable. |
| `crosswalk.link` command | `commands.write` | `d9dbc926` | Payload is the contract `crosswalk`; the link appears in the feed only after an ERP staff decision; never name matching. |
| Token scopes | — | `b04b047c` | A token gets only the scopes it asks for (scope/scp ∪ roles ∩ account scopes); with Entra, send them as `roles`. |

FormuLab order is unchanged: ECO-01 closure, then the server (ECO-02), then company identity (ECO-03.002) and master-data sync (ECO-03.003), which can now be built against these endpoints.

## Contract discrepancies and FormuLab adapter rules

1. **Approver identity — confirmed by the ERP lead (2026-11-30).** `approval_evidence.approver.user_id` must be the company IdP subject UUID. There is no v1 workaround: the ERP refuses a release carrying a local `usr_…` id. A conformant export therefore waits on ERP gate E3 (M57.S03.T003: IdP, PKCE, service accounts), the FormuLab server (ECO-02) and the approver mapping (ECO-03.002). Until then FormuLab uses the contract fixtures as clearly labelled mocks for development only.
2. **Meaning of `formula_release.content_sha256` — resolved by the ERP lead (2026-11-30).** It is the SHA-256 (lowercase hex) of the canonical JSON (sorted keys, no whitespace, UTF-8) of the release's own `{product, source, basis, lines}` exactly as sent: after crosswalk mapping to ERP material references, decimal normalisation and unit mapping. The ERP recomputes it on receipt and refuses a mismatch, and `approval.content_sha256` carries the same value. FormuLab's `formulab.version-content.v1` digest stays the internal binding of the human approval. FormuLab's export will: refuse export when the version's stored digest no longer verifies or does not match its approval record; derive the release payload deterministically from that version; and log "release digest X produced from approved version digest Y" in its export record.
   **Request to ERP (contract v1.1, optional field):** add `source.version_content_sha256` so the ERP record links each release to the exact FormuLab version digest the person approved. Today `source` has `additionalProperties: false`, so this cannot be sent in v1. FormuLab does not need it to be conformant; it closes the evidence chain on the ERP side. **Accepted by the ERP lead (2026-11-30)** for contract v1.1.0 (additive; 1.0.0 payloads stay valid). Released in 1.1.0 (`8cdab7f`); FormuLab re-pinned and verified the hash.
3. **Lines.** A release is refused unless every line maps to an ERP material through an active crosswalk (never by name). Quantum-satis lines are resolved to a number; decimals are normalised to the contract pattern.
4. **Units.** On the wire FormuLab sends only the shared vocabulary: `ml`→`mL`, `l`→`L`, `piece`→`pcs`. FormuLab units outside it (`cl`, `dl`, `lb`, `oz`) are converted to `g`/`kg`/`mL`/`L` before sending, or the message is refused.
5. **Client version header (ERP request, 2026-12-03, ERP `47b2f3dd`).** Every FormuLab call to the ERP sends `X-Client-Version: formulab/<version>` (desktop and server alike). The ERP sync health screen (`/dashboard/security/ecosystem-sync`, ERP `cddc7f0c`) shows client versions, feed lag per service account and dead letters from it; ERP staff decide pending proposals there (proposer ≠ decider). FormuLab will message the ERP lead when ECO-03.003 is ready for a joint test (input to ERP S04.T001, the three-app acceptance gate).
6. **Roles.** `actor.role` is free text; FormuLab sends its role names unchanged (for example `research_manager`).
7. **Service access.** Not in v1. The FormuLab server (ECO-02) is planned with this as a pending dependency.
8. **Change feed `data` shape — resolved by the ERP lead (2026-12-03, ERP `47b2f3dd`).** `change_event.data` is the record's published ERP columns (migration `20261215_0106` SOURCES), not the contract `$defs` shapes. `supplier_price` therefore arrives as `id, supplier_id, material_id, unit_price, currency, uom, moq, pack_size, lead_time_days, priority, valid_from, valid_to, is_active`; the `change_feed_page` fixture showing the `supplier_price` shape is wrong and will be corrected on the ERP side. FormuLab stores `data` exactly as sent and maps the raw columns.
9. **Entities.** `packaging_item` is emitted for materials with `material_type = PACKAGING`; `crosswalk` is emitted from the crosswalk table (`id, entity, erp_id, erp_code, system, external_id, status, linked_at`, ERP migration `20261218_0109`). **Stock balances and BOMs are not in v1** (no feed entity, no sync read endpoint). FormuLab ECO-03.003 projects only what the feed has; the ERP lead will scope an ERP task if an acceptance step needs them.
10. **Company identity provider (2026-12-03).** ERP gate E3 is complete on the ERP side: the ERP is an OIDC client that accepts RS256/ES256 tokens from the configured company IdP with audience `povu-erp-api` and maps the token's client to a service account (company, scopes such as `feed.read`). What is missing is a real company IdP, which the owner provides; until then FormuLab builds and tests against a mock IdP that issues the same kind of tokens. Acceptance against the real IdP waits on the owner.
11. **FormuLab-owned chemical data and approval events — decided by the ERP lead (2026-12-03).** Contract v1 keeps the ERP as the only hub: the ERP will not pull a FormuLab feed in v1 (a FormuLab feed is a v2 candidate). Hazard and SDS data reach the ERP with the formula release: the approved SDS as `artifacts[]` kind `sds`; the approval in `formula_release.approval` (approver IdP subject, role, content digest). No separate approval command: revocation or supersession is a new release revision. If an ERP acceptance step needs a hazard summary inside the ERP before v2, the ERP lead scopes a contract minor bump; the fields it would need are GHS pictogram codes (GHS01–09), H- and P-statements, signal word (Danger/Warning/none), UN number, transport hazard class, packing group, flash point if relevant, SDS revision date and language, the deciding person and source evidence references. FormuLab already computes this summary from its approved reviews (`hazardSummary`, missing fields left out), synthetic data only.
12. **Pilot feedback, PackLab revisions and release revocation — decided by the ERP lead (2026-12-03).** Out of contract v1: PackLab's `packaging_spec_release` is not in the ERP feed (no service read path; the record links only to `packaging_item` and supplier, with no product/SKU or previous-revision field), and there is no feed entity or endpoint for pilot feedback or for the ERP staff's decision on an imported draft recipe. FormuLab therefore sees packaging changes only as `packaging_item` versions plus crosswalks, and people record pilot feedback and the ERP decision by hand on the release. Revoking a release without a replacement stays FormuLab-only. All three are v2 candidates; none is needed for the S04 three-app gate as scoped.
13. **ECO-03.011 rehearsal (2026-12-03, stand-in IdP).** Every leg passed against the ERP lead's gate stack. Evidence is in `FORMULAB_ECO03_REHEARSAL.md`.
   - **Legs:**
     - feed snapshot and incremental sync;
     - company sign-in from two workstations;
     - releases v1–v6 imported as DRAFT, with supersession and an SDS artifact on v6;
     - price proposals → `pending_approval` → ERP decision → `applied` / `rejected` back in FormuLab;
     - the new price version arriving in the feed.
   - **ERP-side findings, all fixed the same day:**
     - upload grant on a placeholder host;
     - signed upload PUT also demanding a bearer (`5c2f23ca`);
     - detergents seeded as `FOOD`;
     - buyer lacking `procurement.create` (relinked to `m52_procurement_officer`);
     - `/authorize` needing `login_hint` (now shows a chooser);
     - replay never returning the staff decision (`ebfdd7ee`).
   - **Gate closure still needs:**
     - the real company IdP;
     - PackLab PL-0503..0506;
     - GUI captures on the owner's signed-in desktop.

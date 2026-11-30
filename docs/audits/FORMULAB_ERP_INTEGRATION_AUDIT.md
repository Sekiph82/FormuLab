# FormuLab ↔ FMCG ERP integration audit

Audit only. Commits: FormuLab `dbe64bb`, fmcg-erp-system `9fd3abd` (read-only). Per-entity detail is in `FORMULAB_DATA_OWNERSHIP_MATRIX.csv` (24 entities). ERP paths below are relative to the fmcg-erp-system repository.

## 1. Bottom line

- **No integration exists in either direction.** FormuLab source has no reference to the ERP (its connector tests only use the generic names "Legacy ERP" / "Local ERP SQLite"). The ERP source has no reference to FormuLab; its coordination files even state that FormuLab must not be modified.
- **They share no database and no API.** FormuLab is a local Tauri desktop app with JSON collections under `data/master` and a local identity SQLite; it exposes no network API. The ERP is FastAPI + PostgreSQL behind `/api/v1` with cookie-JWT staff auth.
- **Integration readiness: LOW, but the building blocks exist on both sides.**
  - FormuLab: generic FILE / DATABASE (read-only) / REST connectors, an exact-tuple ID crosswalk, 45 Data Exchange templates, immutable versions, human-only approval statuses.
  - ERP: CSV bulk import (incl. recipes, recipe_items, materials, products), data-sync targets keyed by natural codes, read-only GraphQL, idempotency keys, a transactional outbox.
- **Main blockers:** no machine-to-machine auth for master data in the ERP (API keys stored but "not enabled", `backend/app/api/v1/endpoints/api_portal.py:1087`; PAT scopes only `crm.addin`, `mcp.read`, `mcp.write`, `backend/app/services/pat_service.py:23-25`); no business module emits outbox events; no shared identifiers; and no real factory data (POVU factory not operational).
- **FormuLab's independent desktop operation does not have to be compromised.** A file-first, pull-based integration keeps FormuLab fully offline-capable.

## 2. What each side has today

| Entity | FormuLab | ERP |
|---|---|---|
| Product / SKU | product families, finished products; packaging BOM `skuCode` (`packages/shared/src/schemas/costing.ts:128`) | `products.sku` unique, uom enum, `standard_cost` Numeric(14,4) + currency (`backend/app/models/master.py:101-141`) |
| Raw materials | code, INCI, CAS[], EC[], density, active matter, SDS evidence (`schemas/materials.ts:74-84`) | `materials.code`, type RAW/PACKAGING…, uom, `standard_cost` without currency, **no CAS/INCI** (`master.py:144-163`) |
| Suppliers | local list (0 records) | `suppliers.code`, qualification, risk (`master.py:68-98`) |
| Purchase prices | `material_prices` effective-dated (0 records) | PO/BPA prices only; **no item price-list table** (`procurement.py:122-714`) |
| Inventory | `InventoryRecord` lots; availability derivation (`engine/inventoryAvailability.ts:49`) | stock + lots with quarantine (`inventory.py:33-71`) |
| Currency / FX | `exchange_rates` (0 records); `findRate` (`engine/cost.ts:44`) | daily `rate_to_kes` Numeric(18,6), base KES (`finance.py:602-625`) |
| Manufacturing constraints / equipment | none | `minimum_run_qty`, ChangeoverMatrix, WorkCenter capacity, BOMConversionProfile density/fill/loss |
| Packaging | packaging components + BOM (0 records) | material type PACKAGING, BOM type PACKAGING, GS1 |
| Factory cost | `factoryCostProfileSchema` (0 records) | ProductCost monthly; **no overhead-rate profile entity** |
| Quality specs / methods | test definitions, lab methods, finished product specs | QCSpecification, QCPlan, QCTestMethod, approve endpoint |
| Formula / recipe / BOM | immutable formula versions, process parameters | Recipe (DRAFT/APPROVED), AdvancedBOM FORMULA type with RELEASED lifecycle |
| Lab / stability | trials, results, stability studies, DOE | production QC results, COA; **no stability model** |
| Regulatory | rules, dossiers, submissions (Kenya/EAC) | RegulatoryCertificate (KEBS, PPB…) with expiry alerts |
| Claims / labels | claims, claim reviews, label content, label reviews | BrandAsset LABEL/ARTWORK versions + approval stages R&D/Regulatory/Marketing/Print; **no claims model** |
| Pilot | status `pilot_candidate`/`pilot_approved` only | NPDPilotBatch outcome PASS/FAIL |
| Change / release | approval readiness, workflow gates, audit events | QualityChangeRequest, BOM release lifecycle, e-sign |

### Overlap that must be resolved

- **ERP AI formulation generator** (`backend/app/models/ai.py:101-123`, `backend/app/services/ai_service.py:391-442`, `backend/app/api/v1/endpoints/ai.py:336-409`) stores free-form LLM JSON with an `is_approved` flag. It is not linked to Material or BOM, uses a hard-coded mock fixture (`backend/app/services/ai_provider.py:181-248`) and has only a page-guard test. It duplicates FormuLab's core competence with far lower rigor. **Recommendation:** retire it or turn it into a read-only view of FormuLab release packages; its `approve` must never create a recipe.
- **FormuLab master-data collections** (suppliers, prices, inventory, FX, packaging BOM, factory cost profiles) duplicate ERP masters. All are empty in the owner data, so they should become read-only mirrors of ERP exports.

## 3. Entity summary (source of truth, direction, contract)

| Entity | Direction | Source of truth | FormuLab authority | Proposed contract (v1) | Shared identifier |
|---|---|---|---|---|---|
| Product / SKU | ERP→FL | ERP | read-only | ERP export file → FL Data Exchange | `products.sku` ↔ crosswalk |
| Raw materials | both, by field group | ERP commercial / FL chemistry | writes chemistry fields only | file both ways; new FL materials enter ERP as DRAFT | `materials.code` |
| Suppliers | ERP→FL | ERP | read-only | file | `suppliers.code` |
| Purchase prices | ERP→FL | ERP | read-only | file (ERP needs a current price view first) | material + supplier code |
| Inventory | ERP→FL | ERP | read-only, advisory | stock snapshot file | material code + lot |
| Currency / FX | ERP→FL | ERP | read-only | rate file | ISO code + date |
| Manufacturing constraints, equipment | ERP→FL | ERP | read-only | file | `work_center_id` |
| Packaging references | ERP→FL | ERP (+PackLab via ERP) | read-only | file | ERP sku + packaging code |
| Factory cost profile | ERP→FL | ERP | read-only | file (ERP entity missing) | company/factory id |
| Pilot results | ERP→FL | ERP | read as evidence | file | `batch_ref` ↔ versionId |
| Approved formulation version, recipe, BOM | FL→ERP | FormuLab (content) / ERP (production record) | publish only `production_approved` | signed release package → ERP import as DRAFT | versionId + SHA-256 |
| Cost snapshot | FL→ERP | FormuLab (estimate) | publish as reference | release package | snapshot code |
| Product spec, test requirements | FL→ERP at release | FormuLab → ERP after release | hand-over | release package → QCSpecification draft | `spec_code` + version |
| Lab results, stability evidence | FL→ERP (summary) | FormuLab | summary only | release package | versionId |
| Regulatory status / dossiers | both by reference | FL dossier, ERP certificate | own fields | status + cert cross-reference | dossierId ↔ `cert_ref` |
| Claims / approved label text | FL→ERP; artwork version back | FL text, ERP/PackLab artwork | own fields | release package; ERP artwork stage | ERP brand_asset id + version |
| Change approvals / release records | both | each side's own gate | own gate only | release record + ERP confirmation | release id = versionId + hash |

For every row, versioning, conflict resolution, error recovery and audit history are recorded in the CSV. Common rules:
- the ERP wins for master and commercial data;
- FormuLab wins for chemistry and scientific evidence;
- nothing is edited in place across systems — a new version is a new record;
- a blank value stays blank (see the `decimal.ts:70` note in the main audit).

## 4. Safety rule: no automatic production recipes

FormuLab already enforces that no automated writer can set `pilot_approved` or `production_approved`. This is checked in the shared schemas and again in Rust (`apps/desktop/src-tauri/src/formulations.rs:65`). Any integration must keep that guarantee across the boundary:

1. FormuLab exports only versions whose effective status is `production_approved` by a named human, with the approver, time and content hash in the package.
2. AI-generated, draft, reference-prior (supplier field formula) and unapproved versions are refused by the exporter, not filtered by the ERP.
3. The ERP imports the package as Recipe/BOM **DRAFT** (`backend/app/models/recipe.py`, `backend/app/models/bom.py:41-47`). An ERP user must approve and release it through the ERP's own lifecycle and approval rules.
4. The ERP AI formulation `approve` endpoint must never create or update a Recipe/BOM.
5. Re-sending the same package is a no-op: the idempotency key is versionId + hash.

## 5. Technical architecture audit (assignment §6)

| Topic | FormuLab | ERP | Assessment |
|---|---|---|---|
| Local-first vs central | Tauri desktop, data in project root (`data/master/*.json`, atomic write `masterdata.rs:563-569`), identity SQLite, JSONL provenance | Central PostgreSQL, multi-company RLS | Compatible if FormuLab pulls/pushes files or calls the ERP only when online |
| Offline operation | Full core offline; network only via allowlist (`network_admission.rs:134`) | Online service | Keep integration optional and asynchronous |
| API availability | None (Tauri IPC only) | REST `/api/v1`, runtime OpenAPI, read-only GraphQL | FormuLab acts as client only; it never serves |
| Import/export | 45 Data Exchange templates (CSV/XLSX), JSON version package (`exports.ts:60`), generic REST/DB/file connectors | CSV bulk import (no BOM/spec adapter), data-sync JSON/CSV/Parquet keyed by natural codes | File-first exchange is possible today with mapping work |
| AuthN/AuthZ | Local Argon2 accounts + RBAC (`auth.rs`, `role_policy.rs:103`) | Cookie JWT; TOTP for privileged; RLS by company | Separate identities; map approver names in release records |
| Service-to-service security | REST connector resolves credentials via OS keychain reference (`credential_store.rs:85`) | API keys not enforced; PAT works but no master-data/R&D scope; data-sync webhook bearer per sync | **Blocker for live API:** ERP needs a `formulab.read` / `formulab.publish` PAT scope or enforced API keys |
| Data ownership | see CSV | | Field-group ownership for materials |
| Schema compatibility | decimal strings; percent/quantity 4 dp, unit price 6 dp (`decimal.ts:29`); units mg/g/kg/ml/L | Numeric(14,4) quantities, `concentration_pct` Numeric(6,3), UOM enum on masters, free-text units on recipe lines | Percent precision loss 4→3 dp on ERP BOM lines; units must be mapped explicitly |
| Currency | KES/USD/EUR/GBP/TZS/UGX, money 2 dp | base KES, rates Numeric(18,6) | Compatible |
| Versioned contracts | record `schemaVersion: "1.0"`, Data Exchange schema versions | event definition versions | No shared contract exists; define `formulab.erp.v1` / `formulab.release.v1` JSON schemas in FormuLab |
| Idempotency | unchanged re-imports report `unchanged` | `Idempotency-Key` on inventory/finance/stock import | Use versionId + hash as key |
| Retry | `restApiConnector.ts:89` (retryable 408/429/5xx) | `core/retry.py`, webhook dispatcher, dead letters | Adequate for pull; file path needs no retry |
| Data conflicts | crosswalk conflicts, Data Exchange preview | data-sync conflict/proposal tables | Field-level ownership avoids most conflicts |
| Confidential formulation protection | formulas local; draft watermark on exports (`exports.ts:55`); no at-rest encryption | multi-tenant DB | Send only released recipes; never drafts, AI candidates, supplier reference formulas or literature |
| Approval gates | human-only statuses (Rust + shared) | Recipe/BOM approval, e-sign | Two independent gates, no automatic crossing |
| Backup / recovery | verified zip backups (`backup.rs:1068`, `:559`) | not audited | Release packages should be archived on both sides |
| Contract tests | none | none | Add golden-file contract tests in FormuLab for both exchange schemas |

## 6. Recommended architecture

Simplest reliable path, in order:

1. **Phase A — file exchange, no network.** The ERP exports master snapshots (materials, suppliers, prices, FX, stock, SKUs, packaging BOMs, cost profile). FormuLab imports them through the existing Data Exchange pipeline into read-only mirror collections via crosswalks. FormuLab exports signed release packages; the ERP imports them as DRAFT recipes/BOMs/specs through bulk import (the ERP needs BOM and spec adapters).
2. **Phase B — authenticated pull.** Once the ERP adds a scoped machine token, FormuLab's existing REST connector pulls the same snapshots. The token is stored in the OS keychain.
3. **Phase C — optional events.** After the ERP wires `stage_event` into business modules, FormuLab can poll for change notifications. Not needed for v1.

The ERP stays central for masters, production and finance. FormuLab stays the specialist and system of record for chemistry, evidence, lab, stability, regulatory dossiers, claims text and formula versions.

## 7. Blockers

| Type | Blocker |
|---|---|
| Development-ready (FormuLab) | exchange JSON schemas; ERP-snapshot mapping profiles; read-only mirror mode for duplicated collections; release-package exporter with refusal rules; contract tests |
| Development-ready (ERP, other repo) | machine auth scope; BOM/spec bulk-import adapters; current price view; factory cost profile entity; CAS/INCI or FormuLab reference on Material; retire/limit the AI formulation generator |
| Owner decisions | Who is the named approver for production release; whether ERP e-sign is the legal signature; field ownership for materials |
| External / physical | No operational factory: no real SKUs, prices, stock, equipment, pilot batches or lab results exist yet. No integration success can be demonstrated on real data until they do. |

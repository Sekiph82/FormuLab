# POVU 590-capability audit — FormuLab

Audit only. No application code, `TASKS.md` or owner data was changed. Date: 2026-11-30.

## 1. Scope and audited commits

| Repository | Commit audited | How it was read |
|---|---|---|
| FormuLab (`main`) | `dbe64bbea26de8bcfd78d3e4a1256d417cdbd58d` | local checkout, fast-forwarded from `82d8894` with `git pull --ff-only` (one commit: the 590 inventory) |
| fmcg-erp-system | `9fd3abd6bfc641fe49742a9fba3b27a6dfb84e54` | local checkout, read-only (owner's uncommitted changes left untouched) |
| PackLab | `f8cf9ae1edcbee9c5ec832b01f3b40d2e2f38aa6` | local checkout, read-only |
| POVU-Brand-Vault | `2e910f6` | glance only (brand assets; it excludes FormuLab as a consumer) |

- Inventory: `docs/POVU_SOFTWARE_CAPABILITIES_590.md` (present in FormuLab at the audited commit; identical copies were added to fmcg-erp-system and PackLab the same day).
- FormuLab's own pre-existing working-tree state was preserved: `formulas/index.json` (modified), `project-control/codex/owner-answers.jsonl` and `reports/` (untracked) were not touched or committed.
- No GitHub Actions were triggered. Nothing was pushed to the ERP, PackLab or Brand-Vault repositories.
- Owner data under `data/` is confidential; only record counts are reported.

Governance read: `CLAUDE.md`, `AGENTS.md`, `TASKS.md` (219/219 tasks complete, current task None), `tasks.v01.md` (V01 history). There is no open FormuLab task, so every gap below is either a new gap or integration work; none is already planned in `TASKS.md`.

## 2. Status and ownership definitions

| Status | Meaning in this audit |
|---|---|
| IMPLEMENTED_VERIFIED | Production code path + UI route + automated tests that were **executed and passed in this audit** |
| IMPLEMENTED_UNVERIFIED | Production code exists, but its tests are Rust-only and were not re-run in this audit (see §6) |
| PARTIAL | Real code covers part of the capability; named gaps remain |
| PLANNED_ONLY | Only documents/tasks, no code (none found) |
| MISSING | Inside FormuLab's proper scope, no implementation |
| EXTERNAL_ONLY | FormuLab needs to exchange data with it, but another POVU system (ERP or PackLab) owns the capability; FormuLab must integrate, not build |
| NOT_APPLICABLE | Outside FormuLab's specialist scope (finance, HR, marketing, warehouse, distribution, etc.) — never MISSING |
| UNKNOWN | Not assessable (none) |

`formulab_should_own`: `YES` (FormuLab owns), `SHARED` (FormuLab owns a defined slice), `LOCAL_ONLY` (local enabler for the desktop app itself, e.g. accounts, backup), `NO` (another system owns), `NO_REDUNDANT` (another system should own it but FormuLab currently duplicates it).

Maturity score 0-10 is given only where FormuLab has code: 0 = absent, 3 = fragment, 5 = usable core with clear gaps, 7 = complete for current scope with tests, 9-10 = complete, tested and proven on real data. No capability scored 10 because no real factory/lab data exists yet.

## 3. Exact status totals (all 590 IDs, each exactly once)

| Status | Count |
|---|---|
| IMPLEMENTED_VERIFIED | 19 |
| IMPLEMENTED_UNVERIFIED | 3 |
| PARTIAL | 25 |
| PLANNED_ONLY | 0 |
| MISSING | 2 |
| EXTERNAL_ONLY | 17 |
| NOT_APPLICABLE | 524 |
| UNKNOWN | 0 |
| **Total** | **590** |

### Coverage figures

1. **FormuLab coverage of the complete 590 enterprise inventory:** 3.7% strictly implemented (22 of 590 IMPLEMENTED_*); 5.8% if PARTIAL counts as half; 8.0% with any code at all. This number is expected to be low: FormuLab is a specialist application and 524 IDs are outside its scope.
2. **FormuLab implementation coverage of its own applicable specialist scope** (denominator = 44 IDs with should-own YES/SHARED/LOCAL_ONLY, **not 590**): **50.0%** strictly implemented (22 of 44); **72.7%** with PARTIAL as half; mean maturity **5.5/10**. Scope breakdown: IMPLEMENTED_VERIFIED 19, IMPLEMENTED_UNVERIFIED 3, PARTIAL 20, MISSING 2.

The 17 EXTERNAL_ONLY and 5 NO_REDUNDANT IDs are integration work, not specialist scope, and are excluded from the denominator.

## 4. Status by domain

| Domain | IDs | IMPLEMENTED_VERIFIED | IMPLEMENTED_UNVERIFIED | PARTIAL | PLANNED_ONLY | MISSING | EXTERNAL_ONLY | NOT_APPLICABLE | UNKNOWN |
|---|---|---|---|---|---|---|---|---|---|
| Kurumsal yönetim (Corporate management) | 001-020 | 1 | 0 | 2 | 0 | 0 | 1 | 16 | 0 |
| Üretim (Production) | 021-050 | 0 | 0 | 0 | 0 | 0 | 5 | 25 | 0 |
| Ar-Ge (R&D) | 051-075 | 13 | 0 | 9 | 0 | 1 | 2 | 0 | 0 |
| Ambalaj (Packaging) | 076-095 | 1 | 0 | 4 | 0 | 0 | 1 | 14 | 0 |
| Kalite (Quality) | 096-115 | 0 | 0 | 3 | 0 | 0 | 6 | 11 | 0 |
| Bakım (Maintenance) | 116-130 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| Tedarik (Supply) | 131-150 | 0 | 0 | 2 | 0 | 0 | 0 | 18 | 0 |
| Depo (Warehouse) | 151-170 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Dağıtım (Distribution) | 171-195 | 0 | 0 | 0 | 0 | 0 | 0 | 25 | 0 |
| Lojistik (Logistics) | 196-215 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Saha satış (Field sales) | 216-240 | 0 | 0 | 0 | 0 | 0 | 0 | 25 | 0 |
| CRM (CRM) | 241-260 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Dijital marketing (Digital marketing) | 261-295 | 0 | 0 | 0 | 0 | 0 | 0 | 35 | 0 |
| Sosyal medya (Social media) | 296-315 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Marka (Brand) | 316-335 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Trade marketing (Trade marketing) | 336-355 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| E-ticaret (E-commerce) | 356-375 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| CONNECT (CONNECT) | 376-390 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| Sadakat (Loyalty) | 391-410 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Pazar araştırması (Market research) | 411-430 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Finans (Finance) | 431-460 | 0 | 0 | 0 | 0 | 0 | 0 | 30 | 0 |
| İK (HR) | 461-480 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| EHS (EHS) | 481-500 | 0 | 0 | 0 | 0 | 0 | 0 | 20 | 0 |
| Enerji (Energy) | 501-515 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |
| Hukuk (Legal) | 516-530 | 0 | 0 | 3 | 0 | 0 | 1 | 11 | 0 |
| IT (IT) | 531-550 | 2 | 3 | 2 | 0 | 1 | 1 | 11 | 0 |
| AI ve analitik (AI and analytics) | 551-575 | 2 | 0 | 0 | 0 | 0 | 0 | 23 | 0 |
| Tesis (Facilities) | 576-590 | 0 | 0 | 0 | 0 | 0 | 0 | 15 | 0 |


## 5. Deep FormuLab capability audit (assignment §3)

"Genuine" means production code reachable from a UI route, persisted, and tested. Documentation-only statements were not counted.

| Area | Verdict | Evidence (file:line) | What is real vs. not |
|---|---|---|---|
| Chemical databases and material master | Genuine | `packages/shared/src/schemas/materials.ts:74-84`, `apps/desktop/src-tauri/src/masterdata.rs:1-60`, `apps/desktop/src/app/routes/MaterialsPage.tsx` | Code/INCI/CAS[]/EC[]/density/active matter; 10,872 local material records, mostly unverified candidates. No live PubChem/ECHA/CosIng lookup. |
| Scientific literature discovery | Genuine (open access) | `runtime/pipeline/literature_cache.py:463,484`; `runtime/pipeline/fulltext.py:99` | Default sources OpenAlex, OpenAIRE, Europe PMC, Crossref, DOAJ (Semantic Scholar and arXiv also ranked, `:542-543`); Unpaywall OA backfill (`:321`). |
| Open-access and licensed full text | OA genuine; licensed **absent** | `literature_cache.py:266` (`_download_fulltext`), `:321` | See §5.1. |
| Patent research | Fragment | `runtime/skills/core/formulation-discovery/discover.py:134,149` | Only Europe PMC records tagged PAT; no patent office API, claims or legal status. |
| Evidence extraction | Genuine | `runtime/pipeline/evidence.py`; `runtime/pipeline/canonical_paper.py`; SDS section extractors `packages/shared/src/engine/supplierSdsSection*.ts` | Evidence carries source, DOI, page; SDS facts stay unreviewed candidates. |
| AI-assisted formulation discovery | Genuine, advisory | `apps/desktop/src-tauri/src/formulation_v2.rs:331`; `runtime/pipeline/pipeline.py`; `reference_formulation_prior_adapter.py` | 5,634 local reference formulations feed advisory priors; results are candidates only. |
| Formula builder | Genuine | `packages/shared/src/engine/formula.ts:60`; `apps/desktop/src/components/formula/FormulaBuilder.tsx` | Decimal arithmetic (`decimal.ts:29` precision policy). |
| Formulation version control | Genuine | `packages/shared/src/engine/versioning.ts:48`; `apps/desktop/src-tauri/src/formulations.rs:148` | Immutable saved versions, compare view. |
| Cost optimization | Genuine engine, no real inputs | `packages/shared/src/engine/cost.ts:240`; `runtime/formulation/advanced_optimizer.py:480` | 0 prices, 0 FX rates, 0 factory profiles in owner data, so real costs resolve to unknown. |
| Advanced constraint optimization | Genuine | `runtime/formulation/advanced_optimizer.py` (PuLP LP); `OptimizationPage.tsx`; `docs/SOFT_CONSTRAINTS.md` | Hard/soft constraints, scenarios, infeasibility analysis. |
| Raw material substitution | Genuine | `packages/shared/src/engine/substitution.ts:144`; `systemSubstitution.ts:81`; `SubstitutionPanel.tsx` | Single-material and system substitution. |
| Chemical compatibility | Genuine, curated | `packages/shared/src/engine/compatibility.ts:67`; `catalog/compatibilityRules.ts` | No product-packaging compatibility. |
| Safety and hazard classification | Genuine screening; no GHS mixture classification | `packages/shared/src/engine/safety.ts:53,132`; `catalog/safetyRules.ts:101` | Rule screening + human resolution; no additivity/concentration-limit calculation. |
| SDS and GHS workflows | Inbound genuine; authoring absent | `apps/desktop/src-tauri/src/supplier_document_store.rs:42`; `supplierSdsSection2HazardExtraction.ts:156` | Supplier SDS acquisition, hash store, section 1-15 extraction and review. No finished-product SDS. |
| Laboratory notebooks | Partial | `apps/desktop/src-tauri/src/jupyter.rs:205`; `NotebooksPage.tsx` | Jupyter + local git + provenance; not a regulated ELN. |
| Laboratory trials | Genuine | `packages/shared/src/engine/laboratory.ts:53,101,120`; `TrialsPanel.tsx` | 0 trials in owner data. |
| LIMS capabilities | Partial (R&D lab) | `laboratoryStandards.ts:32`; `masterdata.rs:207` | Test definitions/methods/results, instrument CSV import; no sample login/worklists/calibration. |
| Stability studies | Genuine | `packages/shared/src/engine/stability.ts:47,92`; `StabilityPage.tsx` | 0 studies in owner data. |
| Sample tracking | Partial | `schemas/stability.ts`; `StabilityPanel.tsx:320` | Stability samples only. |
| Test definitions and results | Genuine | `TestDefinitionsPanel.tsx`; `masterdata.rs:207` (append-only results) | 28 definitions, 1 result in owner data. |
| Design of experiments | Genuine | `doeDesign.ts:104`; `doeAnalysis.ts:96` | F/t-test p-values implemented in code. |
| Product efficacy testing | Partial | FVL-06 measured responses; `claims.ts:98` | No protocol library. |
| Product specifications | Genuine | `masterdata.rs:70,380` | Append-only finished product specs; no ERP export. |
| Pilot production | Status gate only | `formulaStatusTransitions.json`; `formulations.rs:65` | No pilot batch record. |
| Industrial scale-up | Fragment | `versioning.ts:63`; `runtime/pipeline/manufacturing.py:325` | Linear batch scaling only. |
| Regulatory rules | Genuine, content unverified | `regulatoryRules.ts:93`; `catalog/regulatoryRules.ts:72` | 18 rules in owner data; human verification required. |
| Kenya and EAC regulatory dossiers | Genuine workflow | `regulatoryDossier.ts:70`; `regulatoryDossierApproval.ts:106`; `catalog/kenya.ts` | 0 dossiers in owner data; KEBS standards not licensed. |
| Product claims | Genuine | `claims.ts:98`; `ClaimsLabelsPanel.tsx` | 0 claims in owner data. |
| Label and artwork compliance | Content genuine; artwork redundant | `labels.ts:344`; `claimsLabelApproval.ts:112` | Local artwork register duplicates ERP/PackLab. |
| Human approval and production release gates | Genuine, enforced twice | `formulations.rs:65` (Rust) + shared `HUMAN_ONLY_STATUSES`; `approvalReadiness.ts:156`; `workflow_gates.rs:453` | AI/import/system actors cannot set `pilot_approved`/`production_approved`. No ERP release handshake. |
| Data import/export | Genuine | `dataExchangeRegistry.ts`; `fileConnector.ts:176`; `databaseConnector.ts:302`; `restApiConnector.ts:124`; `exports.ts:60` | 45 templates (CSV/XLSX), read-only DB connector, REST pull; no outbound publish. |
| Research provenance | Genuine | `apps/desktop/src-tauri/src/provenance.rs:479`; `runtime/pipeline/provenance.py`; `laboratoryLineage.ts:63` | JSONL provenance, lineage. |
| Security and local data protection | Genuine with gaps | `auth.rs:358` (Argon2), `authz.rs:59`, `role_policy.rs:103`, `credential_store.rs:85`, `network_admission.rs:134`, `backup.rs:1068` | No MFA; `data/master` JSON is not encrypted at rest (relies on OS disk encryption). |

### 5.1 Elsevier / ScienceDirect entitlement

- Source search for `elsevier` / `sciencedirect` in application code, runtime and configuration: **0 hits** (the only hit is a DOI citation inside an owner formula markdown file).
- The literature pipeline downloads only open-access full text (Europe PMC JATS, OA PDFs located via OpenAlex/Unpaywall).
- There is no Elsevier API key slot, no institutional token, no TDM terms handling.
- **Conclusion: there is no working licensed full-text integration.** Licensed articles can only be used if the owner imports PDFs they are entitled to manually. Status recorded under ID 055 as a missing requirement, not as a live integration.

### 5.2 Redundant development (FormuLab duplicates ERP/PackLab)

| ID / data | FormuLab code | Should be owned by |
|---|---|---|
| 084 Packaging Cost Calculator | `schemas/costing.ts:86,124`, `PackagingBomEditor.tsx` | ERP (packaging BOM, cost) |
| 088 Artwork Management | `label_artworks` collection | ERP BrandAsset + PackLab artwork revisions |
| 093 Packaging Material Database | `packaging_components` | PackLab (+ ERP material type PACKAGING) |
| 140 Raw Material Price Intelligence | `material_prices` | ERP purchasing |
| 145 Landed Cost Calculator | `cost.ts:107`, factory freight/duty % | ERP import costing |
| (data) suppliers, inventory, exchange rates, factory cost profiles | `masterdata.rs` collections | ERP |

All of these collections are empty in the owner's data today, so stopping further development costs nothing and avoids two sources of truth. The engines that consume them (cost, optimizer, availability) stay in FormuLab.

### 5.3 Data-integrity observation

`packages/shared/src/engine/decimal.ts:70` — `dec()` returns ZERO for blank input; `:78` has the blank-safe variant returning `undefined`. Any future ERP import must use the blank-safe path so that a missing ERP price stays unknown, never zero (project rule "missing stays missing").

## 6. Runtime and test evidence gathered in this audit

| Check | Result |
|---|---|
| `pnpm --filter @formulab/shared test` (vitest) | **184 files, 2,731 tests passed** |
| `python -m pytest runtime/pipeline runtime/formulation` | **490 passed, 17 skipped** |
| `pnpm --filter @formulab/desktop test` (vitest, React UI components/pages) | **205 files, 1,971 tests passed** |
| Rust `cargo test --release` | **Not run**: a release test build would add large build output on a low-disk laptop; 426 `#[test]` functions exist in `apps/desktop/src-tauri/src`. Last full regression recorded in `TASKS.md` REF-01.011. Capabilities that depend only on Rust tests are IMPLEMENTED_UNVERIFIED. |
| Web UI check (Vite dev server, browser) | App renders the sign-in gate; deep link `/regulatory` is also gated. Pages beyond sign-in were not exercised because signing in needs a password (not entered by policy) and Tauri IPC is absent in a browser. |
| Native `formulab.exe` (release, built 2026-11-17) | Not launched: sign-in requires a password and the app writes to AppData outside the FormuLab folder. Historical native evidence: `docs/TAURI_LIVE_VERIFICATION.md`, `docs/screenshots/`. |
| Owner data (counts only) | materials 10,872; reference formulations 5,634; AI reviews 119,488; regulatory rules 18; safety rules 16; test definitions 28; test results 1; suppliers, prices, FX rates, packaging BOMs, factory profiles, trials, stability studies, dossiers, claims, labels, DOE studies: 0. |

No live ERP or PackLab integration was claimed: none exists, and no fixture was treated as live.

## 7. FormuLab-relevant capabilities (all IDs not NOT_APPLICABLE)

Full per-ID fields (UI, database/API, tests, task references, blockers) are in `POVU_590_FORMULAB_MATRIX.csv` / `.json`.

| ID | Capability | Status | Should own | Responsible | Score | Key evidence | Missing | Action | Cx |
|---|---|---|---|---|---|---|---|---|---|
| 002 | MDM | EXTERNAL_ONLY | NO | fmcg-erp-system | - | packages/shared/src/schemas/materials.ts:74-84 (local material code/INCI/CAS/EC); packages/shared/src/engine/crosswalk.ts:21 (resolveCrosswalk exact-tuple mapping) | No ERP master-data subscription or mapping of ERP material/supplier/product codes to FormuLab codes; ERP Material has no CAS/INCI fields. | Treat ERP as master for codes, names, suppliers, prices, stock; FormuLab keeps chemistry (CAS/INCI/EC/SDS) and maps codes via external_id_crosswalks. | M |
| 009 | Document Management | PARTIAL | LOCAL_ONLY | fmcg-erp-system (enterprise DMS) + FormuLab (technical evidence) | 6 | apps/desktop/src-tauri/src/supplier_document_store.rs:42 (SHA-256 verified immutable PDF store); apps/desktop/src-tauri/src/attachments.rs:76 (copy_attachment_into_project) | No link to ERP Document register (document_no/lineage/version) for released specs/dossiers; no retention/legal-hold policy locally. | Keep local immutable evidence; publish released documents to ERP DMS by reference + SHA-256, never by copy of confidential formulas. | M |
| 010 | Digital Approval | IMPLEMENTED_VERIFIED | SHARED | FormuLab (scientific/regulatory approvals) + fmcg-erp-system (enterprise approvals) | 8 | packages/shared/src/engine/approvalReadiness.ts:156; packages/shared/src/engine/lifecycle.ts:64; apps/desktop/src-tauri/src/formulations.rs:65 (HUMAN_ONLY_STATUSES pilot_approved/production_approved); apps/desktop/src-ta | ERP approval module enum has no recipe/BOM/spec type; no cross-system release handshake. | Keep in FormuLab; add a signed release record export consumed by ERP recipe/BOM approval. | M |
| 011 | Electronic Signature | PARTIAL | SHARED | FormuLab + fmcg-erp-system (esign) | 3 | apps/desktop/src-tauri/src/authz.rs:59 (authorize -> trusted actor from session, never caller-claimed); apps/desktop/src-tauri/src/auth.rs (Argon2 password login) | No signature manifestation (meaning/reason), no re-authentication at signing, no signed payload hash; ERP has esign SignatureRecord (backend/app/models/esign.py:29-125). | Decide: add local re-auth + payload-hash signature to approvals, or delegate legally binding signature to ERP e-sign at release. | L |
| 028 | BOM Management | EXTERNAL_ONLY | NO | fmcg-erp-system | - | packages/shared/src/engine/exports.ts:60 (versionToJsonPackage), :98 (versionLinesToCsv); formula_bom template in packages/shared/src/engine/dataExchangeRegistry.ts | No FormuLab->ERP BOM publish contract; ERP bulk import has no BOM adapter. | Integration only: publish approved formula version as an ERP FORMULA BOM draft that ERP users must approve/release. | L |
| 029 | Recipe Management | EXTERNAL_ONLY | NO | fmcg-erp-system | - | packages/shared/src/engine/exports.ts:60; apps/desktop/src/components/formula/ProcessParametersPanel.tsx | No recipe export mapped to ERP recipe CSV/data-sync; units free-text on ERP recipe lines. | Integration only: generate ERP recipe import file from production_approved versions; ERP keeps DRAFT until an ERP user approves. | M |
| 030 | Mixing Management | EXTERNAL_ONLY | NO | fmcg-erp-system | - | runtime/pipeline/manufacturing.py:325; apps/desktop/src/components/formula/ProcessParametersPanel.tsx | Mixing execution belongs to MES/ERP; FormuLab only supplies process parameters. | Integration only: include process parameters in the recipe publish payload. | S |
| 037 | Production Traceability | EXTERNAL_ONLY | NO | fmcg-erp-system | - | packages/shared/src/engine/versioning.ts:48 (immutable version identity) | ERP production orders cannot reference a FormuLab formula version id yet. | Carry FormuLab formulationId+versionId+content hash on the ERP recipe so batches trace to an exact formula version. | S |
| 050 | Production Costing | EXTERNAL_ONLY | NO | fmcg-erp-system | - | packages/shared/src/schemas/costing.ts:261 (costSnapshotSchema), :155 (factoryCostProfileSchema) | Production costing is ERP's (ProductCost, production_costing endpoints); FormuLab's formula cost snapshot is an R&D estimate. | Integration: import ERP factory cost profile; export formula cost snapshots as estimates, never as ERP standard cost. | M |
| 051 | Formulation Management | IMPLEMENTED_VERIFIED | YES | FormuLab | 8 | packages/shared/src/engine/formula.ts:60 (computeTotals, decimal.js); apps/desktop/src-tauri/src/formulations.rs:123 (save_formulation) | No ERP product/SKU reference on a formulation. | Keep; add optional ERP SKU/NPD reference via crosswalk. | S |
| 052 | Chemical Database | IMPLEMENTED_VERIFIED | YES | FormuLab | 7 | packages/shared/src/schemas/materials.ts:74-84; packages/shared/src/schemas/canonicalChemical.ts; packages/shared/src/schemas/chemicalIdentifiers.ts; apps/desktop/src-tauri/src/masterdata.rs (JSON collections under data/ | No live public registry lookup (PubChem/ECHA/CosIng: 0 source hits); identity verification is manual. | Keep; optionally add read-only PubChem/CosIng identifier validation. | M |
| 053 | Raw Material Intelligence | IMPLEMENTED_VERIFIED | YES | FormuLab | 7 | packages/shared/src/engine/supplierProviderRegistry.ts:12; supplier adapters packages/shared/src/engine/(basfDocumentCenter\|dow\|croda\|clariant\|evonik\|archroma)SupplierAdapter.ts; packages/shared/src/engine/supplierSdsSec | Supplier commercial data (price, MOQ, lead time) is not linked to ERP purchasing. | Keep technical intelligence in FormuLab; take commercial terms from ERP. | S |
| 054 | AI Formulation Assistant | IMPLEMENTED_VERIFIED | YES | FormuLab | 7 | apps/desktop/src-tauri/src/formulation_v2.rs:331 (generate_formulation); runtime/pipeline/pipeline.py; runtime/pipeline/reference_formulation_prior_adapter.py; runtime/pipeline/scientific_formulation.py | Outputs are advisory candidates; LLM provider optional; no measured validation yet (0 laboratory trials in owner data). | Keep; generated formulas must stay below pilot_approved (enforced at apps/desktop/src-tauri/src/formulations.rs:65). | S |
| 055 | Scientific Literature Analyzer | IMPLEMENTED_VERIFIED | YES | FormuLab | 7 | runtime/pipeline/literature_cache.py:463 (gather; sources openalex, openaire, europepmc, crossref, doaj at :484), :321 (Unpaywall OA backfill); runtime/pipeline/fulltext.py:99 (JATS to markdown); runtime/pipeline/canonic | Open-access only. No licensed full-text integration: 0 source hits for Elsevier/ScienceDirect/Wiley/Springer APIs; no entitlement configuration. | Keep OA pipeline; add licensed full text only after the owner confirms an entitlement (manual PDF import works today). | M |
| 056 | Patent Intelligence | PARTIAL | YES | FormuLab | 2 | runtime/skills/core/formulation-discovery/discover.py:134,149 (Europe PMC incl. PAT records); packages/shared/src/schemas/formulation.ts:28 ('patent_example' evidence type) | No patent office search (EPO OPS, USPTO, Lens), no claim parsing, no legal status/expiry or freedom-to-operate tracking. | Add an open patent search adapter (EPO OPS or Lens) feeding the evidence matrix as 'patent' evidence; never as legal advice. | L |
| 057 | Formula Cost Optimizer | IMPLEMENTED_VERIFIED | YES | FormuLab | 8 | packages/shared/src/engine/cost.ts:240 (costFormula), :107 (landedUnitCost), :44 (findRate); runtime/formulation/advanced_optimizer.py:480 (LP run); packages/shared/src/engine/optimization.ts | No real purchase prices or FX rates in owner data, so costs on real formulas resolve to unknown; prices should come from ERP. | Keep engine; feed prices/FX/factory profile from ERP read-only. | S |
| 058 | Chemical Compatibility | IMPLEMENTED_VERIFIED | YES | FormuLab | 7 | packages/shared/src/engine/compatibility.ts:67 (evaluateCompatibility); packages/shared/src/catalog/compatibilityRules.ts | Curated rule catalog, not exhaustive; no product-packaging compatibility (PackLab/ERP hold no chemical-compatibility data). | Keep; add packaging-material compatibility rules once ERP/PackLab expose contact material. | M |
| 059 | Stability Study Management | IMPLEMENTED_VERIFIED | YES | FormuLab | 8 | packages/shared/src/engine/stability.ts:47 (canTransitionStability), :92; packages/shared/src/catalog/stabilityConditions.ts; packages/shared/src/engine/stabilityExports.ts; packages/shared/src/schemas/stability.ts:81-86 | Packaging snapshot comes from FormuLab's local packaging BOM, not from an ERP/PackLab packaging revision id. | Keep; reference ERP packaging SKU / PackLab asset revision in the study snapshot. | S |
| 060 | Sample Management | PARTIAL | YES | FormuLab | 4 | packages/shared/src/schemas/stability.ts (stability samples, sampleCode); apps/desktop/src/components/formula/StabilityPanel.tsx:320; packages/shared/src/engine/laboratory.ts:101 (trial formula snapshot) | No general sample registry: receipt, storage location, chain of custody, label/barcode printing, disposal. | Add a lab sample registry reusing stability sample identity. | M |
| 061 | ELN | PARTIAL | YES | FormuLab | 5 | apps/desktop/src-tauri/src/jupyter.rs:205 (start_jupyter); apps/desktop/src-tauri/src/git_snapshot.rs (local commits); apps/desktop/src-tauri/src/provenance.rs:479 (append_record) | Computational notebooks, not a regulated ELN: no structured entries, witnessing/countersign, page locking or e-signature. | Add a structured lab-notebook entry type with lock + named reviewer, reusing provenance. | L |
| 062 | LIMS | PARTIAL | YES | FormuLab | 6 | packages/shared/src/engine/laboratoryStandards.ts:32; packages/shared/src/engine/laboratory.ts:53; packages/shared/src/schemas/laboratory.ts; apps/desktop/src-tauri/src/masterdata.rs:207 (test_results append-only); FVL-0 | No direct instrument interface, worklists, calibration link or COA; production QC LIMS belongs to ERP (QCTestResult). | Keep R&D lab scope; export test methods/specs to ERP QC; do not build production QC. | M |
| 063 | SDS Management | PARTIAL | YES | FormuLab | 6 | apps/desktop/src-tauri/src/supplier_document_store.rs:42; packages/shared/src/engine/supplierSdsSectionDetection.ts; supplierSdsSection1Extraction..Sections10To15Extraction.ts; packages/shared/src/engine/supplierRecheck. | Inbound supplier SDS only; no finished-product SDS authoring/revision. | Add a finished-product SDS draft generator (16 sections) gated by named human review. | L |
| 064 | GHS Classification Assistant | PARTIAL | YES | FormuLab | 3 | packages/shared/src/engine/supplierSdsSection2HazardExtraction.ts:156 (H/P statements, pictograms from supplier SDS); packages/shared/src/catalog/safetyRules.ts:101 (pH corrosivity screening); packages/shared/src/engine/ | No GHS mixture classification (additivity / concentration limits / bridging): 0 source hits. | Implement a GHS mixture-classification assistant with human verification gate. | L |
| 065 | Product Specification Management | IMPLEMENTED_VERIFIED | YES | FormuLab | 6 | apps/desktop/src-tauri/src/masterdata.rs:70,380 (finished_product_specifications, append-only) | No export to ERP QCSpecification (spec_code+version). | Keep; publish approved specs to ERP QC. | M |
| 066 | PLM | EXTERNAL_ONLY | NO | fmcg-erp-system | - | FormuLab lifecycle statuses: packages/shared/src/engine/formulaStatusTransitions.json | Enterprise PLM spans packaging, artwork, NPD; FormuLab only owns the formulation lifecycle. | Integration only: expose formula status to ERP. | M |
| 067 | NPD | EXTERNAL_ONLY | NO | fmcg-erp-system | - | ERP NPDProject.bom_recipe_id soft link (fmcg-erp-system backend/app/models/npd.py:12-55) | No mapping between ERP NPD project_code and FormuLab project. | Integration only: store ERP NPD project_code on the FormuLab project. | S |
| 068 | Formulation Version Control | IMPLEMENTED_VERIFIED | YES | FormuLab | 9 | packages/shared/src/engine/versioning.ts:48 (draftFromVersion); apps/desktop/src-tauri/src/formulations.rs:148 (save_formulation_version, immutable) | ERP has no field for FormuLab version id. | Keep; include versionId + content hash in every ERP publish. | S |
| 069 | Competitor Formula Analysis | IMPLEMENTED_VERIFIED | YES | FormuLab | 6 | apps/desktop/src/app/routes/ReverseFormulationPage.tsx; packages/shared/src/schemas/reverseFormulation.ts; packages/shared/src/engine/declarationParser.ts; packages/shared/src/engine/analyticalInference.ts | Relies on declared INCI/label data; no instrument (GC-MS/IR) data interpretation pipeline. | Keep. | S |
| 070 | Fragrance Management | MISSING | YES | FormuLab | - | Only a 'fragrance' material function tag: apps/desktop/src-tauri/src/masterdata.rs:2483 | No fragrance library, IFRA limits or fragrance-allergen declaration (0 IFRA hits). | Add fragrance allergen/IFRA limit rules into the existing regulatory rule engine (not a new module). | M |
| 071 | Regulatory Ingredient Checker | IMPLEMENTED_VERIFIED | YES | FormuLab | 7 | packages/shared/src/engine/regulatoryRules.ts:93 (evaluateRegulatory); packages/shared/src/catalog/regulatoryRules.ts:72; apps/desktop/src-tauri/src/masterdata.rs:237 | Rule content needs human verification; no authoritative regulatory feed. | Keep; owner/regulatory person verifies Kenya/EAC rules. | S |
| 072 | Pilot Production Management | PARTIAL | SHARED | FormuLab (pilot evidence/approval) + fmcg-erp-system (pilot batch execution) | 3 | packages/shared/src/engine/formulaStatusTransitions.json (pilot_candidate -> pilot_approved); apps/desktop/src-tauri/src/formulations.rs:65; runtime/pipeline/validation_plan.py:109 (VAL-021) | No pilot batch record (scale, equipment, yield, deviations) in FormuLab; ERP NPDPilotBatch results are not imported. | Integration: import ERP NPDPilotBatch outcome as evidence on the formula version. | M |
| 073 | Scale-up Calculator | PARTIAL | YES | FormuLab | 3 | packages/shared/src/engine/versioning.ts:63 (basisBatchKg); packages/shared/src/engine/labExports.ts:105 (batch sheet); runtime/pipeline/manufacturing.py:325 | Linear batch scaling only; no engineering scale-up (mixing power, tip speed, heat transfer, addition times); no ERP equipment capacity. | Add scale-up checks using ERP WorkCenter capacity once equipment exists. | L |
| 074 | DOE | IMPLEMENTED_VERIFIED | YES | FormuLab | 8 | packages/shared/src/engine/doeDesign.ts:104 (createDoeStudy); packages/shared/src/engine/doeAnalysis.ts:96 (F-test p-values); packages/shared/src/engine/doeLabIntegration.ts | No measured DOE data yet. | Keep. | S |
| 075 | Product Efficacy Testing | PARTIAL | YES | FormuLab | 4 | FVL-06 measured-response schema packages/shared/src/schemas/laboratory.ts; claim evidence packages/shared/src/engine/claims.ts:98 | No verified efficacy protocol library (soil removal, antimicrobial log reduction, foam) and no consumer/panel test management. | Add efficacy protocol templates to test definitions; link results to claims. | M |
| 082 | Label Design Studio | EXTERNAL_ONLY | NO | PackLab + fmcg-erp-system | - | Label content only: packages/shared/src/engine/labels.ts:46 (createLabel) | Design is PackLab/ERP; FormuLab must supply approved label text (INCI list, warnings, net content). | Integration only: export approved label content to the artwork owner. | S |
| 084 | Packaging Cost Calculator | PARTIAL | NO_REDUNDANT | fmcg-erp-system (+PackLab dimensions) | 5 | packages/shared/src/schemas/costing.ts:86 (packagingComponentSchema), :124 (packagingBomSchema keyed by skuCode); packages/shared/src/engine/cost.ts | Duplicates ERP packaging BOM (bom_type PACKAGING) and cost; PackLab has no cost data. | Stop extending; replace with read-only ERP packaging BOM/cost import keyed by ERP sku. | M |
| 088 | Artwork Management | PARTIAL | NO_REDUNDANT | fmcg-erp-system (brand_assets) + PackLab (label_artwork) | 4 | apps/desktop/src-tauri/src/masterdata.rs (label_artworks collection); packages/shared/src/engine/labels.ts | Local artwork register duplicates ERP BrandAsset versions and PackLab immutable artwork revisions. | Store ERP brand_asset id+version (and PackLab artwork hash) instead of local artwork files. | S |
| 089 | Artwork Approval System | PARTIAL | SHARED | FormuLab (label content regulatory review) + fmcg-erp-system (artwork stage approval) | 5 | packages/shared/src/engine/labels.ts:67 (updateLabelStatus), :73 (reviseLabel); packages/shared/src/engine/claimsLabelApproval.ts:112 | No handshake with ERP AssetApprovalStage 'R&D'/'Regulatory' stages. | Integration: FormuLab label review result fills ERP R&D/Regulatory artwork stage. | M |
| 092 | Label Compliance Checker | IMPLEMENTED_VERIFIED | YES | FormuLab | 7 | packages/shared/src/engine/labels.ts:344 (evaluateClaimLabelConsistency); packages/shared/src/engine/claimsLabelApproval.ts:112; apps/desktop/src/app/routes/ReportsPage.tsx:25 | Checks label content vs formula/claims; print/artwork pixel checks are out of scope. | Keep. | S |
| 093 | Packaging Material Database | PARTIAL | NO_REDUNDANT | PackLab | 3 | packages/shared/src/schemas/costing.ts:86 (component type, price only) | Cost-only packaging list; no material/contact data. PackLab is the packaging engineering owner. | Do not extend; reference ERP/PackLab packaging ids. | S |
| 097 | Incoming Quality Control | EXTERNAL_ONLY | NO | fmcg-erp-system | - | apps/desktop/src-tauri/src/masterdata.rs:380 (finished_product_specifications); packages/shared/src/engine/laboratoryStandards.ts | FormuLab must publish raw material specifications and test methods; no contract exists. | Integration only: publish approved raw material specifications and test methods to ERP QC as versioned specs. | M |
| 098 | In-process Quality Control | EXTERNAL_ONLY | NO | fmcg-erp-system | - | apps/desktop/src-tauri/src/masterdata.rs:380 (finished_product_specifications); packages/shared/src/engine/laboratoryStandards.ts | FormuLab must publish in-process limits from process parameters; no contract exists. | Integration only: publish approved in-process limits from process parameters to ERP QC as versioned specs. | M |
| 099 | Finished Goods QC | EXTERNAL_ONLY | NO | fmcg-erp-system | - | apps/desktop/src-tauri/src/masterdata.rs:380 (finished_product_specifications); packages/shared/src/engine/laboratoryStandards.ts | FormuLab must publish finished product specifications; no contract exists. | Integration only: publish approved finished product specifications to ERP QC as versioned specs. | M |
| 100 | CAPA Management | PARTIAL | SHARED | FormuLab (R&D deviations) + fmcg-erp-system (CAPA) | 5 | packages/shared/src/engine/correctiveActions.ts:45 | R&D trial scope only; enterprise CAPA is ERP. | Keep R&D scope; no enterprise CAPA in FormuLab. | S |
| 101 | Nonconformance Management | PARTIAL | SHARED | FormuLab (trial/stability deviations) + fmcg-erp-system | 4 | packages/shared/src/engine/laboratory.ts:120 (computeMaterialUsageDeviation); packages/shared/src/engine/stability.ts:92 (resolveStabilityFailure) | R&D scope only. | Keep R&D scope. | S |
| 103 | COA Generator | EXTERNAL_ONLY | NO | fmcg-erp-system | - | packages/shared/src/schemas/materials.ts:221 (InventoryRecord.coaStatus) | FormuLab only consumes COA status of material lots. | Consume ERP COA status read-only. | S |
| 104 | Supplier Quality Management | EXTERNAL_ONLY | NO | fmcg-erp-system | - | packages/shared/src/schemas/materials.ts:134 (local supplier record) | Approved-supplier status is not visible in FormuLab. | Consume ERP supplier qualification read-only. | S |
| 105 | Calibration Management | EXTERNAL_ONLY | NO | fmcg-erp-system | - | none | Lab results do not reference calibrated instruments. | Optional: store ERP instrument id on FormuLab test results. | S |
| 112 | Microbiology Lab Management | PARTIAL | SHARED | FormuLab (R&D challenge tests) + fmcg-erp-system (production micro QC) | 2 | Generic test definitions packages/shared/src/engine/laboratoryStandards.ts; guidance text packages/shared/src/catalog/compatibilityRules.ts:75 | No micro workflow (incubation, CFU counts, log reduction, preservative challenge protocol). | Add a preservative-efficacy (challenge) test template; no production micro module. | M |
| 140 | Raw Material Price Intelligence | PARTIAL | NO_REDUNDANT | fmcg-erp-system | 4 | packages/shared/src/schemas/materials.ts:181 (materialPriceSchema); packages/shared/src/engine/cost.ts:193 (priceFor) | Local price list duplicates ERP purchase prices; no market price intelligence. | Replace with read-only ERP price feed (PO/BPA prices). | M |
| 145 | Landed Cost Calculator | PARTIAL | NO_REDUNDANT | fmcg-erp-system | 5 | packages/shared/src/engine/cost.ts:107 (landedUnitCost); packages/shared/src/schemas/costing.ts:155-205 (freight/duty/tax %) | Landed cost belongs to ERP import costing. | Consume ERP landed cost when available; keep FormuLab fallback marked 'not_verified'. | S |
| 519 | Regulatory Calendar | EXTERNAL_ONLY | NO | fmcg-erp-system | - | Dossier submission dates in apps/desktop/src-tauri/src/masterdata.rs (regulatory_dossier_submissions) | FormuLab dossier status is not sent to ERP. | Integration: send dossier submission/approval dates to ERP regulatory calendar. | S |
| 520 | KEBS Compliance Management | PARTIAL | SHARED | FormuLab (technical compliance) + fmcg-erp-system (certificates/permits) | 5 | packages/shared/src/catalog/kenya.ts; packages/shared/src/catalog/regulatoryRules.ts:72; packages/shared/src/engine/regulatoryClassification.ts:60; packages/shared/src/engine/regulatoryDossier.ts:70 | KEBS standard content not licensed/verified; permit/PVoC tracking is ERP. | Keep technical dossier in FormuLab; certificates in ERP. | M |
| 521 | Product Registration | PARTIAL | SHARED | FormuLab (dossier) + fmcg-erp-system (registration certificates) | 5 | packages/shared/src/engine/regulatoryDossierApproval.ts:106; apps/desktop/src-tauri/src/masterdata.rs (regulatory_dossier_submissions) | Submission to authorities is manual; certificate numbers live in ERP. | Integration: link ERP RegulatoryCertificate to the FormuLab dossier. | S |
| 528 | Regulatory Change Monitor | PARTIAL | YES | FormuLab | 2 | packages/shared/src/engine/regulatoryRules.ts:226 (initialRuleRevision), :231 (editRule) | Rule revisions exist; no external regulation change feed or re-verification trigger. | Add a manual 'regulation change' record that flags affected rules and formulas. | M |
| 531 | IAM | IMPLEMENTED_UNVERIFIED | LOCAL_ONLY | FormuLab (local) + fmcg-erp-system (enterprise identity) | 7 | apps/desktop/src-tauri/src/identity.rs:222; apps/desktop/src-tauri/src/auth.rs:358 (login, Argon2); apps/desktop/src-tauri/src/admin.rs | No link to ERP users; approvers are local accounts. | Keep local accounts; optionally map to ERP user id for release records. | S |
| 532 | SSO | EXTERNAL_ONLY | NO | fmcg-erp-system | - | none | No federation; desktop must keep working offline. | Not needed for v1; revisit if ERP becomes identity provider. | L |
| 533 | RBAC | IMPLEMENTED_VERIFIED | LOCAL_ONLY | FormuLab | 8 | apps/desktop/src-tauri/src/role_policy.rs:103 (can); apps/desktop/src-tauri/src/authz.rs:59; packages/shared/src/engine/rolePolicy.ts; packages/shared/src/engine/rolePolicyMatrix.generated.json | Local roles only. | Keep. | S |
| 534 | MFA | MISSING | LOCAL_ONLY | FormuLab | - | No TOTP/second factor in FormuLab (only supplier-portal MFA notes). | No second factor for administrator/approver accounts. | Optional, low priority: local TOTP for administrator and approval roles. | M |
| 541 | Backup Management | IMPLEMENTED_UNVERIFIED | LOCAL_ONLY | FormuLab | 8 | apps/desktop/src-tauri/src/backup.rs:1068 (create_backup), :559 (verify_backup); apps/desktop/src-tauri/src/automatic_backup.rs:117 | none | Keep. | S |
| 542 | Disaster Recovery | PARTIAL | LOCAL_ONLY | FormuLab | 5 | apps/desktop/src-tauri/src/data_location_manager.rs:1-12 (stage/verify/activate relocation); apps/desktop/src-tauri/src/backup.rs:559 | No off-site copy policy or tested restore drill on a second machine. | Document an off-site backup routine for confidential formulas. | S |
| 543 | Secrets Management | IMPLEMENTED_UNVERIFIED | LOCAL_ONLY | FormuLab | 8 | apps/desktop/src-tauri/src/credential_store.rs:85 (OS credential manager, zeroized secrets) | none | Keep; an ERP token must be stored the same way. | S |
| 546 | Integration Platform | PARTIAL | LOCAL_ONLY | FormuLab (inbound connectors) + fmcg-erp-system (integration platform) | 5 | packages/shared/src/engine/fileConnector.ts:176; packages/shared/src/engine/databaseConnector.ts:302 (assertReadOnlyQuery); packages/shared/src/engine/restApiConnector.ts:124; packages/shared/src/engine/crosswalk.ts:21;  | Inbound pull only; no outbound publish, no ERP-specific adapter, no event/webhook consumer. | Reuse for ERP read; add one outbound file/REST publish path. | M |
| 548 | Audit Logging | IMPLEMENTED_VERIFIED | LOCAL_ONLY | FormuLab | 7 | apps/desktop/src-tauri/src/authz.rs:200 (security_audit_events); packages/shared/src/schemas/events.ts; packages/shared/src/engine/lifecycle.ts:42 (status derived from audit events) | Local only; not forwarded to ERP audit log. | Keep; include audit excerpt in release records. | S |
| 557 | Predictive Analytics | IMPLEMENTED_VERIFIED | YES | FormuLab | 6 | packages/shared/src/engine/predictivePerformance.ts:529 (trainPredictiveModel), :344 (eligibility), :671 (checksum) | No measured data yet (0 trials), so no model can be trained on owner data. | Keep. | S |
| 569 | AI Document Processing | IMPLEMENTED_VERIFIED | SHARED | FormuLab (technical documents) + fmcg-erp-system | 6 | scripts/dev/mineru_reader_output.py; packages/shared/src/engine/referenceFormulationIngredientExtraction.ts; packages/shared/src/engine/supplierSds*Extraction.ts; runtime/pipeline/reference_formulation_ai_review.py | Technical documents only. | Keep. | S |


## 8. NOT_APPLICABLE IDs and their responsible repository

Responsible repository = intended owner under the "ERP is central" rule. It is not a claim that the ERP or PackLab implements the capability; their implementation was not audited against the 590 list.

| ID | Capability | Domain | Responsible |
|---|---|---|---|
| 001 | ERP | Corporate management | fmcg-erp-system |
| 003 | BPM | Corporate management | fmcg-erp-system |
| 004 | Corporate Performance Management | Corporate management | fmcg-erp-system |
| 005 | Strategic Planning | Corporate management | fmcg-erp-system |
| 006 | OKR Management | Corporate management | fmcg-erp-system |
| 007 | Project Management | Corporate management | fmcg-erp-system |
| 008 | Portfolio Management | Corporate management | fmcg-erp-system |
| 012 | Corporate Intranet | Corporate management | fmcg-erp-system |
| 013 | Knowledge Management | Corporate management | fmcg-erp-system |
| 014 | Meeting Management | Corporate management | fmcg-erp-system |
| 015 | Enterprise Search | Corporate management | fmcg-erp-system |
| 016 | Corporate Calendar | Corporate management | fmcg-erp-system |
| 017 | Risk Management | Corporate management | fmcg-erp-system |
| 018 | Internal Audit | Corporate management | fmcg-erp-system |
| 019 | Business Continuity Management | Corporate management | fmcg-erp-system |
| 020 | Executive Dashboard | Corporate management | fmcg-erp-system |
| 021 | MES | Production | fmcg-erp-system |
| 022 | MRP I | Production | fmcg-erp-system |
| 023 | MRP II | Production | fmcg-erp-system |
| 024 | APS | Production | fmcg-erp-system |
| 025 | Production Order Management | Production | fmcg-erp-system |
| 026 | Batch Management | Production | fmcg-erp-system |
| 027 | Electronic Batch Record | Production | fmcg-erp-system |
| 031 | Filling Line Management | Production | fmcg-erp-system |
| 032 | Packaging Line Management | Production | fmcg-erp-system |
| 033 | OEE Monitoring | Production | fmcg-erp-system |
| 034 | SCADA Integration | Production | fmcg-erp-system |
| 035 | PLC Data Gateway | Production | fmcg-erp-system |
| 036 | Industrial IoT Platform | Production | fmcg-erp-system |
| 038 | Downtime Management | Production | fmcg-erp-system |
| 039 | Scrap Management | Production | fmcg-erp-system |
| 040 | Yield Management | Production | fmcg-erp-system |
| 041 | Capacity Planning | Production | fmcg-erp-system |
| 042 | Shift Management | Production | fmcg-erp-system |
| 043 | Work Instruction System | Production | fmcg-erp-system |
| 044 | Production Andon | Production | fmcg-erp-system |
| 045 | Digital Twin | Production | fmcg-erp-system |
| 046 | Factory Simulation | Production | fmcg-erp-system |
| 047 | Changeover Management | Production | fmcg-erp-system |
| 048 | CIP Management | Production | fmcg-erp-system |
| 049 | Weighing System | Production | fmcg-erp-system |
| 076 | Packaging Lifecycle Management | Packaging | PackLab |
| 077 | 3D Packaging Scanner | Packaging | PackLab |
| 078 | Photogrammetry Software | Packaging | PackLab |
| 079 | Packaging CAD Integration | Packaging | PackLab |
| 080 | Parametric Bottle Designer | Packaging | PackLab |
| 081 | Packaging Measurement | Packaging | PackLab |
| 083 | Dieline Generator | Packaging | PackLab |
| 085 | Pallet Pattern Optimizer | Packaging | fmcg-erp-system |
| 086 | Carton Designer | Packaging | PackLab |
| 087 | Container Load Optimizer | Packaging | fmcg-erp-system |
| 090 | Packaging Mockup Generator | Packaging | PackLab |
| 091 | Barcode & QR Generator | Packaging | fmcg-erp-system |
| 094 | Print Quality Management | Packaging | fmcg-erp-system |
| 095 | Packaging Sustainability Analyzer | Packaging | fmcg-erp-system |
| 096 | QMS | Quality | fmcg-erp-system |
| 102 | SPC | Quality | fmcg-erp-system |
| 106 | GMP Compliance | Quality | fmcg-erp-system |
| 107 | ISO Management | Quality | fmcg-erp-system |
| 108 | Product Recall Management | Quality | fmcg-erp-system |
| 109 | Consumer Complaint Analysis | Quality | fmcg-erp-system |
| 110 | Machine Vision QC | Quality | fmcg-erp-system |
| 111 | Retention Sample Management | Quality | fmcg-erp-system |
| 113 | Cleaning Validation | Quality | fmcg-erp-system |
| 114 | Hygiene Monitoring | Quality | fmcg-erp-system |
| 115 | Quality Risk Assessment | Quality | fmcg-erp-system |
| 116 | CMMS | Maintenance | fmcg-erp-system |
| 117 | EAM | Maintenance | fmcg-erp-system |
| 118 | Preventive Maintenance | Maintenance | fmcg-erp-system |
| 119 | Predictive Maintenance | Maintenance | fmcg-erp-system |
| 120 | Spare Parts Management | Maintenance | fmcg-erp-system |
| 121 | Maintenance Work Orders | Maintenance | fmcg-erp-system |
| 122 | MTBF/MTTR Analytics | Maintenance | fmcg-erp-system |
| 123 | Machine History | Maintenance | fmcg-erp-system |
| 124 | Warranty Management | Maintenance | fmcg-erp-system |
| 125 | Technical Drawing Library | Maintenance | fmcg-erp-system |
| 126 | Technician Mobile App | Maintenance | fmcg-erp-system |
| 127 | Remote Equipment Monitoring | Maintenance | fmcg-erp-system |
| 128 | Maintenance Cost Analysis | Maintenance | fmcg-erp-system |
| 129 | Lubrication Management | Maintenance | fmcg-erp-system |
| 130 | Equipment Lifecycle Planning | Maintenance | fmcg-erp-system |
| 131 | SCM | Supply | fmcg-erp-system |
| 132 | SRM | Supply | fmcg-erp-system |
| 133 | E-Procurement | Supply | fmcg-erp-system |
| 134 | RFQ Management | Supply | fmcg-erp-system |
| 135 | E-Tender Management | Supply | fmcg-erp-system |
| 136 | Purchase Order Management | Supply | fmcg-erp-system |
| 137 | Supplier Portal | Supply | fmcg-erp-system |
| 138 | Supplier Scorecard | Supply | fmcg-erp-system |
| 139 | Supplier Risk Intelligence | Supply | fmcg-erp-system |
| 141 | Contract Management | Supply | fmcg-erp-system |
| 142 | Import Management | Supply | fmcg-erp-system |
| 143 | Export Management | Supply | fmcg-erp-system |
| 144 | Customs Documentation | Supply | fmcg-erp-system |
| 146 | S&OP | Supply | fmcg-erp-system |
| 147 | IBP | Supply | fmcg-erp-system |
| 148 | Inventory Optimization | Supply | fmcg-erp-system |
| 149 | Demand Forecasting | Supply | fmcg-erp-system |
| 150 | Supply Chain Control Tower | Supply | fmcg-erp-system |
| 151 | WMS | Warehouse | fmcg-erp-system |
| 152 | Barcode Warehouse App | Warehouse | fmcg-erp-system |
| 153 | RFID Inventory | Warehouse | fmcg-erp-system |
| 154 | Bin Location Management | Warehouse | fmcg-erp-system |
| 155 | FIFO/FEFO Engine | Warehouse | fmcg-erp-system |
| 156 | Picking & Packing | Warehouse | fmcg-erp-system |
| 157 | Wave Picking | Warehouse | fmcg-erp-system |
| 158 | Cross Docking | Warehouse | fmcg-erp-system |
| 159 | Stock Counting | Warehouse | fmcg-erp-system |
| 160 | Cycle Counting | Warehouse | fmcg-erp-system |
| 161 | Expiry Management | Warehouse | fmcg-erp-system |
| 162 | Warehouse Slotting | Warehouse | fmcg-erp-system |
| 163 | Yard Management | Warehouse | fmcg-erp-system |
| 164 | Dock Scheduling | Warehouse | fmcg-erp-system |
| 165 | Returns Management | Warehouse | fmcg-erp-system |
| 166 | Virtual Warehouse | Warehouse | fmcg-erp-system |
| 167 | Multi-Warehouse Management | Warehouse | fmcg-erp-system |
| 168 | Stock Replenishment | Warehouse | fmcg-erp-system |
| 169 | Warehouse Labor Management | Warehouse | fmcg-erp-system |
| 170 | Warehouse Heatmap | Warehouse | fmcg-erp-system |
| 171 | DMS | Distribution | fmcg-erp-system |
| 172 | Distributor Portal | Distribution | fmcg-erp-system |
| 173 | Dealer Management | Distribution | fmcg-erp-system |
| 174 | Retailer Management | Distribution | fmcg-erp-system |
| 175 | Wholesaler Management | Distribution | fmcg-erp-system |
| 176 | Primary Sales Management | Distribution | fmcg-erp-system |
| 177 | Secondary Sales Management | Distribution | fmcg-erp-system |
| 178 | Tertiary Sales Tracking | Distribution | fmcg-erp-system |
| 179 | RTM | Distribution | fmcg-erp-system |
| 180 | Outlet Mapping | Distribution | fmcg-erp-system |
| 181 | Territory Management | Distribution | fmcg-erp-system |
| 182 | Distributor Stock Visibility | Distribution | fmcg-erp-system |
| 183 | Distributor Credit Management | Distribution | fmcg-erp-system |
| 184 | Distributor Incentive Management | Distribution | fmcg-erp-system |
| 185 | Dealer Loyalty Program | Distribution | fmcg-erp-system |
| 186 | Order Allocation | Distribution | fmcg-erp-system |
| 187 | Distribution Replenishment | Distribution | fmcg-erp-system |
| 188 | Coverage Gap Analyzer | Distribution | fmcg-erp-system |
| 189 | Distributor Profitability | Distribution | fmcg-erp-system |
| 190 | Retailer Onboarding | Distribution | fmcg-erp-system |
| 191 | Distribution Network Simulator | Distribution | fmcg-erp-system |
| 192 | Distributor Audit | Distribution | fmcg-erp-system |
| 193 | Channel Conflict Management | Distribution | fmcg-erp-system |
| 194 | Franchise Management | Distribution | fmcg-erp-system |
| 195 | Distributor Price Compliance | Distribution | fmcg-erp-system |
| 196 | TMS | Logistics | fmcg-erp-system |
| 197 | Fleet Management | Logistics | fmcg-erp-system |
| 198 | GPS Tracking | Logistics | fmcg-erp-system |
| 199 | Route Optimization | Logistics | fmcg-erp-system |
| 200 | Last Mile Delivery | Logistics | fmcg-erp-system |
| 201 | Driver Mobile App | Logistics | fmcg-erp-system |
| 202 | Electronic Proof of Delivery | Logistics | fmcg-erp-system |
| 203 | Delivery Scheduling | Logistics | fmcg-erp-system |
| 204 | Vehicle Load Optimization | Logistics | fmcg-erp-system |
| 205 | Fuel Management | Logistics | fmcg-erp-system |
| 206 | Vehicle Maintenance | Logistics | fmcg-erp-system |
| 207 | Driver Performance | Logistics | fmcg-erp-system |
| 208 | Transportation Costing | Logistics | fmcg-erp-system |
| 209 | Real-time ETA | Logistics | fmcg-erp-system |
| 210 | Carrier Management | Logistics | fmcg-erp-system |
| 211 | Freight Rate Management | Logistics | fmcg-erp-system |
| 212 | Delivery Exception Management | Logistics | fmcg-erp-system |
| 213 | Geofencing | Logistics | fmcg-erp-system |
| 214 | Reverse Logistics | Logistics | fmcg-erp-system |
| 215 | Logistics Control Tower | Logistics | fmcg-erp-system |
| 216 | SFA | Field sales | fmcg-erp-system |
| 217 | Mobile Order Taking | Field sales | fmcg-erp-system |
| 218 | Offline Sales | Field sales | fmcg-erp-system |
| 219 | Van Sales | Field sales | fmcg-erp-system |
| 220 | Pre-Sales Management | Field sales | fmcg-erp-system |
| 221 | Sales Beat Planning | Field sales | fmcg-erp-system |
| 222 | Store Check-in/out | Field sales | fmcg-erp-system |
| 223 | Sales Target Management | Field sales | fmcg-erp-system |
| 224 | Sales Commission | Field sales | fmcg-erp-system |
| 225 | Field Collection | Field sales | fmcg-erp-system |
| 226 | Mobile Product Catalog | Field sales | fmcg-erp-system |
| 227 | Price List Manager | Field sales | fmcg-erp-system |
| 228 | Merchandising Management | Field sales | fmcg-erp-system |
| 229 | Planogram Compliance | Field sales | fmcg-erp-system |
| 230 | Shelf Photo Audit | Field sales | fmcg-erp-system |
| 231 | AI Shelf Recognition | Field sales | fmcg-erp-system |
| 232 | Share of Shelf Analyzer | Field sales | fmcg-erp-system |
| 233 | Competitor Shelf Monitoring | Field sales | fmcg-erp-system |
| 234 | Out-of-Stock Detection | Field sales | fmcg-erp-system |
| 235 | Mystery Shopper | Field sales | fmcg-erp-system |
| 236 | Promotional Material Tracking | Field sales | fmcg-erp-system |
| 237 | Sales Representative Dashboard | Field sales | fmcg-erp-system |
| 238 | Field Expense Management | Field sales | fmcg-erp-system |
| 239 | Digital Sales Training | Field sales | fmcg-erp-system |
| 240 | Perfect Store Score | Field sales | fmcg-erp-system |
| 241 | CRM | CRM | fmcg-erp-system |
| 242 | Lead Management | CRM | fmcg-erp-system |
| 243 | Lead Scoring | CRM | fmcg-erp-system |
| 244 | Sales Pipeline | CRM | fmcg-erp-system |
| 245 | Opportunity Management | CRM | fmcg-erp-system |
| 246 | Contact Management | CRM | fmcg-erp-system |
| 247 | Account Management | CRM | fmcg-erp-system |
| 248 | CPQ | CRM | fmcg-erp-system |
| 249 | Customer 360 | CRM | fmcg-erp-system |
| 250 | Customer Segmentation | CRM | fmcg-erp-system |
| 251 | Customer Lifetime Value | CRM | fmcg-erp-system |
| 252 | Customer Churn Prediction | CRM | fmcg-erp-system |
| 253 | Helpdesk | CRM | fmcg-erp-system |
| 254 | Omnichannel Inbox | CRM | fmcg-erp-system |
| 255 | Call Center Software | CRM | fmcg-erp-system |
| 256 | AI Support Chatbot | CRM | fmcg-erp-system |
| 257 | Customer Survey | CRM | fmcg-erp-system |
| 258 | NPS Management | CRM | fmcg-erp-system |
| 259 | Service Level Management | CRM | fmcg-erp-system |
| 260 | Customer Journey Mapping | CRM | fmcg-erp-system |
| 261 | Marketing Automation | Digital marketing | fmcg-erp-system |
| 262 | Campaign Management | Digital marketing | fmcg-erp-system |
| 263 | Meta Ads Manager Integration | Digital marketing | fmcg-erp-system |
| 264 | Google Ads Integration | Digital marketing | fmcg-erp-system |
| 265 | TikTok Ads Integration | Digital marketing | fmcg-erp-system |
| 266 | LinkedIn Ads Integration | Digital marketing | fmcg-erp-system |
| 267 | YouTube Advertising | Digital marketing | fmcg-erp-system |
| 268 | Cross-platform Ad Dashboard | Digital marketing | fmcg-erp-system |
| 269 | Automated Budget Allocation | Digital marketing | fmcg-erp-system |
| 270 | Audience Management | Digital marketing | fmcg-erp-system |
| 271 | Audience Segmentation | Digital marketing | fmcg-erp-system |
| 272 | Retargeting Manager | Digital marketing | fmcg-erp-system |
| 273 | Conversion Tracking | Digital marketing | fmcg-erp-system |
| 274 | Marketing Attribution | Digital marketing | fmcg-erp-system |
| 275 | ROAS Analyzer | Digital marketing | fmcg-erp-system |
| 276 | Marketing Mix Modeling | Digital marketing | fmcg-erp-system |
| 277 | A/B Testing Platform | Digital marketing | fmcg-erp-system |
| 278 | Landing Page Builder | Digital marketing | fmcg-erp-system |
| 279 | Funnel Builder | Digital marketing | fmcg-erp-system |
| 280 | Email Marketing | Digital marketing | fmcg-erp-system |
| 281 | SMS Marketing | Digital marketing | fmcg-erp-system |
| 282 | WhatsApp Marketing Integration | Digital marketing | fmcg-erp-system |
| 283 | Push Marketing | Digital marketing | fmcg-erp-system |
| 284 | Geotargeted Marketing | Digital marketing | fmcg-erp-system |
| 285 | Marketing Calendar | Digital marketing | fmcg-erp-system |
| 286 | Marketing Budget Management | Digital marketing | fmcg-erp-system |
| 287 | AI Campaign Planner | Digital marketing | fmcg-erp-system |
| 288 | Ad Creative Generator | Digital marketing | fmcg-erp-system |
| 289 | Ad Copy Generator | Digital marketing | fmcg-erp-system |
| 290 | Campaign Approval Workflow | Digital marketing | fmcg-erp-system |
| 291 | Marketing Experiment Manager | Digital marketing | fmcg-erp-system |
| 292 | UTM Campaign Manager | Digital marketing | fmcg-erp-system |
| 293 | Affiliate Marketing | Digital marketing | fmcg-erp-system |
| 294 | Referral Marketing | Digital marketing | fmcg-erp-system |
| 295 | Marketing ROI Dashboard | Digital marketing | fmcg-erp-system |
| 296 | Social Media Management | Social media | fmcg-erp-system |
| 297 | Social Content Scheduler | Social media | fmcg-erp-system |
| 298 | Social Listening | Social media | fmcg-erp-system |
| 299 | Sentiment Analysis | Social media | fmcg-erp-system |
| 300 | Community Management | Social media | fmcg-erp-system |
| 301 | Influencer Discovery | Social media | fmcg-erp-system |
| 302 | Influencer CRM | Social media | fmcg-erp-system |
| 303 | Influencer Campaign Management | Social media | fmcg-erp-system |
| 304 | Influencer ROI | Social media | fmcg-erp-system |
| 305 | UGC Management | Social media | fmcg-erp-system |
| 306 | Hashtag Research | Social media | fmcg-erp-system |
| 307 | Trend Discovery | Social media | fmcg-erp-system |
| 308 | Competitor Social Intelligence | Social media | fmcg-erp-system |
| 309 | Social Media Analytics | Social media | fmcg-erp-system |
| 310 | Comment Moderation | Social media | fmcg-erp-system |
| 311 | Brand Reputation Monitoring | Social media | fmcg-erp-system |
| 312 | Crisis Communication | Social media | fmcg-erp-system |
| 313 | Content Idea Generator | Social media | fmcg-erp-system |
| 314 | Automated Content Localization | Social media | fmcg-erp-system |
| 315 | Social Contest Manager | Social media | fmcg-erp-system |
| 316 | DAM | Brand | POVU-Brand-Vault + fmcg-erp-system |
| 317 | Brand Guidelines Portal | Brand | POVU-Brand-Vault + fmcg-erp-system |
| 318 | Brand Consistency Checker | Brand | fmcg-erp-system |
| 319 | Brand Asset Distribution | Brand | POVU-Brand-Vault + fmcg-erp-system |
| 320 | AI Image Studio | Brand | fmcg-erp-system |
| 321 | AI Video Studio | Brand | fmcg-erp-system |
| 322 | Product Photography Studio | Brand | fmcg-erp-system |
| 323 | Virtual Product Studio | Brand | fmcg-erp-system |
| 324 | AI Voiceover Studio | Brand | fmcg-erp-system |
| 325 | AI Jingle Studio | Brand | fmcg-erp-system |
| 326 | Mascot Content Studio | Brand | fmcg-erp-system |
| 327 | Catalogue Generator | Brand | fmcg-erp-system |
| 328 | Brochure Generator | Brand | fmcg-erp-system |
| 329 | POS Material Designer | Brand | fmcg-erp-system |
| 330 | Billboard Designer | Brand | fmcg-erp-system |
| 331 | Vehicle Branding Designer | Brand | fmcg-erp-system |
| 332 | Digital Signage | Brand | fmcg-erp-system |
| 333 | Creative Approval System | Brand | fmcg-erp-system |
| 334 | Creative Rights Management | Brand | fmcg-erp-system |
| 335 | Brand Asset Localization | Brand | POVU-Brand-Vault + fmcg-erp-system |
| 336 | TPM | Trade marketing | fmcg-erp-system |
| 337 | TPO | Trade marketing | fmcg-erp-system |
| 338 | Trade Spend Management | Trade marketing | fmcg-erp-system |
| 339 | Retail Promotion Calendar | Trade marketing | fmcg-erp-system |
| 340 | In-store Activation | Trade marketing | fmcg-erp-system |
| 341 | Sampling Management | Trade marketing | fmcg-erp-system |
| 342 | Brand Ambassador Management | Trade marketing | fmcg-erp-system |
| 343 | Event Management | Trade marketing | fmcg-erp-system |
| 344 | Roadshow Management | Trade marketing | fmcg-erp-system |
| 345 | Outdoor Advertising Management | Trade marketing | fmcg-erp-system |
| 346 | Radio Advertising Planner | Trade marketing | fmcg-erp-system |
| 347 | TV Advertising Planner | Trade marketing | fmcg-erp-system |
| 348 | Media Buying Management | Trade marketing | fmcg-erp-system |
| 349 | Sponsorship Management | Trade marketing | fmcg-erp-system |
| 350 | Promotional Stock Management | Trade marketing | fmcg-erp-system |
| 351 | Display Material Management | Trade marketing | fmcg-erp-system |
| 352 | Retailer Rebate Management | Trade marketing | fmcg-erp-system |
| 353 | Listing Fee Management | Trade marketing | fmcg-erp-system |
| 354 | Promotional Lift Analyzer | Trade marketing | fmcg-erp-system |
| 355 | Marketing Field Audit | Trade marketing | fmcg-erp-system |
| 356 | B2C E-commerce Website | E-commerce | fmcg-erp-system |
| 357 | B2B E-commerce Portal | E-commerce | fmcg-erp-system |
| 358 | D2C Mobile App | E-commerce | fmcg-erp-system |
| 359 | PIM | E-commerce | fmcg-erp-system |
| 360 | OMS | E-commerce | fmcg-erp-system |
| 361 | Shopping Cart | E-commerce | fmcg-erp-system |
| 362 | Payment Gateway Integration | E-commerce | fmcg-erp-system |
| 363 | Marketplace Integration | E-commerce | fmcg-erp-system |
| 364 | Marketplace Listing Manager | E-commerce | fmcg-erp-system |
| 365 | Inventory Synchronization | E-commerce | fmcg-erp-system |
| 366 | Subscription Commerce | E-commerce | fmcg-erp-system |
| 367 | Coupon Engine | E-commerce | fmcg-erp-system |
| 368 | Bundle Management | E-commerce | fmcg-erp-system |
| 369 | Recommendation Engine | E-commerce | fmcg-erp-system |
| 370 | Abandoned Cart Recovery | E-commerce | fmcg-erp-system |
| 371 | E-commerce Analytics | E-commerce | fmcg-erp-system |
| 372 | SEO Management | E-commerce | fmcg-erp-system |
| 373 | CMS | E-commerce | fmcg-erp-system |
| 374 | Product Review Management | E-commerce | fmcg-erp-system |
| 375 | Store Locator | E-commerce | fmcg-erp-system |
| 376 | Instant Messaging | CONNECT | fmcg-erp-system |
| 377 | Group Messaging | CONNECT | fmcg-erp-system |
| 378 | Business Channels | CONNECT | fmcg-erp-system |
| 379 | B2B Ordering | CONNECT | fmcg-erp-system |
| 380 | Order Tracking | CONNECT | fmcg-erp-system |
| 381 | Delivery Tracking | CONNECT | fmcg-erp-system |
| 382 | PUSH Notifications | CONNECT | fmcg-erp-system |
| 383 | Digital Invoices | CONNECT | fmcg-erp-system |
| 384 | Account Statement | CONNECT | fmcg-erp-system |
| 385 | Payment Requests | CONNECT | fmcg-erp-system |
| 386 | Product Catalogue | CONNECT | fmcg-erp-system |
| 387 | Personalized Offers | CONNECT | fmcg-erp-system |
| 388 | Customer Support | CONNECT | fmcg-erp-system |
| 389 | Voice & Video Calling | CONNECT | fmcg-erp-system |
| 390 | Business Verification | CONNECT | fmcg-erp-system |
| 391 | Consumer Loyalty Platform | Loyalty | fmcg-erp-system |
| 392 | Unique QR Reward System | Loyalty | fmcg-erp-system |
| 393 | Digital Rewards Wallet | Loyalty | fmcg-erp-system |
| 394 | Points Redemption | Loyalty | fmcg-erp-system |
| 395 | Receipt Scanner | Loyalty | fmcg-erp-system |
| 396 | Consumer Cashback | Loyalty | fmcg-erp-system |
| 397 | Reward Coupon System | Loyalty | fmcg-erp-system |
| 398 | Gamified Loyalty | Loyalty | fmcg-erp-system |
| 399 | Mobile Game Integration | Loyalty | fmcg-erp-system |
| 400 | Cross-game Rewards | Loyalty | fmcg-erp-system |
| 401 | Consumer Challenges | Loyalty | fmcg-erp-system |
| 402 | Digital Collectibles | Loyalty | fmcg-erp-system |
| 403 | Mascot Collection System | Loyalty | fmcg-erp-system |
| 404 | Product Authentication | Loyalty | fmcg-erp-system |
| 405 | Counterfeit Detection | Loyalty | fmcg-erp-system |
| 406 | Consumer Feedback App | Loyalty | fmcg-erp-system |
| 407 | Product Usage Guide | Loyalty | fmcg-erp-system |
| 408 | Cleaning Assistant | Loyalty | fmcg-erp-system |
| 409 | Home Cleaning Planner | Loyalty | fmcg-erp-system |
| 410 | Product Reorder Reminder | Loyalty | fmcg-erp-system |
| 411 | Market Intelligence | Market research | fmcg-erp-system |
| 412 | Competitor Product Database | Market research | fmcg-erp-system |
| 413 | Competitor Price Monitoring | Market research | fmcg-erp-system |
| 414 | FMCG Price Index | Market research | fmcg-erp-system |
| 415 | Price per Liter/kg Analyzer | Market research | fmcg-erp-system |
| 416 | Market Share Analytics | Market research | fmcg-erp-system |
| 417 | Retail Census | Market research | fmcg-erp-system |
| 418 | Geographic Market Analysis | Market research | fmcg-erp-system |
| 419 | Population Intelligence | Market research | fmcg-erp-system |
| 420 | Consumer Research Platform | Market research | fmcg-erp-system |
| 421 | Focus Group Management | Market research | fmcg-erp-system |
| 422 | Product Concept Testing | Market research | fmcg-erp-system |
| 423 | Price Sensitivity Analysis | Market research | fmcg-erp-system |
| 424 | Competitor Packaging Analysis | Market research | fmcg-erp-system |
| 425 | Product Review Intelligence | Market research | fmcg-erp-system |
| 426 | New Product Launch Tracker | Market research | fmcg-erp-system |
| 427 | Trend Forecasting | Market research | fmcg-erp-system |
| 428 | Market Expansion Simulator | Market research | fmcg-erp-system |
| 429 | Export Market Intelligence | Market research | fmcg-erp-system |
| 430 | AI Market Research Assistant | Market research | fmcg-erp-system |
| 431 | General Ledger | Finance | fmcg-erp-system |
| 432 | Accounts Payable | Finance | fmcg-erp-system |
| 433 | Accounts Receivable | Finance | fmcg-erp-system |
| 434 | Financial Accounting | Finance | fmcg-erp-system |
| 435 | Management Accounting | Finance | fmcg-erp-system |
| 436 | Cost Center Accounting | Finance | fmcg-erp-system |
| 437 | Activity Based Costing | Finance | fmcg-erp-system |
| 438 | Fixed Asset Accounting | Finance | fmcg-erp-system |
| 439 | Budget Management | Finance | fmcg-erp-system |
| 440 | Financial Planning & Analysis | Finance | fmcg-erp-system |
| 441 | Cash Flow Forecasting | Finance | fmcg-erp-system |
| 442 | Treasury Management | Finance | fmcg-erp-system |
| 443 | Bank Reconciliation | Finance | fmcg-erp-system |
| 444 | Foreign Exchange Management | Finance | fmcg-erp-system |
| 445 | Credit Control | Finance | fmcg-erp-system |
| 446 | Debt Collection | Finance | fmcg-erp-system |
| 447 | Expense Management | Finance | fmcg-erp-system |
| 448 | Corporate Card Management | Finance | fmcg-erp-system |
| 449 | Tax Management | Finance | fmcg-erp-system |
| 450 | KRA eTIMS Integration | Finance | fmcg-erp-system |
| 451 | Mobile Money Integration | Finance | fmcg-erp-system |
| 452 | Financial Consolidation | Finance | fmcg-erp-system |
| 453 | IFRS Reporting | Finance | fmcg-erp-system |
| 454 | Product Profitability | Finance | fmcg-erp-system |
| 455 | Channel Profitability | Finance | fmcg-erp-system |
| 456 | Customer Profitability | Finance | fmcg-erp-system |
| 457 | Transfer Pricing Management | Finance | fmcg-erp-system |
| 458 | Investment Appraisal | Finance | fmcg-erp-system |
| 459 | Financial Scenario Simulator | Finance | fmcg-erp-system |
| 460 | Fraud Detection | Finance | fmcg-erp-system |
| 461 | HRMS | HR | fmcg-erp-system |
| 462 | ATS | HR | fmcg-erp-system |
| 463 | Employee Onboarding | HR | fmcg-erp-system |
| 464 | Employee Self Service | HR | fmcg-erp-system |
| 465 | Payroll Management | HR | fmcg-erp-system |
| 466 | Time & Attendance | HR | fmcg-erp-system |
| 467 | Biometric Attendance Integration | HR | fmcg-erp-system |
| 468 | Leave Management | HR | fmcg-erp-system |
| 469 | Workforce Scheduling | HR | fmcg-erp-system |
| 470 | Overtime Management | HR | fmcg-erp-system |
| 471 | Performance Management | HR | fmcg-erp-system |
| 472 | LMS | HR | fmcg-erp-system |
| 473 | Skills Matrix | HR | fmcg-erp-system |
| 474 | Succession Planning | HR | fmcg-erp-system |
| 475 | Employee Engagement | HR | fmcg-erp-system |
| 476 | Employee Survey | HR | fmcg-erp-system |
| 477 | Benefits Management | HR | fmcg-erp-system |
| 478 | Employee Travel Management | HR | fmcg-erp-system |
| 479 | Workforce Analytics | HR | fmcg-erp-system |
| 480 | Employee Offboarding | HR | fmcg-erp-system |
| 481 | EHS Management | EHS | fmcg-erp-system |
| 482 | Incident Management | EHS | fmcg-erp-system |
| 483 | Near Miss Reporting | EHS | fmcg-erp-system |
| 484 | Safety Inspection | EHS | fmcg-erp-system |
| 485 | Permit to Work | EHS | fmcg-erp-system |
| 486 | PPE Management | EHS | fmcg-erp-system |
| 487 | Chemical Exposure Monitoring | EHS | fmcg-erp-system |
| 488 | Emergency Management | EHS | fmcg-erp-system |
| 489 | Waste Management | EHS | fmcg-erp-system |
| 490 | Hazardous Waste Tracking | EHS | fmcg-erp-system |
| 491 | Wastewater Monitoring | EHS | fmcg-erp-system |
| 492 | ESG Reporting | EHS | fmcg-erp-system |
| 493 | Carbon Footprint Calculator | EHS | fmcg-erp-system |
| 494 | Product Lifecycle Assessment | EHS | fmcg-erp-system |
| 495 | Water Footprint | EHS | fmcg-erp-system |
| 496 | Recycling Management | EHS | fmcg-erp-system |
| 497 | EPR Management | EHS | fmcg-erp-system |
| 498 | Environmental Compliance | EHS | fmcg-erp-system |
| 499 | Safety Training | EHS | fmcg-erp-system |
| 500 | Occupational Health Records | EHS | fmcg-erp-system |
| 501 | EMS | Energy | fmcg-erp-system |
| 502 | Solar Monitoring | Energy | fmcg-erp-system |
| 503 | Battery Management Integration | Energy | fmcg-erp-system |
| 504 | Electricity Consumption Analytics | Energy | fmcg-erp-system |
| 505 | Peak Demand Management | Energy | fmcg-erp-system |
| 506 | Generator Monitoring | Energy | fmcg-erp-system |
| 507 | Water Management System | Energy | fmcg-erp-system |
| 508 | RO Monitoring | Energy | fmcg-erp-system |
| 509 | Steam Management | Energy | fmcg-erp-system |
| 510 | Compressed Air Monitoring | Energy | fmcg-erp-system |
| 511 | HVAC Monitoring | Energy | fmcg-erp-system |
| 512 | Energy Cost Allocation | Energy | fmcg-erp-system |
| 513 | Utility Consumption Forecast | Energy | fmcg-erp-system |
| 514 | Water Leak Detection | Energy | fmcg-erp-system |
| 515 | Building Management System | Energy | fmcg-erp-system |
| 516 | Legal Management | Legal | fmcg-erp-system |
| 517 | Contract Lifecycle Management | Legal | fmcg-erp-system |
| 518 | License Management | Legal | fmcg-erp-system |
| 522 | Trademark Management | Legal | fmcg-erp-system |
| 523 | Intellectual Property Management | Legal | fmcg-erp-system |
| 524 | Legal Case Management | Legal | fmcg-erp-system |
| 525 | Data Privacy Management | Legal | fmcg-erp-system |
| 526 | Consent Management | Legal | fmcg-erp-system |
| 527 | Policy Management | Legal | fmcg-erp-system |
| 529 | Insurance Management | Legal | fmcg-erp-system |
| 530 | Corporate Governance | Legal | fmcg-erp-system |
| 535 | ITSM | IT | fmcg-erp-system |
| 536 | IT Asset Management | IT | fmcg-erp-system |
| 537 | Network Monitoring | IT | fmcg-erp-system |
| 538 | Server Monitoring | IT | fmcg-erp-system |
| 539 | SIEM | IT | fmcg-erp-system |
| 540 | Endpoint Security Integration | IT | fmcg-erp-system |
| 544 | Vulnerability Management | IT | fmcg-erp-system |
| 545 | API Gateway | IT | fmcg-erp-system |
| 547 | Software License Management | IT | fmcg-erp-system |
| 549 | Application Monitoring | IT | fmcg-erp-system |
| 550 | Mobile Device Management | IT | fmcg-erp-system |
| 551 | Business Intelligence | AI and analytics | fmcg-erp-system |
| 552 | Enterprise Data Warehouse | AI and analytics | fmcg-erp-system |
| 553 | Data Lake | AI and analytics | fmcg-erp-system |
| 554 | ETL/ELT Platform | AI and analytics | fmcg-erp-system |
| 555 | Data Quality Management | AI and analytics | fmcg-erp-system |
| 556 | Data Catalog | AI and analytics | fmcg-erp-system |
| 558 | AI Demand Forecasting | AI and analytics | fmcg-erp-system |
| 559 | Dynamic Pricing Assistant | AI and analytics | fmcg-erp-system |
| 560 | Revenue Growth Management | AI and analytics | fmcg-erp-system |
| 561 | Price Pack Architecture | AI and analytics | fmcg-erp-system |
| 562 | AI Procurement Assistant | AI and analytics | fmcg-erp-system |
| 563 | AI Production Planner | AI and analytics | fmcg-erp-system |
| 564 | AI Sales Assistant | AI and analytics | fmcg-erp-system |
| 565 | AI Finance Assistant | AI and analytics | fmcg-erp-system |
| 566 | AI HR Assistant | AI and analytics | fmcg-erp-system |
| 567 | AI Quality Assistant | AI and analytics | fmcg-erp-system |
| 568 | AI Marketing Assistant | AI and analytics | fmcg-erp-system |
| 570 | AI Translation Platform | AI and analytics | fmcg-erp-system |
| 571 | AI Corporate Knowledge Assistant | AI and analytics | fmcg-erp-system |
| 572 | AI Agent Orchestrator | AI and analytics | fmcg-erp-system |
| 573 | Workflow Automation | AI and analytics | fmcg-erp-system |
| 574 | RPA | AI and analytics | fmcg-erp-system |
| 575 | CEO AI Dashboard | AI and analytics | fmcg-erp-system |
| 576 | CAFM | Facilities | fmcg-erp-system |
| 577 | Visitor Management | Facilities | fmcg-erp-system |
| 578 | Contractor Management | Facilities | fmcg-erp-system |
| 579 | Access Control Integration | Facilities | fmcg-erp-system |
| 580 | CCTV Management Integration | Facilities | fmcg-erp-system |
| 581 | Perimeter Security Monitoring | Facilities | fmcg-erp-system |
| 582 | Gate Pass Management | Facilities | fmcg-erp-system |
| 583 | Weighbridge Integration | Facilities | fmcg-erp-system |
| 584 | Canteen Management | Facilities | fmcg-erp-system |
| 585 | Employee Transport | Facilities | fmcg-erp-system |
| 586 | Cleaning Schedule Management | Facilities | fmcg-erp-system |
| 587 | Pest Control Management | Facilities | fmcg-erp-system |
| 588 | Parking Management | Facilities | fmcg-erp-system |
| 589 | Facility Space Planning | Facilities | fmcg-erp-system |
| 590 | Construction Project Management | Facilities | fmcg-erp-system |


## 9. Limitations

- ERP and PackLab were read for integration-relevant facts only; their own 590 coverage was not scored.
- Maturity scores are evidence-based judgements from code, tests and owner data counts; they are not measured performance.
- Rust tests and the native UI were not re-run (reasons in §6).

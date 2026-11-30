# FormuLab proposed backlog (from the POVU 590 audit)

**Proposal only.** Nothing here is added to `TASKS.md`; the owner approves first.

`TASKS.md` today has 219/219 tasks complete and no open task. So no item below duplicates an existing task: each is a new specialist gap, integration-only work, or a stop instruction for redundant development. IDs refer to `POVU_590_FORMULAB_MATRIX.csv`.

## A. Existing tasks

- None open. Completed work that covers audited capabilities is cited per ID in the matrix (`existing_task_refs`): Phases 1-14 (legacy trackers), FVL-01…FVL-11, V01-00…V01-11, REF-01.

## B. New specialist gaps (inside FormuLab scope)

Ordered by value for a non-operational factory, where development is possible without physical data.

| Key | Capability IDs | Work | Complexity | Blocker |
|---|---|---|---|---|
| GAP-01 | 064 | GHS mixture-classification assistant (additivity, concentration limits) on top of extracted supplier SDS Section 2/3 data, with a named-human verification gate | L | qualified reviewer for sign-off |
| GAP-02 | 063 | Finished-product SDS draft (16 sections) generated from the formula version, safety findings and supplier SDS facts; draft-only until a human approves | L | GAP-01 |
| GAP-03 | 070 | Fragrance allergen / IFRA limit rules inside the existing regulatory rule engine (no new module) | M | IFRA standard access |
| GAP-04 | 056 | Open patent search adapter (EPO OPS or Lens) feeding the evidence matrix as `patent` evidence; no legal conclusions | L | free EPO OPS registration key |
| GAP-05 | 060 | Lab sample registry (receipt, location, chain of custody, disposal) reusing stability sample identity | M | — |
| GAP-06 | 061 | Structured lab-notebook entry with lock + named reviewer, reusing provenance | L | — |
| GAP-07 | 011, 534 | Approval re-authentication + payload-hash signature record; optional local TOTP for administrator/approver roles | M | owner decision: is ERP e-sign the legal signature? |
| GAP-08 | 075, 112 | Efficacy and preservative-challenge test templates in test definitions, linked to claims | M | accredited lab for real results |
| GAP-09 | 073 | Scale-up checks (batch vs equipment capacity, addition/mixing time notes) using ERP work-center data | L | equipment does not exist yet |
| GAP-10 | 528 | Manual "regulation change" record that flags affected rules and formula versions for re-verification | M | — |
| GAP-11 | 055 | Licensed full-text adapter (e.g. Elsevier TDM), only if the owner confirms an institutional entitlement | M | **entitlement absent today** |
| GAP-12 | 052 | Optional read-only PubChem/CosIng identifier validation | M | — |

## C. Integration-only work (FormuLab side)

| Key | IDs / entities | Work | Complexity |
|---|---|---|---|
| INT-01 | all ERP→FL entities | Define `formulab.erp.v1` exchange JSON schema + golden-file contract tests | M |
| INT-02 | 002, 104, 140 | ERP master snapshot import (materials, suppliers, prices, FX, stock, SKUs) through Data Exchange mapping profiles + crosswalks; blank stays blank (use the blank-safe decimal path, not `decimal.ts:70`) | M |
| INT-03 | 084, 088, 093, 140, 145 | Read-only mirror mode for duplicated collections (suppliers, prices, inventory, FX, packaging, factory profile) once ERP data exists; keep local editing only for "not_verified" what-if values | M |
| INT-04 | 028, 029, 030, 037, 050, 065, 097-099 | `formulab.release.v1` signed release package: production_approved version, recipe lines, process parameters, specs, test methods, cost snapshot (as estimate), stability/lab summary, label text, approver, hash | L |
| INT-05 | 010 | Exporter refusal rules: refuse any version not `production_approved` by a named human; refuse AI candidates, drafts and supplier reference formulas; idempotency key = versionId + hash | S |
| INT-06 | 072 | Import ERP NPDPilotBatch outcome as evidence on the formula version | S |
| INT-07 | 084 | Replace local packaging BOM editing with ERP packaging BOM import keyed by ERP sku | M |
| INT-08 | 059 | Stability packaging snapshot carries ERP packaging code + PackLab revision id | S |
| INT-09 | packaging change | Impact query: versions, stability studies, claims linked to a packaging code | S |
| INT-10 | 089, 082 | Map FormuLab label review outcome to ERP artwork approval stages R&D/Regulatory | S |
| INT-11 | 519-521 | Exchange dossier status ↔ ERP RegulatoryCertificate references | S |
| INT-12 | 546 | REST connector profile for the ERP once a scoped machine token exists (token in OS keychain) | S |

## D. Integration work required in other repositories (not FormuLab tasks)

fmcg-erp-system:
- machine auth scope (`formulab.read` / `formulab.publish`) or enforced API keys;
- BOM and QC-spec bulk-import adapters;
- current purchase price view per material;
- factory cost profile entity;
- CAS/INCI or a FormuLab reference on Material;
- recipe/BOM approval types in the approval module;
- retire, or make read-only, the AI formulation generator (`backend/app/models/ai.py:101-123`).

PackLab: none required. The ERP should carry the PackLab packaging-SKU revision id and verified capacity.

## E. Redundant development — stop or do not start

- Do not extend these FormuLab collections: packaging components / packaging BOM, artwork register, supplier list, purchase prices, inventory, exchange rates, factory cost profiles (IDs 084, 088, 093, 140, 145).
- Do not build in FormuLab: production QC/LIMS, COA, CAPA beyond R&D deviations, MES/recipe execution, PLM/NPD project management, artwork design, packaging engineering, or any finance, HR, marketing, warehouse or distribution function.
- The ERP should not grow its own formulation/LLM generator, stability or SDS/GHS features.

## F. External, regulatory, physical and owner-dependent blockers

| Blocker | Affects |
|---|---|
| POVU factory not operational: no real SKUs, prices, stock, equipment, pilot batches, lab or stability results | all live integration; 057, 059, 062, 073, 074, 557 on real data |
| Paid standards (KEBS/EAS, IFRA) and named regulatory reviewer | 071, 520, 521, 070 |
| Licensed literature entitlement not available | 055 licensed full text |
| Supplier portal logins/MFA (user-attended only) | 053 |
| Owner decisions: legal e-signature, release approver, material field ownership | 011, INT-04 |

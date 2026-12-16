# FormuLab — Canonical GitHub Task State

This root `TASKS.md` is the **only authoritative project-status tracker consumed by H!veAI**.
GitHub repository metadata, the tracked branch, and this file are the project-management truth inputs.
`PROGRESS.md`, `project-control/**`, audit/log/handoff files, GitHub issues, roadmap/spec documents, and archived legacy trackers are evidence/history only and must not override this ledger.

## Project Status

- Current Milestone: ECO-03
- Current Sprint: ECO-03-S01
- Current Task: None
- Current Task Status: COMPLETE
- Next Task: None
- Required Actor: CLAUDE
- Tracking Repository: https://github.com/Sekiph82/FormuLab
- Tracking Branch: main
- Canonical Tasks URL: https://github.com/Sekiph82/FormuLab/blob/main/TASKS.md
- Blockers/Waits: None for FormuLab. ECO-03.011 closed on the FormuLab side on 2026-12-04 (D-ECO-03-2); the ECO-03 gate itself (D-ECO-03-1) is NOT closed: it still depends on PackLab PL-0503..0506, which are open and tracked in PackLab's TASKS.md. Evidence: docs/ecosystem/FORMULAB_ECO03_REHEARSAL.md, docs/screenshots/ECO-03.011-Rehearsal/, docs/screenshots/ECO-03.011-Keycloak/; ERP contract pinned at 1.6.0 (ECO-03.012); once the ERP replacement is verified, availability and packaging cost read ERP stock and packaging BOMs (ECO-03.013). ERP contract re-pinned at 1.7.0 (ECO-03.014) and 1.8.0 (ECO-03.019); ECO-03.015..018 (ERP plan M59) implemented against 1.7.0, design and as-built notes in docs/ecosystem/FORMULAB_M59_DESIGN.md

## Progress

- Total Tasks: 270
- Completed Tasks: 270
- Remaining Tasks: 0
- Completion: 100%

H!veAI derives metrics from the checkbox rows below. These summary numbers are human-readable mirrors and must remain consistent with the ledger.

## Claude Ownership

- Claude is the primary and default executor for all future FormuLab implementation work on branch `main`.
- Active backlog: REF-01 supplier reference formulations (owner request 2026-11-15).
- The completed supplier/reference-intelligence plan in `tasks.v01.md` has 164/164 completed tasks and is retained as completed V01 evidence/history.
- New implementation tasks must be added to this root `TASKS.md` on branch `main`, must name `CLAUDE` as Required Actor unless the owner explicitly overrides it, and must not create a competing task ledger.
- Claude may autonomously implement, test, review, commit, push, and advance ordered tasks under `AGENTS.md` and `CLAUDE.md`.
- V01 was merged into `main` on 2026-11-12 (MERGE-01); `main` is the single active branch and must stay releasable.

## Tracking Rules

- `[x]` = validated complete.
- `[~]` = actively in progress.
- `[ ]` = planned / pending / ready but not started.
- `[!]` = blocked.
- `Current Task` is explicit in **Project Status** and is never inferred from the first unchecked row.
- `Next Task` is explicit in **Project Status**.
- Every task ID appears exactly once in the canonical checkbox ledger.
- Milestone and sprint headings are organizational structure only; they are not counted as tasks.
- Detailed historical implementation evidence from the pre-TASKS-only tracker is preserved under `docs/migration/legacy-task-trackers/` and is non-authoritative.
- Scope/governance documents may explain a task, but task state changes only here.
- When work starts, update the selected row to `[~]` and update Project Status in the same commit.
- When independently accepted/validated complete, update the row to `[x]`, advance Project Status, and push the tracked branch.
- Do not create or revive `.hiveai` task/state/handoff/event files as a competing tracker.

## Autonomous Queue Continuation

- `Current Task` is the only task the runner may claim; `Next Task` is the next explicit queue entry. The checkbox ledger remains the complete queue and this file remains its only authority.
- Autonomous continuation is already authorized for this run. After accepting a task, update its row and all summary fields, publish the transition, then immediately claim and execute the new `Current Task`. Continue across task, sprint, and milestone boundaries; none is a stopping point.
- Before starting each task, inspect the Dashboard Owner Questions panel and its answer inbox. Process each answer exactly once: copy the exact response under `Owner Decisions` with its Q-ID and task ID, remove that Q-ID from open questions, and return its blocked task to `[ ]` / READY. Do not interrupt an unrelated task already in progress; process new answers at the next task boundary. Each open Q-ID accepts one answer.
- If a genuine human decision or action is required, record one concise question in `Questions for Şekip` and surface it in the dashboard. Mark only the task that depends on that answer `[!]` / `BLOCKED`; advance `Current Task` and `Next Task` to the next READY task that does not depend on any unanswered owner decision, and continue immediately. If that next task needs a different owner decision, record its own question, block only that task, and keep scanning the queue. Never wait for an answer while any unrelated READY task remains. When an answer arrives, record it in this file first, resolve only its matching Q-ID, and return only the affected task to the READY queue.
- At every task boundary, keep selecting the next READY task whose acceptance does not depend on any unanswered owner decision; skip every blocked task and continue even when several open questions exist. Do not stop at a task, sprint, or milestone boundary, or because an answer is pending. Wait only when the queue is empty or no READY task can proceed without pending owner input. Do not invent approval, bypass a gate, or mark blocked work complete.
- Once all checkbox tasks are `[x]`, set `Current Task: None`, `Current Task Status: COMPLETE`, and `Next Task: None` together. The task validator and queue claimant treat this as the only terminal queue state.

## Questions for Şekip

<!-- Add one line per genuine owner decision: Q-<task-id>-<sequence> | <question> | TASK: <task-id>. The dashboard answer panel reads these entries. -->
- Q-ECO-03.011-1 | ECO-03 joint acceptance needs the ERP dev environment reachable from this computer plus, entered by you (not in chat): the mock IdP token URL and a FormuLab service account (feed.read, commands.write, artifacts.write, formula_release.import) and two synthetic ERP users linked to IdP subjects. The ERP lead will say when the gate stack is up. Answered 2026-12-03: the ERP lead brought up the gate stack; rehearsal passed (FORMULAB_ECO03_REHEARSAL.md). | TASK: ECO-03.011
- Q-ECO-03.011-2 | To close the ECO-03 gate: connect FormuLab to your real company identity provider, and when PackLab PL-0503..0506 are ready, sign in to the FormuLab desktop yourself so the acceptance screens (Settings > FormuLab Server, outbox, Approval > Release to the ERP) can be captured. Answered 2026-12-04 (D-ECO-03-1): no company workforce; the owner is the only human identity in a Keycloak realm hosted by the ERP lead. | TASK: ECO-03.011


## Owner Decisions

<!-- Append processed dashboard answers here with their Q-ID and affected task before doing dependent work. -->
- D-COUNCIL-01-1 | COUNCIL-01.001 | Owner (2026-12-04), asked whether a council could decide in their place: "konseyi danisman modelinde kur". Applied as: a council of Claude reviewers (formulation chemistry, safety and regulatory, quality and laboratory, cost and supply) reviews the evidence for one approval decision of one formulation version and records an advisory recommendation, attributed to "ai:" reviewer ids and labelled advisory. The recommendation is shown next to the decision; it never approves, rejects, verifies or fills in the decision, and it is never recorded under the owner's name. The owner makes every approval.
- D-ECO-03-2 | ECO-03.011 | ERP agent on the owner's delegation (2026-12-04), option (a): close the FormuLab side in FormuLab's ledger now; the note must say plainly that gate D-ECO-03-1 still depends on PackLab PL-0503..0506, open and tracked in PackLab's TASKS.md, and must not read as if the whole gate is closed. FormuLab Server (8790) and its throwaway Postgres (55435) may be stopped and their temporary data deleted; the ERP gate stack (8270/3270, idp_gate) stays with the ERP lead.
- D-ECO-03-1 | ECO-03.011 (Q-ECO-03.011-2) | Owner (2026-12-04): "ortada gercek bir sirket ve calisanlar yok. bunu baska sekilde coz. mesela ben sana beni kullanmani oneririm. admin" Applied as: there is no company workforce to federate, so the gate does not wait for a corporate identity provider. The owner is the one real person and administrator. The gate's identity source becomes a standards-based OIDC provider on this computer whose only human account is the owner's: the owner sets its password, and Claude never sees it. Every human approval in the gate is the owner's. Steps that need a second person (a proposer who is not the decider) use a clearly labelled synthetic test account, which may propose but never approve or verify. The mechanism and the IdP it replaces are agreed with the ERP lead, who owns the gate stack. PackLab PL-0503..0506 stays a dependency.
- D-ECO-01-1 | ECO-01.020, ECO-03.011 | Owner (2026-12-03): option B, no Elsevier licence: "We have plenty of free sources. Also we loaded 3-4K real formulas into the system; those formulas are what we really need." Owner correction (2026-12-03): "yukledigim formuller gercek kaynak olarak kullanilmali. bunlar isaklamaya gerek yok, bunlar zaten herkese acik olarak firmalarin websitelerinden cekildi. o yuzden gizli degiller." Applied as: ECO-01.020 closed without a licensed adapter (open/free sources stay); the loaded formulas are the primary real source for generation and guidance. They are public supplier reference formulations, not confidential, and need no hiding in evidence or tests; they remain reference evidence, not measured validation (Scientific and data-integrity rules). FormuLab's own released formulas keep the contract's field-level secrecy toward the ERP (a product feature, unchanged). Another company's brand or product name is never presented as a POVU product: ERP-side records and fixtures keep POVU naming, and a POVU product may be modelled on a public reference formula (the ECO-03.011 rehearsal may do so).
- D-REF-01-5 | REF-01.011 | Owner (2026-11-16): test every other page with synthetic documents and data, keep them removable, report results; fix every error found and report error and fix. Applied as: synthetic records carry the SYN-TEST marker; `python scripts/dev/synthetic_test_data.py delete --apply` removes only new SYN-TEST records and files (snapshot taken before testing); night report `reports/gece-raporu-2026-11-16.md`.
- D-REF-01-4 | REF-01.015 | Owner (2026-11-16): "tum bu pdfleri kullanabilirsin. bunlar benim daha once gercek dunyada satin aldigim kitaplarin dijitallestirilmis halleri" Applied as: handbook formulas are split into one citable PDF per formula (book, SHA-256, page) by `scripts/dev/book_formulas.py`, imported from a "Handbook <title>" folder, and used by guidance only for families no supplier field formula covers (handbookOnly on the card). Pharmaceutical handbooks (Niazi, Gibson) are deferred: mg/tablet units, outside the cosmetics/home-care domain.
- D-REF-01-3 | REF-01.004, REF-01.007, REF-01.012 | Owner (2026-11-15/16): "benden onay beklemesin uygulama. o formuller gercek saha formulleri. onlarin hepsini kullanilacak hale getirecek olan sensin" and "sen tum bu urun ve formul verilerini sisteme kaydet". Applied as: Claude runs the folder imports in the app on the owner's behalf with the rights confirmation the owner gave; Claude-attributed advisory reviews make supplier formulas eligible without waiting for a person (a human decision still overrides); SDS/TDS facts stay unreviewed candidates; documents whose publisher forbids text copying are not read. Q-REF-01.004-1 resolved by this; Q-REF-01.009-1 is moot — the app's active root is `Desktop\FormuLab` (`data/master`), which already holds those collections.
- D-REF-01-2 | REF-01.014 | Owner (2026-11-15): "bu source dosyalarinin icinde yeralan formullerin hepsi sahada uygulanan gercek formuller. openalex icinde yaparak bulmaya calistigimiz formullerin hepsi aslinda burada var. o yuzden bence asil onceligimiz \"C:\Users\sekip\Downloads\Source\" klasorundeki formulasyonlar olmali. esas kaynak bu, openalex aramalari destek olarak kullanilmali." Applied as: reviewed supplier formulations drive architecture, ingredient selection and dosage ranges first; OpenAlex/literature evidence supports, explains or fills gaps. Supplier formulas stay reference evidence, not laboratory-measured validation, and Safety/Regulatory/compatibility hard gates still outrank them.
- D-REF-01-1 | REF-01.007, REF-01.013 | Owner (2026-11-15): "insan tarafindan inceleme kismini sen yap. tum formul pdflerinden sadece formulleri cikarip bu uygulamada kullanabilecegimiz bir formata cevirmeliyiz. urun ailesi okuma isini cozmeliyiz. aktif malzeme listesini de bu formullerden cikarmaliyiz tek tek" Applied as: Claude reviews reference-formulation families and lines and records each decision as an AI review attributed to Claude, never to the owner or another human; AI-reviewed reference formulas feed only advisory reference priors and are labeled as such on cards; a human decision always overrides; regulated, safety and approval gates keep requiring a named human; materials derived from formulas enter Material Master as unverified candidates. Undownloadable supplier documents (Seppic professional access, Dow sign-in) are out of scope.
- Q-FVL-11.005-1 | FVL-11.005 | Switch to the new formulation UI as the v1 default. Do not keep both UIs as a permanent user-selectable choice. Retain the existing/legacy UI only as a temporary compatibility bridge or redirect for historical deep links and workflows that are not yet fully mapped. After FVL-11 acceptance confirms feature parity and historical-project access, the new workspace-based UI should be the single default v1 experience. Do not delete historical data, audit evidence, or compatibility routes merely to simplify the UI.
- Q-FVL-11.011-1 | FVL-11.011 | o exe dosyasi projenin en son guncel halini acmali her seferinde. buna gore ayarla
- Q-HARD-01.001-1 | HARD-01.001 | Evet, kur

## Tasks

Sprint grouping below is a management-only organization of the existing frozen task scope. It does not create new product scope or new task IDs.

# FVL-01

## Sprint FVL-01-S01 — Research & evidence foundation
- [x] FVL-01.001 — Zero-LLM formulation generation
- [x] FVL-01.002 — Deterministic requirement parsing
- [x] FVL-01.003 — Hybrid literature discovery and OA resolution
- [x] FVL-01.004 — CanonicalPaper deduplication and provenance
- [x] FVL-01.005 — Full-text acquisition gate and research-corpus policy
- [x] FVL-01.006 — Evidence extraction and A-E evidence classes
- [x] FVL-01.007 — Concentration evidence resolution hierarchy and plausibility gate

## Sprint FVL-01-S02 — Generation & engineering intelligence
- [x] FVL-01.008 — Multi-alternative architecture generation baseline
- [x] FVL-01.009 — Manufacturing Procedure generation
- [x] FVL-01.010 — Critical Parameters with target vs hard-limit distinction
- [x] FVL-01.011 — Equipment derivation and availability matching
- [x] FVL-01.012 — Deterministic Safety intelligence
- [x] FVL-01.013 — Deterministic Regulatory intelligence
- [x] FVL-01.014 — Decision traceability
- [x] FVL-01.015 — Structured evidence-gap analysis

## Sprint FVL-01-S03 — UX, reporting & release closure
- [x] FVL-01.016 — Evidence & Sources UI
- [x] FVL-01.017 — Dedicated formulation report generation
- [x] FVL-01.018 — Historical session compatibility
- [x] FVL-01.019 — Full regression suite green
- [x] FVL-01.020 — Fresh desktop build and shortcut verification
- [x] FVL-01.021 — GitHub commit/push state verified

# FVL-02

## Sprint FVL-02-S01 — Dynamic alternative-count engine
- [x] FVL-02.001 — Define requested formula-count contract, min 3 / max 7 / default 3
- [x] FVL-02.002 — Validate requested formula count in the Python pipeline
- [x] FVL-02.003 — Generalize strategy derivation from fixed 3 to requested N
- [x] FVL-02.004 — Generalize deterministic solver loop to N cards
- [x] FVL-02.005 — Generalize cross-formula diversity pressure across N versions
- [x] FVL-02.006 — Generalize diversity report and distinct architecture count to N
- [x] FVL-02.007 — Architecture-uniqueness enforcement without near-duplicate padding
- [x] FVL-02.008 — Return fewer than requested alternatives honestly when only M are defensible
- [x] FVL-02.009 — Below-3 defensible alternatives produce an explicit insufficient outcome
- [x] FVL-02.010 — Remove hardcoded v1/v2/v3 branching from card collection logic

## Sprint FVL-02-S02 — Persistence, bridge & UI generalization
- [x] FVL-02.011 — Session persistence supports 3–7 cards
- [x] FVL-02.012 — Rust bridge passes N cards generically
- [x] FVL-02.013 — TypeScript card types and consumers support arbitrary N
- [x] FVL-02.014 — Dynamic version selector driven by returned card count
- [x] FVL-02.015 — Responsive 3–7 version selector layout
- [x] FVL-02.016 — Version switching and selected-ingredient reset generalized to N
- [x] FVL-02.017 — All version-scoped tabs read the active card generically
- [x] FVL-02.018 — Download Report generalized to N formulas
- [x] FVL-02.019 — Backward compatibility for existing 3-version historical sessions

## Sprint FVL-02-S03 — Boundary tests & real acceptance
- [x] FVL-02.020 — Parametrized pytest coverage for N=3..7
- [x] FVL-02.021 — Boundary tests for requests below 3 and above 7
- [x] FVL-02.022 — Test fewer-than-requested scientifically defensible alternatives
- [x] FVL-02.023 — Frontend Vitest coverage for dynamic selector and backward compatibility
- [x] FVL-02.024 — Real disposable zero-LLM acceptance test at a non-default N

# FVL-03

## Sprint FVL-03-S01 — Single-authority platform integration
- [x] FVL-03.001 — Audit Material Master ↔ candidate-pool integration seam
- [x] FVL-03.002 — Feed canonical Material Master into candidate pool with real material identity
- [x] FVL-03.003 — Route real cost behavior through the existing Cost Engine
- [x] FVL-03.004 — Route inventory feasibility through canonical InventoryRecord semantics
- [x] FVL-03.005 — Use existing Advanced Optimizer as optional post-generation refinement
- [x] FVL-03.006 — Use existing material substitution engine, never duplicate substitution scoring
- [x] FVL-03.007 — Use existing system substitution engine at formula level
- [x] FVL-03.008 — Make the existing Compatibility Engine authoritative for generated formulas
- [x] FVL-03.009 — Make the existing Safety Engine authoritative and retire duplicate pipeline verdict logic
- [x] FVL-03.010 — Make the Kenya/EAC Regulatory Engine authoritative and retire duplicate pipeline verdict logic
- [x] FVL-03.011 — Preserve supplier/material/safety/regulatory/compatibility provenance end to end
- [x] FVL-03.012 — Integration acceptance proving one authoritative result per domain

## Sprint FVL-03-S02 — Scientific formulation intelligence
- [x] FVL-03.013 — Scientific full-formulation extraction
- [x] FVL-03.014 — Scientific formulation experimental-outcome linking
- [x] FVL-03.015 — Scientific architecture candidate seeding
- [x] FVL-03.016 — Scientific architecture adaptation traceability
- [x] FVL-03.017 — Scientific-vs-rule architecture selection
- [x] FVL-03.018 — Evidence & Sources scientific formulation detail UI

# FVL-04

## Sprint FVL-04-S01 — Canonical Data Exchange onboarding
- [x] FVL-04.001 — Confirm material-master import template covers generation requirements
- [x] FVL-04.002 — Confirm supplier import and supplier-material link paths
- [x] FVL-04.003 — Confirm TDS metadata/document import path
- [x] FVL-04.004 — Confirm SDS metadata/document import path
- [x] FVL-04.005 — Confirm specifications import path
- [x] FVL-04.006 — Confirm price-history import feeds canonical Cost Engine
- [x] FVL-04.007 — Confirm inventory import feeds canonical availability engine
- [x] FVL-04.008 — Confirm exchange-rate import feeds canonical Cost Engine
- [x] FVL-04.009 — Confirm process-parameter import path for Manufacturing Procedure
- [x] FVL-04.010 — Regulatory rule/evidence import preserves unverified state
- [x] FVL-04.011 — Extend template registry only for proven missing mappings
- [x] FVL-04.012 — Real sample-file acceptance per confirmed/extended template

## Sprint FVL-04-S02 — External connector foundation
- [x] FVL-04.013 — External Source Connector Contract
- [x] FVL-04.014 — Generic File Connector
- [x] FVL-04.015 — Source Schema Discovery
- [x] FVL-04.016 — Mapping Profile Model
- [x] FVL-04.017 — External ID Crosswalk Registry
- [x] FVL-04.018 — Transformation / Unit / Enum Mapping

## Sprint FVL-04-S03 — Enterprise migration bridge & acceptance
- [x] FVL-04.019 — Formula / Recipe Relationship Import
- [x] FVL-04.020 — Laboratory / Test Result Relationship Import
- [x] FVL-04.021 — Generic Database Read Connector
- [x] FVL-04.022 — REST API Connector Contract
- [x] FVL-04.023 — Incremental Re-import / Conflict Handling
- [x] FVL-04.024 — Connector → Existing Data Exchange Bridge
- [x] FVL-04.025 — Customer Migration Acceptance Fixture
- [x] FVL-04.026 — Human-readable literature & formulation artifact naming convention

# FVL-05

## Sprint FVL-05-S01 — Dataset schema & lineage
- [x] FVL-05.001 — Define dataset schema version + feature schema version
- [x] FVL-05.002 — Row/entity lineage model with exact source-record IDs

## Sprint FVL-05-S02 — Historical source extractors
- [x] FVL-05.003 — Extractor: formula version + exact composition + materials + properties + product family
- [x] FVL-05.004 — Extractor: process plan + actual process observations
- [x] FVL-05.005 — Extractor: LaboratoryTrial + TestResult
- [x] FVL-05.006 — Extractor: stability studies/results
- [x] FVL-05.007 — Extractor: DOE studies/runs/observations
- [x] FVL-05.008 — Extractor: corrective actions, cost snapshots, packaging/context, environmental/test conditions

## Sprint FVL-05-S03 — Feature normalization & targets
- [x] FVL-05.009 — Normalization: units, categorical, numeric; missing stays missing
- [x] FVL-05.010 — Exact target-variable definitions per product family / measured response

## Sprint FVL-05-S04 — Reproducibility, partitioning & regression
- [x] FVL-05.011 — Dataset hash/fingerprint + reproducible rebuild from source records
- [x] FVL-05.012 — Train/validation/test partition rules with leakage prevention
- [x] FVL-05.013 — Immutable historical linkage; dataset build never mutates a source record
- [x] FVL-05.014 — Regression tests: rebuild determinism, missing-value handling, leakage checks, lineage round-trip

# FVL-06

## Sprint FVL-06-S01 — Measured-response domain model
- [x] FVL-06.001 — Define structured measured-response schema
- [x] FVL-06.002 — Define spectrophotometric/detergent-performance metric schema
- [x] FVL-06.003 — Raw measurement + normalized-performance field only when deterministic normalization exists
- [x] FVL-06.004 — Raw-file attachment/provenance linkage
- [x] FVL-06.005 — Measured-response linkage fields for formula version, trial, sample, test definition, timestamps

## Sprint FVL-06-S02 — Instrument ingestion & dataset integration
- [x] FVL-06.006 — CSV/Excel instrument import through existing Data Exchange
- [x] FVL-06.007 — Instrument-import validation rules for units and linkage
- [x] FVL-06.008 — Reuse existing Data Exchange import-history/commit lifecycle
- [x] FVL-06.009 — Feed instrument/performance data into FVL-05 dataset extractors
- [x] FVL-06.010 — Real sample instrument-export acceptance test

# FVL-07

## Sprint FVL-07-S01 — Eligibility & feature engineering
- [x] FVL-07.001 — Eligibility: minimum dataset size and target-observation thresholds
- [x] FVL-07.002 — Eligibility: missing-data rules and applicability-domain requirements
- [x] FVL-07.003 — Explicit INSUFFICIENT_DATA outcome below threshold
- [x] FVL-07.004 — Feature generation: composition + material/property features with provenance
- [x] FVL-07.005 — Feature generation: process + test-context + product-family features
- [x] FVL-07.006 — Optional reproducible interaction features

## Sprint FVL-07-S02 — Training, model selection & registry
- [x] FVL-07.007 — Baseline models before ML candidates
- [x] FVL-07.008 — Prediction-model comparison with train/validation/test split and recorded seeds
- [x] FVL-07.009 — Hyperparameter recording with no fabricated result
- [x] FVL-07.010 — Evaluation metrics, held-out performance vs baseline, failure thresholds and acceptance policy
- [x] FVL-07.011 — Model registry with dataset hash, schema version, algorithm, params, metrics and checksums

## Sprint FVL-07-S03 — Prediction serving & acceptance
- [x] FVL-07.012 — Prediction API with exact formula/version lineage and uncertainty where supported
- [x] FVL-07.013 — Applicability-domain warning / out-of-domain refusal
- [x] FVL-07.014 — Hard rule: prediction cannot override regulatory/safety
- [x] FVL-07.015 — Per-product-family, per-target model training
- [x] FVL-07.016 — Regression + acceptance tests for eligibility, model selection, registry and OOD refusal

# FVL-08

## Sprint FVL-08-S01 — Performance ranking & optimizer integration
- [x] FVL-08.001 — Ranking model keeps performance, uncertainty, cost, availability, compatibility, safety, regulatory, manufacturing and evidence dimensions separate
- [x] FVL-08.002 — Hard rule: Safety/Regulatory FAIL cannot be outweighed by predicted performance
- [x] FVL-08.003 — Missing or out-of-domain prediction never masquerades as validated zero
- [x] FVL-08.004 — Cost dimension sourced only from existing Cost Engine
- [x] FVL-08.005 — Optimization pass reuses existing Advanced Optimizer

## Sprint FVL-08-S02 — Explainability, audit & acceptance
- [x] FVL-08.006 — UI explains ranking by per-dimension breakdown
- [x] FVL-08.007 — Persistence + audit trail for every ranking input
- [x] FVL-08.008 — Regression acceptance: Safety-FAIL alternative never outranks a passing one

# FVL-09

## Sprint FVL-09-S01 — Experiment recommendation engine
- [x] FVL-09.001 — Candidate experiment-space definition over existing formula/DOE model
- [x] FVL-09.002 — Feasibility filtering for materials and manufacturing
- [x] FVL-09.003 — Safety/regulatory hard-exclusion filtering
- [x] FVL-09.004 — Uncertainty + defensible acquisition criterion
- [x] FVL-09.005 — Diversity + estimated experiment cost where real cost data exists

## Sprint FVL-09-S02 — DOE/laboratory execution loop
- [x] FVL-09.006 — DOE integration: recommendation ranking + rationale in existing workflow
- [x] FVL-09.007 — Human selection required; no automatic lab execution
- [x] FVL-09.008 — Create/link real LaboratoryTrial or DOE run from accepted recommendation
- [x] FVL-09.009 — Completed-experiment ingestion triggers versioned model retraining
- [x] FVL-09.010 — Regression test: unperformed recommendation is never labeled validated

# FVL-10

## Sprint FVL-10-S01 — Closed-loop lineage foundation
- [x] FVL-10.001 — ID/provenance model spanning the full laboratory-feedback chain
- [x] FVL-10.002 — Immutable references; later stages cite and never rewrite earlier records
- [x] FVL-10.003 — Version relationships across formula, trial, result, dataset, model, prediction and recommendation
- [x] FVL-10.004 — Corrective-action-derived draft linkage
- [x] FVL-10.005 — DOE-derived draft linkage
- [x] FVL-10.006 — Phase-14-generated draft linkage to generation session

## Sprint FVL-10-S02 — Model/retraining/UI linkage & gates
- [x] FVL-10.007 — Prediction source-model linkage
- [x] FVL-10.008 — Retraining lineage linking new data to model version
- [x] FVL-10.009 — UI navigation across the full chain + audit trail view
- [x] FVL-10.010 — Failure/retry behavior and human gates; no model may rewrite laboratory results

# FVL-11

## Sprint FVL-11-S01 — Integrated acceptance
- [x] FVL-11.001 — Acceptance matrix across genuinely different product families
- [x] FVL-11.002 — Full-chain acceptance run 1 through report
- [x] FVL-11.003 — Full-chain acceptance run 2 through lab, model, active learning and retraining
- [x] FVL-11.004 — Backward compatibility for historical sessions
- [x] FVL-11.005 — Old vs new formulation UI decision after acceptance proof
- [x] FVL-11.006 — Authorization/role and approval gates re-verified; no AI auto-approval
- [x] FVL-11.007 — Zero-LLM formulation regression re-confirmed
- [x] FVL-11.008 — Data integrity + backup/restore re-verified for new record types

## Sprint FVL-11-S02 — Regression, installer & v1 closure
- [x] FVL-11.009 — Full regression suite across Python, Rust, Vitest, TypeScript, ESLint and diff check
- [x] FVL-11.010 — Fresh installer build: formulab.exe + MSI/NSIS
- [x] FVL-11.011 — Desktop FormuLab.lnk verification against fresh build
- [x] FVL-11.012 — GitHub branch state confirmed with no outstanding blocking issue
- [x] FVL-11.013 — Current handoff updated to closure state
- [x] FVL-11.014 — Explicit FormuLab v1 COMPLETE declaration after every prior task is complete

# DEVX-01

## Sprint DEVX-01-S01 — Governed Codex automation and dashboard
- [x] DEVX-01.001 — Define sequential Codex automation and owner-intervention gates
- [x] DEVX-01.002 — Implement TASKS-driven sequential Codex runner guidance
- [x] DEVX-01.003 — Implement read-only all-project Codex dashboard on 127.0.0.1:9000
- [x] DEVX-01.004 — Add dashboard owner Q&A, run milestone acceptance and clean task-owned resources
- [x] DEVX-01.005 — Recover dashboard data after transient Codex App Server disconnects
- [x] DEVX-01.006 — Curate the dashboard project list and link selected GitHub repositories
- [x] DEVX-01.007 — Add persistent light and dark dashboard themes

# HARD-01

## Sprint HARD-01-S01 — V01 review hardening
Scope: defects confirmed in code by the 2026-11-10 read-only V01 review. Reported items verified as non-defects (Windows Python discovery, ja/ko/zh-Hans plural keys, findpapers lazy import, simple-optimizer LP cancel, per-platform uv fetch, region_profiles fallback) are excluded.
- [x] HARD-01.001 — Bound the formulation pipeline subprocess with a wall-clock deadline and kill it on expiry
- [x] HARD-01.002 — Enforce a Content Security Policy for the desktop webview without breaking previews, OCR, exports or IPC
- [x] HARD-01.003 — HARD-01 closure: targeted regression, desktop verification and push

# REL-01

## Sprint REL-01-S01 — Release EXE refresh
Owner decision Q-FVL-11.011-1 requires the desktop EXE to open the latest project state; it still opened the 2026-10-28 build after HARD-01.
- [x] REL-01.001 — Rebuild the release EXE from V01 HEAD and verify FormuLab.lnk opens it

# REV-01

## Sprint REV-01-S01 — Verified deep review
Every reported finding must be reproduced in code (and by test where possible) before it becomes a task; unverified claims are recorded as excluded.
- [x] REV-01.001 — Verified deep code review of V01; open each confirmed defect as its own task

## Sprint REV-01-S02 — Confirmed defect fixes
Review evidence (2026-11-12): pytest 458/458, cargo 409/409, vitest src/lib 1012/1012, tsc 0, eslint 0 errors, IPC contract 0 unregistered commands / 0 argument mismatches. Excluded as unconfirmed or by design: `check_for_update` arbitrary https endpoint, `cleanup_old_data_location` ancestor paths (admin-only, UI-guarded), unauthenticated schema-meta writers, token-less sqlite connector reads (webview trusted by design).
- [x] REV-01.002 — Reject drive-prefix, empty and dot ids before deleting or writing session and formulation directories
- [x] REV-01.003 — Fail master-data writes when the existing collection cannot be read instead of overwriting it
- [x] REV-01.004 — Stop the pipeline crash when a non-canonical water name wins the solvent role
- [x] REV-01.005 — Build literature queries from the product description instead of the raw category key
- [x] REV-01.006 — Send non-English regulated requests to human review and stop substring false refusals
- [x] REV-01.007 — Enforce the forced password change with a self-service password change
- [x] REV-01.008 — Revoke a user's sessions when an administrator resets the password
- [x] REV-01.009 — Keep blank material prices blank in the cost optimizer
- [x] REV-01.010 — Preserve non-ASCII product names in literature queries and session slugs
- [x] REV-01.011 — Report targetActiveMatter and packagingType as uninterpreted instead of dropping them silently
- [x] REV-01.012 — Show load errors instead of empty lists and end the stuck connections spinner
- [x] REV-01.013 — Remove the plain-text provider API key from localStorage and the pipeline payload
- [x] REV-01.014 — Small hardening: atomic identity migration, fail-closed session RNG, support-bundle auth, bounded attachment read, missing action keys, flaky test timeouts, atomic formula index
- [x] REV-01.015 — REV-01 closure: regression, release EXE rebuild and push

# PORT-01

## Sprint PORT-01-S01 — Stable release fixes
Owner instruction (2026-11-12): port the REV-01 defect fixes to `main`, the investor version. HARD-01 stays V01-only (owner declined on 2026-11-10). `main`'s own ledger is not modified.
- [x] PORT-01.001 — Port the REV-01 defect fixes to main and verify them there

# MERGE-01

## Sprint MERGE-01-S01 — Consolidate V01 into main
Owner instruction (2026-11-12): merge V01 completely into `main`, make `main` the active branch, and leave V01 ready for the owner to delete manually.
- [x] MERGE-01.001 — Merge V01 into main, repoint governance to main, and leave V01 safe to delete

# REF-01

## Sprint REF-01-S01 — Supplier reference formulations reach generation
Owner request (2026-11-15, extended same day to all raw-material documents and every formula PDF not yet in the system): import the new supplier formulas in `C:\Users\sekip\Downloads\Source` and make the whole reference-formulation path work. Verified state: 4,872 imported records, only 2 have ingredient lines (15 lines, both Croda); no normalizations, no reviews; New Request reports `eligibleFormulaCount: 0`. The human-review gate stays: software proposes, a named reviewer accepts (batch tools reduce effort, they do not decide).
- [x] REF-01.001 — Extract ingredient tables from Dow, Croda, Evonik, Clariant and Seppic formulation PDFs, proven on real PDF fixtures
- [x] REF-01.002 — Import structured supplier sources (Seppic JSON/CSV indexes) as evidence-backed reference records
- [x] REF-01.003 — Shared product-family taxonomy and review-required family candidates from verified source categories
- [x] REF-01.004 — Folder import of Downloads Source: re-parse the 2,430 known formula PDFs by hash, add the 113 new ones, and report coverage
- [x] REF-01.005 — Persist automatic normalization with canonical-chemistry candidates for every imported line
- [x] REF-01.006 — Canonical-chemistry review items in the reference review screen
- [x] REF-01.007 — Claude-attributed AI review of every extracted family and line, advisory-only, with human override
- [x] REF-01.008 — Taxonomy-based product-family matching in the prior adapter and generation context
- [x] REF-01.009 — Link reviewed canonical chemistry to Material Master materials in the active data root
- [x] REF-01.010 — End-to-end acceptance: real supplier PDFs reach a New Request with eligibleFormulaCount above zero
- [x] REF-01.012 — Import the 1,704 unique raw-material documents (SDS, TDS, specifications, GHS, regulatory, brochures) with SDS extraction and product-card links
- [x] REF-01.013 — Unverified Material Master candidates built one by one from every extracted formula line, linked to raw-material documents
- [x] REF-01.014 — Make the supplier formulation corpus the primary source for formula architecture and dosage; literature search becomes supporting evidence
- [x] REF-01.015 — Import owner-purchased formulation handbooks (Flick Vol 2: 1,847 formulas) as gap-filling reference formulas
- [x] REF-01.016 — Read every formula PDF the corpus holds: Clariant "Weight -%" and INCI-only cards, one record per brochure formula, and show the formula PDFs behind each New Request ingredient
- [x] REF-01.017 — Read formula PDFs the layout parser cannot (scanned cards, image tables) from a local, offline MinerU run, under their own parser version; batch formula saves per PDF
- [x] REF-01.018 — Read the remaining unread formula PDFs (reader fallback when layout gives no lines, more amount headers, transposed/headerless reader tables with a closes-to-100 gate; parser v8/v9); PDF/DOCX formulation reports; scrollable app pages and supplier formula list
- [x] REF-01.019 — Open Reference Formulas in seconds (memoized source validation, one corpus load, paged list), append-only formula/normalization writes with crash journal, printed material names cleaned and one material per printed product, legacy workspace merged and data-location warning cleared, Python caches kept out of installers
- [x] REF-01.020 — Scanned formula cards read column by column (trade name / INCI / function split, card title rows dropped, MinerU v10, 109 PDFs re-imported); SYN-TEST and older test records removed with backup
- [x] REF-01.011 — REF-01 closure: regression, release EXE rebuild and push

## Sprint ECO-01-S01 — Stabilization and specialist gaps (FL-FIX)
Owner mandate (2026-11-30): `docs/ecosystem/POVU_CLAUDE_EXECUTION_HANDOFF.md` (FormuLab) and the ERP lead mandate in fmcg-erp-system. Audit inputs: `docs/audits/FORMULAB_PROPOSED_BACKLOG.md`, `docs/audits/FORMULAB_ERP_INTEGRATION_AUDIT.md` (commit `570da47`). Stabilize and close local specialist gaps before any live integration. Live acceptance that needs ERP data, equipment, paid standards, entitlements or a qualified reviewer stays external and is recorded per task.
- [x] ECO-01.001 — Reconcile the mandate and audit backlog with this ledger; reproduce each claimed defect against current source and record which are confirmed, already fixed or unconfirmed
- [x] ECO-01.002 — Run the previously skipped Rust suite (`cargo test --release`): 421 passed at `5f5ce35` (signed-in screen checks moved to ECO-01.021: a QA identity needs an administrator, not the owner's password)
- [x] ECO-01.003 — Blank stays blank: no import or cost path turns a missing decimal into zero
- [x] ECO-01.004 — Units of measure and currency codes: one validated vocabulary and explicit conversion, no silent mismatch
- [x] ECO-01.005 — Immutable published content hash for every formulation version (distinct from the generated-candidate fingerprint), verified on read
- [x] ECO-01.006 — Approval provenance: approval records bind user, role, time, reason and the version content hash
- [x] ECO-01.007 — Approval re-authentication and optional TOTP MFA for approver and administrator roles; internal signature evidence (not a legal e-signature claim)
- [x] ECO-01.008 — Historical price, FX and cost snapshots stay immutable and reproducible after later price changes
- [x] ECO-01.009 — Freeze duplicate commercial collections (suppliers, purchase prices, inventory, FX, factory profiles, packaging BOM, artwork) as pending ERP ownership; crosswalk mapping and import conflict handling verified
- [x] ECO-01.010 — Chemical identifier validation (CAS and EC check digits, INCI/CAS consistency) with optional read-only public lookups
- [x] ECO-01.011 — GHS mixture classification assistant from supplier SDS data with qualified human approval
- [x] ECO-01.012 — Finished-product 16-section SDS draft from a formulation version, draft-only until a qualified human approves
- [x] ECO-01.013 — Fragrance allergen and IFRA limit rules in the regulatory rule engine behind a rights and standards gate
- [x] ECO-01.014 — Patent search through a legitimate public API or an account-gated adapter, feeding the evidence matrix without legal conclusions
- [x] ECO-01.015 — Laboratory sample register: receipt, location, chain of custody and disposal
- [x] ECO-01.016 — Electronic lab notebook entries with lock and named reviewer
- [x] ECO-01.017 — Efficacy and preservative challenge test templates linked to claims
- [x] ECO-01.018 — Engineering scale-up checks against explicit equipment constraints (fixtures until ERP equipment data exists)
- [x] ECO-01.019 — Regulatory change records that flag affected rules and formulation versions for re-verification
- [x] ECO-01.020 — Licensed full-text (Elsevier/ScienceDirect) adapter — closed: no licensed Elsevier access; owner decision (2026-12-03, D-ECO-01-1): not needed, open/free sources and the owner's loaded formulas are used instead
- [x] ECO-01.021 — ECO-01 closure: regression, real UI checks of signed-in screens with an administrator-created QA identity, release build and push

## Sprint ECO-02-S01 — FormuLab Server and multi-user operation (FL-SERVER)
Company-hosted specialist service and central store reusing the existing headless engines (Python `run_cli.py`, PuLP optimizer, UI-independent `packages/shared` engines). No shared writable folders, no duplicate engines, no runtime dependency installs.
- [x] ECO-02.001 — Server architecture, logical data ownership and pinned dependencies (no runtime pip installs; reproducible build)
- [x] ECO-02.002 — Headless job runner around the existing engines: queue, progress, cancellation, versioned results, runs with every desktop off
- [x] ECO-02.003 — Central database for formulations, versions, laboratory, samples, ELN, stability and regulatory records with migrations
- [x] ECO-02.004 — Secure server API: bearer authentication, server-enforced roles, company scope, access log
- [x] ECO-02.005 — Shared validation used by both desktop and server (extract only what the server needs)
- [x] ECO-02.006 — Desktop client mode: device and user identity, protected local cache, durable command queue, safe reconnection
- [x] ECO-02.007 — Multi-user collaboration: immutable revisions, conflict branches, draft permissions
- [x] ECO-02.008 — Non-destructive migration of existing local records into the central store with validation and rollback
- [x] ECO-02.009 — Portable container deployment, backup/restore and GitHub-blocked install of the server
- [x] ECO-02.010 — ECO-02 acceptance: two workstations (laboratory and production) plus server jobs with every desktop off

## Sprint ECO-03-S01 — ERP integration (FL-INTEGRATION)
Consumes the ERP lead's pinned contract v1 (fmcg-erp-system `contracts/`, `docs/ecosystem/`). FormuLab never edits the ERP repository; discrepancies and dependency status go to the ERP lead through `docs/ecosystem/FORMULAB_HANDOFF_STATUS.md`.
- [x] ECO-03.001 — Pin and review ERP contract v1 (version and hash) against FormuLab schemas — pinned povu-ecosystem 1.2.1 / f43902fe…bc3bc (fmcg-erp-system 7ab5d8b7; earlier 1.2.0, 1.1.0 and 1.0.0), hashes reproduced; discrepancies in docs/ecosystem/FORMULAB_HANDOFF_STATUS.md
- [x] ECO-03.002 — Corporate identity: desktop PKCE sign-in against the company IdP, service account for the server — verified against a mock IdP; acceptance with the company's real IdP waits on the owner
- [x] ECO-03.003 — ERP master-data read projections (UUID, SKU, material, supplier, price, stock, FX, BOM) from the change feed and snapshot into the local cache
- [x] ECO-03.004 — Authorized commands to ERP (supplier, price and BOM changes; stock adjustments as ledger movements) with idempotency, expected version and re-authorization
- [x] ECO-03.005 — Publish FormuLab-owned chemical data and approval events — per the ERP lead (2026-12-03) through the formula release: approved SDS as an ERP artifact (kind sds), approval in formula_release.approval; FormuLab feed is a v2 candidate
- [x] ECO-03.006 — ERP-callable specialist services with service tokens: discovery, search, optimization, compatibility, safety, substitution, research, laboratory, stability, regulatory
- [x] ECO-03.007 — Formulation release package: stable IDs, canonical content hash, evidence, named human approval, revocation and supersession
- [x] ECO-03.008 — ERP pilot feedback and PackLab approved packaging revisions (via ERP) with impact flags on stability and claims — per the ERP lead both are outside contract v1: impact flags from ERP packaging_item versions, pilot feedback and ERP decisions recorded by hand (v2 candidates)
- [x] ECO-03.009 — Deprecate duplicate commercial editing after verified synchronized replacements
- [x] ECO-03.010 — Enterprise installer and update, private deployment and GitHub-blocked tests
- [x] ECO-03.011 — ECO-03 acceptance: ERP plus two FormuLab clients, both directions, GUI evidence — FormuLab side only (D-ECO-03-2): rehearsal both directions, then under the ERP lead's Keycloak realm "povu" the owner approved proposal 55973bb4 in the ERP, FormuLab applied it, and the owner's own FormuLab sign-in and screens were captured; the gate (D-ECO-03-1) still waits on PackLab PL-0503..0506, open in PackLab's TASKS.md
- [x] ECO-03.012 — Re-pin ERP contract to povu-ecosystem 1.6.0 / 45ffcb34…17bd4 (fmcg-erp-system 2ce2e06b, hash reproduced, 34 files) and keep the new bom, bom_line, lot and stock_balance feed entities as read-only server projections; PackLab-only entities stay ignored; local inventory and packaging BOM editing stays until consumers read them (docs/ecosystem/FORMULAB_HANDOFF_STATUS.md)
- [x] ECO-03.013 — Availability and packaging BOMs read the ERP once its replacement is verified: ERP stock_balance (with lot, warehouse, material unit) becomes FormuLab inventory and an ERP fill profile (filling_target) with its packaging BOM and lines becomes a FormuLab packaging BOM, linked through active crosswalks only; records missing a quantity, unit, fill or line are skipped, never filled in; local inventory and packaging BOM editing retires (packages/shared/src/engine/erpStockAndBoms.ts, apps/desktop/src/lib/masterdata.ts)
- [x] ECO-03.014 — Pin ERP contract 1.7.0 (0f1767cf…edfef, fmcg-erp-system 4ce46fc7, hash reproduced over 43 files); keep pilot_batch_result, formula_release_decision, coa_result and product_release_spec as projections; acknowledge applied feed sequences (POST /sync/feed/ack, best effort); validate the 1.7.0 stock reason codes and formula_release.stability_result against the contract fixtures
- [x] ECO-03.015 — Lab sample draws (LAB_SAMPLE) and lab trial/stability consumption (LAB_TRIAL, STABILITY) sent to the ERP as contract 1.7.0 stock.movement commands from ERP stock rows in Materials > Inventory (out, from the ERP lot, in the material's ERP unit; trial/study id required); pending_approval with the ERP approval_request_id is shown as waiting for QC approval; FormuLab stock changes only with the ERP's (packages/shared/src/engine/labMovement.ts, apps/desktop/src/components/inventory/LabMovementDialog.tsx)
- [x] ECO-03.016 — Pilot batch results and the ERP's decision on an imported release (contract 1.7.0 pilot_batch_result, formula_release_decision) shown with the release, matched only by the echoed release_id and read from the projections (newer ERP versions replace older; history kept); unmatched release_ids listed at GET /v1/erp/releases/unmatched; shown as ERP production evidence, not a laboratory result; the release, its events and the manual ECO-03.008 entries are unchanged; visible to production engineering, laboratory and production approvers (apps/server/src/erp/releases.ts, apps/desktop/src/components/formula/ErpProductionRecords.tsx)
- [x] ECO-03.017 — Reviewed stability studies sent to the ERP as contract 1.7.0 formula_release.stability_result, keyed by the release of the study's saved version (draft-sourced or unreleased studies refused, study must be completed or failed); only reviewed, current results go (left-out count shown); values as measured, codes never rewritten; the sender (stability approver, company IdP subject) attests the review and states conclusion and shelf life; the ERP's answer is shown (packages/shared/src/engine/stabilityErpResult.ts, apps/desktop/src/components/formula/StabilityErpCard.tsx)
- [x] ECO-03.018 — Availability follows the ERP's lot qc_status (else the stock balance's) and retest (retest_overdue, or retest_date before today); absent fields keep the earlier rule; a lot with an ERP CoA result is CoA received; supplier CoA results and finished-product release specs shown read-only in Materials > Inventory; ERP pilot results and decisions recorded as pilot_feedback / erp_decision release events with source erp, once per ERP version; SDS artifact carries language and revision_date (packages/shared/src/engine/erpStockAndBoms.ts, apps/server/src/erp/sync.ts, apps/desktop/src/components/inventory/ErpQualityRecords.tsx)
- [x] ECO-03.019 — Pin ERP contract 1.8.0 (b730ae4c…2a2, fmcg-erp-system 846fba0c, 44 files reproduced); a changed stability study the ERP already recorded is sent as a correction under <study id>.rN with supersedes_study_id naming the newest recorded send, a refused send goes again under the same ids, an unchanged study offers no send; stability sends gated on stability approve alone so quality and research managers can send (packages/shared/src/engine/stabilityErpResult.ts, apps/desktop/src/components/formula/StabilityErpCard.tsx, apps/server/src/app.ts)

# COUNCIL-01

## Sprint COUNCIL-01-S01 — Advisory AI approval council
Owner decision D-COUNCIL-01-1. Advisory only: the council's records never count as a human review or approval.
- [x] COUNCIL-01.001 — Advisory AI approval council: recommendations on approval decisions, recorded and shown, never approving — docs/APPROVAL_COUNCIL.md; the owner's data has no saved version up for approval yet, so the first council run waits for one

## Historical Detail & Evidence

The verbose pre-migration tracker, dependency tables, acceptance notes, corrective-cycle history, and evidence are preserved under:

- `docs/migration/legacy-task-trackers/formulab-pre-M21.md`
- `docs/migration/legacy-task-trackers/`

Those files are historical evidence only. They are not alternative task ledgers and H!veAI must not derive current project state from them.

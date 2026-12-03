# FormuLab Server — architecture, data ownership and dependency policy (ECO-02.001)

Status: decided 2026-12-03. This document is the reference for ECO-02.002–.010 and for the ERP
integration in ECO-03. It reuses existing FormuLab engines; nothing here duplicates a business rule.

## 1. What the server is

A company-hosted service that runs FormuLab's specialist work while every desktop is off, keeps the
authoritative copy of FormuLab-owned records for all users, and answers ERP requests.

| Part | Choice | Why |
|---|---|---|
| Service | `apps/server`: Node.js 22+ using only `node:http`; built with esbuild into one file `dist/server.mjs` | Reuses `@formulab/shared` (the same TypeScript engines and Zod schemas the desktop uses) without a framework dependency |
| Formulation and research engines | The existing Python entry points (`runtime/pipeline/run_cli.py`, `runtime/formulation/*` optimizers) run as child processes with the same JSON-over-stdin/stdout contract the desktop's Rust bridge uses | No second implementation of discovery or optimization; zero-LLM behaviour is preserved |
| Central database | PostgreSQL (≥ 16) | Multi-user, transactional, row-level locking for the job queue (`FOR UPDATE SKIP LOCKED`); already installed on the development machine (18.x) |
| Desktop | Keeps working offline: protected local cache, durable outbox queue, device and user identity, safe reconnection (ECO-02.006) | Laboratory and production workstations must not stop when the network does |

Non-goals: no LLM in the server's decision path; no shared writable JSON folders between machines; no
second copy of an engine; no commercial master data authored on the server (ERP owns it).

## 2. Logical data ownership

| Data | Owner | Server role | Desktop role |
|---|---|---|---|
| Formulations, versions (immutable, content-hashed), approvals and approval evidence | FormuLab server | Authoritative store; verifies each version's `formulab.version-content.v1` digest and binds approvals to it, as the desktop backend does today | Cache plus outbox; a desktop never overwrites a stored version |
| Laboratory trials, test definitions and results, samples and custody events, lab notebook entries and reviews, stability studies | FormuLab server | Authoritative; append-only collections become insert-only tables; reviewer, recorder and time are stamped by the server | Cache plus outbox |
| Regulatory rules, regulatory changes and re-verifications, dossiers and evidence, claims and labels, GHS classification and SDS reviews | FormuLab server | Authoritative; same role gates as the desktop (`rolePolicyMatrix.generated.json`) | Cache plus outbox |
| Material Master technical fields (INCI, CAS/EC, hazard records, composition evidence, fragrance declarations) | FormuLab server | Authoritative for chemistry fields; publishes to ERP (ECO-03.005) | Cache plus outbox |
| Commercial data: products/SKUs, suppliers, supplier prices, stock, FX, packaging items and BOMs, warehouses, crosswalks | ERP | Read-only mirror from the ERP change feed and snapshots (contract `povu-ecosystem` 1.2.1); changes go to the ERP as commands, never edited locally once synchronization is verified (ECO-03.009) | Read-only cache |
| Packaging specifications from PackLab | PackLab, via the ERP | Read-only, through the ERP | Read-only cache |
| Jobs and job results | FormuLab server | Queue, progress, cancellation, versioned results | Submits and watches |
| Identity | Company identity provider (ERP readiness gate E3) | Validates bearer tokens; server-enforced roles | PKCE sign-in and device identity |

Rules carried over unchanged: missing stays missing; source documents and historical versions are
immutable; no AI, system or import actor approves or verifies a regulated record; approval evidence is
internal evidence, not a legal e-signature.

## 3. Jobs (ECO-02.002)

- A job row holds: kind (discovery, optimization, compatibility, safety, substitution, research,
  scale-up), input JSON and its SHA-256, the submitting user, state (`queued`, `running`, `cancelling`,
  `succeeded`, `failed`, `cancelled`), progress events, and timestamps.
- Workers claim with `SELECT … FOR UPDATE SKIP LOCKED`; a worker is a child process with a time limit;
  cancellation sets `cancelling` and terminates the child.
- Results are versioned: engine identity (shared package version, Python lock digest, script path),
  input digest and output digest are stored with every result, so a result can be traced and re-run.
- Jobs run without any desktop connected; desktops and the ERP only submit and read.

Implemented in ECO-02.002 (`apps/server/src/jobs`):
- Kinds: `optimize.advanced` (runtime/formulation/advanced_optimizer.py), `discover.formulation`
  (runtime/pipeline/run_cli.py; the server sets `library_dir`, `materials_dir` and `out_dir` and refuses
  caller-supplied paths), `check.scale_up` and `check.ghs` (shared TypeScript engines, in-process).
- Python engines run as `python -I <script>` from the repository root with one JSON on stdin and one on
  stdout; stderr lines are stored as progress (last 200, 500 characters each); output is capped at 64 MB.
- Time limits: optimizer 10 minutes, discovery 30 minutes, TypeScript checks 1 minute; a timed-out job
  fails with "timed out". Cancelling a queued job cancels it at once; cancelling a running job kills its
  process and records `cancelled`.
- Each result stores the output, its SHA-256 (canonical JSON), and the engine identity: script path and
  its SHA-256, the Python lock SHA-256, and the shared engine scope.
- HTTP: `POST /v1/jobs` `{kind, input}` → 202 with the job; `GET /v1/jobs/{id}`; `POST /v1/jobs/{id}/cancel`
  (409 when already finished). Served on 127.0.0.1 only and with an in-memory store until ECO-02.003
  (PostgreSQL store, `FOR UPDATE SKIP LOCKED`) and ECO-02.004 (bearer authentication, roles).

Input contracts (ECO-02.005): `validateJobInput(kind, input)` in `@formulab/shared`
(`engine/jobInputs.ts`) holds one schema per job kind (`optimize.advanced` = `formulationProblemSchema`,
`check.scale_up`, `check.ghs`). The server refuses a non-matching input with 400 `invalid_job_input` and
the failing fields before queueing; the desktop runs the same check before it starts the optimizer.
It validates only, so engines receive the caller's input unchanged. `discover.formulation` keeps the
pipeline's own validation; the server only refuses caller-supplied data paths.

## 3a. Central store (ECO-02.003)

`apps/server/src/db`: PostgreSQL schema `001_initial.sql`, applied by `migrate()` at start-up (each
migration in its own transaction, recorded with its SHA-256; a changed applied migration is refused).
- `records` (current state of every desktop masterdata collection) plus `record_revisions` (every revision,
  never changed). The 60 append-only collections — the same list as the desktop backend, parity-tested
  against `masterdata.rs` — refuse a second write in code and through a database trigger.
- `formulations`, `formulation_versions` (write-once; inserted only when the version's
  `formulab.version-content.v1` digest verifies), `approval_records` (bound to the stored version digest,
  never the caller's), `audit_events`; versions, approvals, audit and record revisions are protected by
  `BEFORE UPDATE OR DELETE` triggers.
- `jobs`: the queue; several server processes claim with `FOR UPDATE SKIP LOCKED`.
- Every row has `company_id`. The server starts with PostgreSQL when `DATABASE_URL` is set; without it the
  job store stays in memory (development only).
- Tests start a throwaway PostgreSQL cluster (initdb, trust auth on 127.0.0.1, random port) and delete it.

## 4. Identity and access (ECO-02.004, ECO-03.002)

- Company identity provider (ECO-03.002, `apps/server/src/auth/oidc.ts`): with `FORMULAB_IDP_ISSUER`
  (plus `FORMULAB_IDP_AUDIENCE`, default `formulab-server`; `FORMULAB_IDP_DESKTOP_CLIENT_ID`, default
  `formulab-desktop`; `FORMULAB_IDP_SCOPES`) the server accepts the IdP's access tokens: signature checked
  against the IdP's published keys (RS256 or ES256, keys re-fetched on rotation), issuer, audience,
  expiry and not-before checked, then the subject is mapped to the FormuLab account linked to it
  (`server.mjs link-idp --username U --subject S`). Unlinked or deactivated subjects get 401. `GET
  /v1/auth/oidc` (public) tells desktops the client id, scopes and IdP endpoints.
- Desktop (`server_client_sign_in_company`, Settings → FormuLab Server → "Sign in with your company
  account"): authorization code + PKCE (S256) in the system browser with a loopback redirect on
  127.0.0.1 (RFC 8252); `state` and the ID token's `nonce` must match the request. Access and refresh
  tokens are kept in the OS credential store; an expired access token is renewed with the refresh token
  once before the person is asked to sign in again.
- Service account: the server's own ERP calls use client credentials at the same IdP (ECO-03.003).
- The approver identity on a formula release (ECO-03.007) is the IdP subject of the linked account.
- A mock IdP (`apps/server/src/auth/mockIdp.ts`, development and tests only, never started by the
  server) issues the same kind of tokens. Verified end to end: the desktop's Rust PKCE flow against the
  mock IdP and FormuLab Server, with refresh. Acceptance against the company's real IdP waits on the
  owner providing it (the ERP side of gate E3 is done).
- FormuLab password accounts keep working alongside (bootstrap, sites without an IdP).

Implemented in ECO-02.004 (`apps/server/src/auth/`, migration `002_auth.sql`):

- `POST /v1/auth/login` returns an opaque 256-bit bearer token valid for 8 hours; only its SHA-256 is
  stored. `POST /v1/auth/logout` revokes it. `GET /v1/me` returns the signed-in user.
- Passwords are argon2id (m=19456, t=2, p=1) in PHC form, the same format the desktop's Rust backend
  writes, so existing desktop hashes verify on the server (tested with a hash made by the Rust code).
- Unknown user and wrong password give the same error; 5 failures lock the account for 15 minutes.
- Every `/v1` route except sign-in needs a bearer token (401 otherwise). Job kinds map to role-matrix
  permissions (`JOB_PERMISSIONS`); a registered kind without a mapping is administrator-only. Records
  are read through the collection's policy area. Cancelling needs the submitter or an approver.
- Jobs and records are scoped to the caller's company; another company's job reads as 404.
- Every `/v1` request (including refused ones) is written to `access_log`, which cannot be changed or
  deleted.
- Accounts are created with `node dist/server.mjs create-user --company C --username U --role R
  --display NAME`, password on stdin. Without `DATABASE_URL` the server runs without authentication
  and listens on 127.0.0.1 only (development).

## 4a. Desktop client mode (ECO-02.006)

`apps/desktop/src-tauri/src/server_client.rs`, Settings → General → FormuLab Server.

- Device identity: a random `dev_…` id created once per installation and sent as `X-Device-Id`;
  every call also sends `X-Client-Version: formulab/<version>`. The server writes both to `access_log`.
- User identity: the person signs in to the server with their server account; the bearer token is kept
  in the OS credential store, never in a file or the renderer. A 401 drops it and asks to sign in again.
- Protected local cache: server records read through the desktop are cached in
  `<app data>/server_client/client.db`, encrypted with ChaCha20-Poly1305 under a key held in the OS
  credential store. The copy is readable only while a server sign-in is held, is used only when the
  server cannot be reached (and is labelled as a cached copy), and is cleared when another server,
  company or user signs in.
- Durable command queue: submissions are written to the outbox first, each with a fixed
  `Idempotency-Key`. The server keeps one job per key and company (`jobs_idempotency`), returns the
  existing job for a replay and answers 409 if the key is reused for a different submission.
- Safe reconnection: due items are sent oldest first; a network failure, 408, 429 or 5xx stops the
  round and backs the item off (5 s doubling to 15 min); 401 keeps everything queued; any other 4xx
  marks the item `rejected` with the server's reason, kept and shown, never silently dropped. Items
  queued under one server user are never sent under another user's sign-in.
- Scope: job submissions, record reads and record writes (`record.put`, ECO-02.007). A record write
  that meets someone else's newer revision ends as `conflict` in the outbox (kept, with the server's
  current version) and never blocks the items after it. Migration of local records: ECO-02.008.
- Joint check: `cargo test joint -- --ignored` with `FORMULAB_JOINT_URL`/`FORMULAB_JOINT_TOKEN` runs
  the outbox against a real server (accepted, refused with reason, replay returns the same job).

## 4b. Collaboration (ECO-02.007)

- Immutable revisions: every record write is a new revision in `record_revisions`; every draft write a
  new row in `formulation_draft_revisions`. Both tables refuse UPDATE and DELETE.
- Optimistic concurrency: `PUT /v1/records/:collection/:key` and `PUT /v1/formulations/:id/drafts/mine`
  require `baseRevision` (the revision the person edited, 0 for new). A write against an older
  revision is not applied over the newer one and is not lost: it is stored in `record_conflicts` and
  answered with 409 `edit_conflict` (conflict id, the current revision and its body).
- Conflict branches: `GET …/conflicts` lists open branches; `POST …/conflicts/:id/resolve` with
  `applied` (written as the next revision, against the revision the resolver has seen; a stale base
  is refused) or `discarded`. Branches and decisions (`record_conflict_resolutions`) are append-only.
  History: `GET /v1/records/:collection/:key/history`.
- Which collections the server writes: all except those the desktop writes only through a dedicated,
  validating command (immutable supplier evidence, backend-stamped reviews/samples/notebook/fragrance
  declarations, verify-gated safety and compatibility rules). `SERVER_REFUSED_GENERIC_WRITES` in
  `@formulab/shared` lists them, parity-tested against `masterdata.rs`; the server answers 403
  `dedicated_command_required`. Writes need the collection area's `create` or `edit` capability.
- Draft permissions: each person has their own draft per formulation. Only the author writes it (there
  is no route to another person's draft, and conflict resolution of a draft checks the author too).
  A draft is private until its author shares it; shared drafts are visible read-only to people who can
  view formulations. Drafts are validated with the shared `formulationDraftSchema`. Saved versions
  stay write-once (ECO-02.003).
- Abandoned jobs (ECO-02.010): runners stamp a heartbeat every 10 s on the jobs they run; a running job
  without one for 120 s (its server process stopped) is ended as failed with "The server stopped while
  this job was running; submit it again." (or cancelled if cancellation was asked). It is never re-run
  silently, and a late answer from the stopped worker cannot overwrite that outcome.
- Job progress lines are now written strictly in the order the engine reports them (a race between
  concurrent progress writes was found by the PostgreSQL queue test and fixed in the runner).

## 4c. Moving a workstation's data to the server (ECO-02.008)

Settings → General → FormuLab Server → "Move this computer's data to the server" (administrator on
both sides). The desktop reads every `data/master/*.json` collection and the `identity.db` accounts and
sends them in one batch to `POST /v1/migration/import` (`apps/server/src/db/importer.ts`).

- Non-destructive on the desktop: local files and accounts are only read.
- Non-destructive on the server: a batch only adds what the server lacks. A record that is already there
  is `unchanged` when identical and a reported `conflict` when different; it is never overwritten.
  Existing usernames are never touched.
- Validation first: "Check" is a dry run that reports counts per collection, conflicts and invalid items
  (unknown collection, a record without `code`/`id` — the desktop's own key rule —, duplicate keys,
  unknown roles, a password hash that is not argon2id PHC). A batch with any invalid item is refused as a
  whole; a valid one is written in one transaction.
- Accounts move with their existing argon2id hashes, so people keep their passwords (verified with a
  hash written by the desktop's Rust code). Two-step verification seeds stay in the workstation's OS
  credential store and are not moved; people turn it on again on the server when it supports it.
- Every imported revision records its batch (`record_revisions.migration_batch`); batches and their
  items are kept (`migration_batches`, append-only `migration_batch_items`).
- Rollback (`POST /v1/migration/batches/:id/rollback`, "Undo the move"): removes the batch's records
  from the current state only where nobody has written since (a later revision is someone's work and is
  kept, listed as `keptChanged`), deactivates the accounts the batch created and ends their sessions.
  History rows stay; a later import continues the revision numbering. Append-only collections allow
  this removal only for the batch being rolled back, inside its own transaction (database trigger).

## 4d. ERP master data (ECO-03.003)

The server follows the ERP change feed for one FormuLab company (`apps/server/src/erp/`):
`FORMULAB_ERP_URL`, `FORMULAB_ERP_COMPANY`, `FORMULAB_ERP_TOKEN_URL`, `FORMULAB_ERP_CLIENT_ID`,
`FORMULAB_ERP_CLIENT_SECRET` (`FORMULAB_ERP_SCOPE` default `feed.read`, `FORMULAB_ERP_AUDIENCE` default
`povu-erp-api`, `FORMULAB_ERP_SYNC_SECONDS` default 60).

- Service account: OAuth2 client credentials at the company IdP; the token is refreshed once on 401.
  Every call sends `X-Client-Version: formulab/<version>`.
- First load from a consistent snapshot (`POST /api/v1/sync/snapshots`, then each entity's pages), applied
  in one transaction; then `GET /api/v1/sync/feed` from the snapshot's resume cursor. Each feed page is
  applied together with its new cursor in one transaction, so a crash never skips or repeats a page.
- `410 cursor_expired` or a gap in the per-company sequence → a new snapshot. Records the snapshot no
  longer has are marked tombstoned (data removed from the current projection, earlier versions kept).
- Each record version is applied once (an older or equal version is skipped). Every received version is
  kept in `erp_projection_history` (append-only), so prices and exchange rates are never rewritten in
  place. Entities FormuLab does not know are ignored and counted.
- A page for another ERP company than the one bound to this FormuLab company is refused and the error
  is recorded on the sync state.
- Read side: `GET /v1/erp/status` (sync state, counts) and `GET /v1/erp/:entity[?includeTombstoned=1]`,
  each entity readable with the policy area of the FormuLab collection it informs (`ERP_ENTITY_AREAS`).
- Desktop: `server_client_read_erp` reads the projections through the server into the encrypted local
  cache (offline copy labelled as such); Settings → FormuLab Server shows the ERP sync state.
- The ERP owns these records; FormuLab never edits them. Using them in the desktop's own material,
  supplier, price and exchange-rate collections in place of duplicate editing is ECO-03.009. Stock
  balances and BOMs are not in ERP contract v1 (handoff status, item 9).

## 4e. Commands to the ERP (ECO-03.004)

`POST /v1/erp/commands` (`apps/server/src/erp/commands.ts`), from the desktop through the offline outbox
(`server_client_queue_erp_command`, idempotency key = the outbox item's key).

- Types FormuLab sends: `supplier_price.propose`, `bom.propose_draft`, `stock.movement`, `stock.count`,
  `stock.correction`, `crosswalk.link` (`recipe.import_formula_release` comes with ECO-03.007). The
  contract has no supplier-record command; supplier changes stay with ERP staff.
- Checks before anything is sent, on the desktop and again on the server (`validateErpCommand` in
  `@formulab/shared`): contract shapes, shared units only, the edited `expected_version` for an existing
  record, a new price names supplier and item, and stock as a ledger (a movement has a direction, a count
  has `counted: true` and no direction, a correction names the movement it reverses; no balance field).
  The person's role needs `create` or `edit` on the command's area (prices and crosswalk: rawMaterials;
  draft BOM: productionEngineering; stock: production).
- The person must be signed in with a company account linked to the IdP: `issued_by.user_id` is their IdP
  subject, and the ERP re-authorizes it against its own linked user. The ERP company id comes from the
  feed binding; a FormuLab company not connected to the ERP gets 409 `erp_not_connected`.
- Stored before sending (`erp_commands`), sent with the service account (scope `commands.write`) and the
  fixed idempotency key. The ERP's answer is kept: `applied`, `pending_approval` (an ERP person decides),
  or `rejected` (including `version_conflict` with the ERP's current version, `idempotency_conflict`,
  `validation_failed`, `forbidden`). Network failures, 5xx, 429 and retryable errors leave it `queued`;
  the server retries with the same key after each feed sync, so the ERP replays rather than repeats.
- A replay from the desktop with the same key returns the stored command; the same key with a different
  request is refused (409). People list their own commands; administrators see the company's.
- ERP staff decide a `pending_approval` command later, and contract v1 has no endpoint to read a command.
  - The ERP answers a replay of the same command, with the same key and payload, with the current
    outcome: `applied`, or `rejected` with the reviewer's note. This holds from ERP `ebfdd7ee` on, a fix
    prompted by the ECO-03.011 rehearsal.
  - So the server asks again about each pending command at most once per `FORMULAB_ERP_DECISION_SECONDS`
    (default 3600), after the feed sync.
  - A rejection's reason is kept as the command's error. An applied change's new version arrives through
    the feed.
- Changing prices and stock from the desktop screens instead of editing local copies is ECO-03.009.

## 4f. Chemical data for the ERP (ECO-03.005)

Per the ERP lead's decision (handoff status, item 11) FormuLab publishes no feed of its own in contract v1;
its chemical data reaches the ERP inside the formula release.

- `POST /v1/erp/artifacts/sds {versionId}` (regulatory roles; `apps/server/src/erp/artifacts.ts`): picks
  the SDS that may go out with that version (`selectReleasableSds`: the latest SDS review of the version
  is an approval, it has a document digest, and it is linked to an approved GHS classification review of
  the same version), renders it to PDF deterministically (same review → same bytes; characters the
  standard font cannot draw are written as `[U+XXXX]`, never dropped), announces it with
  `artifact_upload_request` (SHA-256, size, `application/pdf`, kind `sds`), uploads it once to the signed
  URL unless the ERP already holds that digest, and records it in `erp_artifacts` for the release package
  (ECO-03.007).
- The answer also carries `hazardSummary` (pictograms, H/P statements, signal word, UN number, transport
  class, packing group, flash point, SDS revision date and language, deciding person, evidence refs),
  read only from the approved reviews; fields the texts do not state are absent. It is not sent in v1.
- The SDS document itself (section 3 can disclose composition) leaves FormuLab only as that approved PDF,
  addressed to the ERP's restricted storage; composition lines travel only in the release.

## 4g. Formula release package (ECO-03.007)

`POST /v1/erp/releases {versionId[, supersedesReleaseId, shelfLifeDays, approvedClaims]}` by a person who may
grant `production_approved` (`APPROVAL_AUTHORITY`); built by the shared `buildFormulaRelease`
(`packages/shared/src/engine/formulaRelease.ts`) and sent to `POST /api/v1/ecosystem/formula-releases`.

- Source of truth: the saved version (write-once), its latest approval record (must be a production
  approval bound to the version's content digest, which must still verify), the approver's IdP subject
  (`approval.approver.user_id`), active `formulab` crosswalks from the ERP feed for the product (by
  formulation code) and every line's material (never by name), and the release artifacts already in ERP
  storage (the approved SDS, ECO-03.005).
- Lines: percentages normalised to the contract's decimal pattern and required to total exactly 100;
  `source_material_id` keeps FormuLab's own material id; basis in kg.
- `content_sha256` = SHA-256 of the canonical JSON (sorted keys, no whitespace) of `{product, source,
  basis, lines}` as sent; `approval.content_sha256` is the same value; `source.version_content_sha256`
  is FormuLab's version digest. The first event records "release digest X produced from approved version
  digest Y".
- Stable ids: `release_id` is derived from the ERP company and the version, so the same version is the
  same release (the ERP imports idempotently by release_id); one release per version.
- Supersession: a new release names the formulation's previous release (not refused or revoked) as
  `source.supersedes_release_id`, unless the caller names one.
- The release row is immutable; `prepared`, `send_failed`, `imported`, `refused` and `revoked` are
  append-only events. Pending releases are re-sent after each feed sync.
- Revocation is recorded in FormuLab with a reason. Contract v1 has no revocation message: the ERP learns
  of it from a superseding release or from its own staff (ERP lead, handoff status item 11).
- The ERP imports a release as a DRAFT recipe and requires its own independent production approval.
- How a version gets to the server (added in ECO-03.011, found missing by the rehearsal):
  `POST /v1/formulations/publish {formulation:{id,code,name}, version, approval}`, by a production approver.
  The version is write-once and its digest must verify. Publishing it again is a no-op, and a different
  version under the same id gets 409. The approval must grant `production_approved` for that version. The
  server records the signed-in person (and so their IdP subject) as approver of record and keeps the
  desktop's approval as `localApproval`.
- Desktop: the Approval workspace has a "Release to the ERP" panel. It lists versions whose latest local
  decision grants production approval, publishes them, releases them, and shows each release's state and
  events (`server_client_release_formula`, `server_client_releases`).
- If ERP storage cannot be reached for an SDS upload, the server answers 502 `erp_refused` and names the
  storage host.

## 4h. Pilot feedback and packaging changes (ECO-03.008)

Contract v1 carries neither (handoff status, item 12), so:
- `GET /v1/erp/packaging-changes[?since=<sequence>]` (stability or regulatory readers;
  `apps/server/src/erp/packaging.ts`): every new version of an ERP `packaging_item` is compared with the
  previous one (changed fields), mapped through its active `formulab` crosswalk to a FormuLab packaging
  component and to the packaging SKUs whose BOM uses it, and evaluated by the shared `packagingImpact`:
  stability studies run in a pack containing the changed component (high), no study in the SKU's current
  pack (review), and live claims for that SKU (high for usually pack-dependent categories: child-safe,
  eco, biodegradable, flushable, long-lasting, concentrated). Items without a crosswalk are listed as
  unlinked. Flags are for a person: nothing is invalidated or changed automatically.
- `POST /v1/erp/releases/:id/pilot-feedback {outcome: passed|passed_with_deviations|failed, batchCode,
  notes}` and `…/erp-decision {outcome: approved|rejected, decidedBy, decidedAt, notes}`: recorded by
  production, laboratory or production-approval people on the release's append-only event log (a reason
  is required unless the outcome is passed/approved). They do not change the release's state.

## 4i. Retiring duplicate commercial editing (ECO-03.009)

The ERP owns eight commercial collections FormuLab used to edit locally (`ERP_OWNED_COMMERCIAL_COLLECTIONS`,
ECO-01.009). Local editing of one retires only after a verified synchronized replacement:

- Replacements in contract v1 (`ERP_REPLACEMENTS`): suppliers → `supplier`, material prices →
  `supplier_price`, exchange rates → `fx_rate`, packaging components → `packaging_item`. Inventory,
  factory profiles, packaging BOMs and label artwork have no v1 replacement and stay editable.
- Verified (`verifiedReplacements`): the replacing ERP entity has active records, the last successful feed
  synchronization is at most 24 hours old, and no error has happened since. `GET /v1/erp/status` reports
  the list; a failing or stale feed makes it empty again, so local editing comes back.
- The desktop remembers the list from each fresh server answer (an offline copy never changes it) and
  its backend refuses creating, changing or deleting records of a retired collection, pointing the person
  to the ERP. The Materials workspace says the data is maintained in the ERP and hides the "new" button.
- Desktops that never connected to a server are unaffected.

## 5. Dependency and build policy

- **No runtime package installation.** The server never runs `pip`, `uv pip` or `ensurepip`. Python
  dependencies come from `apps/server/python/requirements.lock`, compiled with hashes by uv from
  `requirements.in` and installed only at image build time with `--require-hashes`. Today that lock pins
  `pulp==3.3.2` (two hashes); the pipeline itself is stdlib-only. The desktop's on-demand
  `uv pip install pulp<4` is a desktop convenience and is not used by the server.
- **Exact pins.** `apps/server/package.json` uses exact versions only; the workspace `pnpm-lock.yaml`
  fixes the full tree. A test fails if a range or a runtime install command appears.
- **Reproducible artefact.** `pnpm --filter @formulab/server build` produces `dist/server.mjs`; the running
  server reports the SHA-256 of the Python lock it was built from at `GET /health`.
- **Deployment** (ECO-02.009): a container image with pinned base images, the bundle, a pinned Python
  interpreter and the locked packages; backup and restore of the database; installation without access
  to GitHub.

## 5a. Deployment, backup and offline installation (ECO-02.009)

Container (`apps/server/Dockerfile`, `deploy/server/`):
- Image `formulab-server:<version>`: PostgreSQL 17 base (for `pg_dump`/`pg_restore` 17), Node 24 copied
  from the official image, Python engines in a venv installed only from `requirements.lock` with
  `--require-hashes`. All base images are pinned by digest. Runs as an unprivileged user with a
  health check.
- `deploy/server/docker-compose.yml`: PostgreSQL, the server and a Caddy TLS proxy. Only the proxy
  publishes a port (443 by default). `FORMULAB_TLS=internal` uses Caddy's own CA (trust its root on the
  workstations); point it at the company certificate for production. Secrets come from `.env`
  (never committed).
- Verified end to end: HTTPS health through the proxy, sign-in, a real `optimize.advanced` job solved
  by PuLP/CBC inside the Linux container, and a backup written to `./backups`.

Backup and restore (`apps/server/src/ops/backup.ts`):
- `server.mjs backup --out FILE`: PostgreSQL custom-format dump plus `FILE.manifest.json` (dump SHA-256,
  applied migrations with their digests, row counts of every evidence table).
- `server.mjs restore --in FILE`: checks the dump against its manifest, refuses a database that already
  has tables (a restore never overwrites data), restores in one transaction and compares every row
  count and the migration list with the manifest. Immutability triggers come back with the data.
- In the container: `docker compose exec server node /opt/formulab/server/server.mjs backup --out /backups/<name>.dump`.

Offline ("GitHub-blocked") installation (`pnpm --filter @formulab/server pack:offline [--with-image]`):
- `apps/server/release/formulab-server-<version>-offline/`: the server bundle and migrations, the Python
  engines, the locked wheel(s), deployment files, `install.ps1`/`install.sh`, optionally the container
  image (`docker save`), and `SHA256SUMS` over every file.
- `install.ps1`/`install.sh` install the wheels with `--no-index --require-hashes` (no GitHub, npm or
  PyPI access needed) and write a start script. Verified: a copied bundle checked its SHA256SUMS,
  installed with an unreachable package index, created an account, and solved an optimization job.

## 5b. Enterprise desktop installation and updates (ECO-03.010)

- Silent install: the Windows MSI installs unattended (`msiexec /i FormuLab_<version>_x64_en-US.msi /qn`)
  through the company's deployment tool. Next to it IT places the machine-wide settings file
  (`deploy/desktop/enterprise.example.json`): Windows `%ProgramData%\FormuLab\enterprise.json`, macOS
  `/Library/Application Support/FormuLab/enterprise.json`, Linux `/etc/formulab/enterprise.json`.
  - `serverUrl` presets the company FormuLab Server (https); `lockServerUrl` keeps people from changing
    it (the Settings field is disabled and the backend refuses another address).
  - `updateSource`: `server` (the company server), `github` (public releases) or `off` (IT distributes
    updates; the desktop does not check). A malformed file is reported, never ignored.
- Private updates: FormuLab Server publishes desktop installers from `FORMULAB_DESKTOP_RELEASES_DIR`
  (`latest.json` + installer files; in the container `./desktop-releases`) at the public
  `GET /v1/updates/desktop/latest`, in the shape of GitHub's latest-release answer that the desktop's
  update check already reads, and serves listed installers at `/v1/updates/desktop/files/<name>` with
  `X-Content-SHA256`. Unlisted names, path tricks and a missing `latest.json` get 404. `FORMULAB_PUBLIC_URL`
  must be the https address workstations use (the desktop accepts only https release URLs).
- GitHub-blocked operation: the server installs from the offline bundle (ECO-02.009, which now also carries
  the enterprise example), desktops update from the company server, and the ERP integration needs only the
  company network. Verified by tests: release metadata and installer serving with digests (server), the
  desktop parser reading the server's answer, enterprise settings validation, and the update-source rule.
  A live update check against the server needs its https certificate trusted on the workstation.

## 6. Delivery plan

| Task | Delivers |
|---|---|
| ECO-02.002 | Job runner around the existing Python and TypeScript engines |
| ECO-02.003 | PostgreSQL schema and migrations for the server-owned data above |
| ECO-02.004 | Bearer authentication, server-enforced roles, company scope, access log |
| ECO-02.005 | Shared validation used by desktop and server (extracted only where the server needs it) |
| ECO-02.006 | Desktop client mode: cache, outbox, device identity, reconnection |
| ECO-02.007 | Immutable revisions, conflict branches, draft permissions |
| ECO-02.008 | Non-destructive migration of existing local records with validation and rollback |
| ECO-02.009 | Container deployment, backup/restore, GitHub-blocked install |
| ECO-02.010 | Acceptance: a laboratory and a production workstation plus server jobs with every desktop off |

Open dependencies: company IdP (ERP gate E3); ERP equipment data for live scale-up checks.

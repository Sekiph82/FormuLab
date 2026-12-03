# ECO-03.011 rehearsal: ERP, FormuLab Server and two FormuLab workstations (stand-in IdP)

**Status: rehearsal, stand-in IdP. It does not close the ECO-03 / ERP S04 gate.**

The gate run additionally needs:

- the company's real identity provider (owner);
- PackLab PL-0503..0506;
- GUI captures on the owner's signed-in desktop, because local desktop sign-in is the owner's password (a human gate).

Run on 2026-12-03 with the ERP lead's gate stack on this computer:

- ERP API at `http://127.0.0.1:8270`, contract povu-ecosystem 1.2.1. ERP company `3c83b883-2bad-42b6-82ee-da678b7e43af` ("POVU Demo Kenya").
- Stand-in OIDC IdP at `http://127.0.0.1:9450`.

All data is synthetic POVU data with POVU naming. The product is modelled on public hand-dishwashing reference formulas from the owner's loaded supplier set:

- LABSA neutralisation as in Croda 523;
- the SLES 70 % structure as in Croda 382.

These are reference evidence only, not measured validation.

The production approvals, GHS reviews and SDS reviews used here are **rehearsal fixtures**: synthetic records, labelled as such, and not human decisions.

## Set-up

- **FormuLab Server:**
  - Started from the built bundle against a throwaway PostgreSQL. FormuLab company `povu` is bound to the ERP company on first sync.
  - Service account `formulab-server` (client credentials, audience `povu-erp-api`). The secret was read from the gate file outside both repos and never printed.
  - Company sign-in is verified against the stand-in IdP (issuer `http://127.0.0.1:9450`, audience `formulab-server`).
- **Server accounts:**

  | Account | Role | Notes |
  |---|---|---|
  | `approver` | production_manager | Linked to IdP subject `f9160702-…` (ERP `m52_production_manager`) |
  | `buyer` | procurement | Linked to IdP subject `de52c4ad-…` (ERP `m52_procurement_officer` after the ERP's RBAC correction) |
  | `regulatory` | regulatory | |
  | `admin` | administrator | Imports the rehearsal fixtures |

- **Workstations:** the desktop's own client code (`apps/desktop/src-tauri/src/server_client.rs`), driven by the ignored test `rehearsal_workstation`.
  - Each workstation has its own client store and its ERP-registered device id: approver `133fdfd0-…`, buyer `65c457f6-…`.
  - Each signs in with authorization code + PKCE through a loopback redirect on an OS-chosen port. The "browser" picks the account at the IdP.

## Results

| # | Direction | Step | Result |
|---|---|---|---|
| 1 | ERP → FormuLab | First load (snapshot) and incremental feed | Snapshot: 9 records. Incremental: +10 (new crosswalks and materials), then +5 (supplier, supplier_price, products re-categorised HOUSEHOLD as v2). No sequence gap. A temporary ERP restart was recorded as `fetch failed` and recovered on the next tick. |
| 2 | ERP → FormuLab | Verified replacements | Suppliers and material prices are marked as replaced by the ERP (ECO-03.009). |
| 3 | Both | Company sign-in, two workstations | Approver and buyer each signed in through the stand-in IdP. The server mapped each token's subject to the linked account and read the ERP sync status. |
| 4 | FormuLab → ERP | Formula release v1–v4 | Imported as DRAFT recipes. Each new version's release names the previous release as superseded. The ERP mapped the approver's subject to its own user. |
| 5 | FormuLab → ERP | SDS artifact + release v6 | SDS PDF uploaded to ERP storage (artifact `7e57234c-…`, sha256 `ac2d4d16…`). Release `132d61c0-d72c-5e23-bb75-4dabf1f3ade8` was imported as DRAFT recipe `2fe412b7-…` with the artifact and supersedes v5. |
| 6 | FormuLab → ERP | Price proposals from the buyer workstation's outbox | `a47ba566-…`: change to supplier_price `30da5289-…` at `expected_version` 1, 179.00 KES/kg from 2026-12-10. `66199166-…`: new price, M52-SUP-01 × M52-MAT-SLES, 142.00 KES/kg. Both `pending_approval` in the ERP (proposer ≠ decider). |
| 6a | ERP → FormuLab | Decisions by an ERP person (`m52_coo`, 2FA, not linked to the buyer) | The server replayed the pending commands. `a47ba566` → `applied`; the feed then delivered supplier_price `30da5289` version 2 (sequence 25, 179 KES, from 2026-12-10), and version 1 (185.5 KES) is kept in projection history. `66199166` → `rejected`, with the error "Rejected by an ERP reviewer. Rehearsal: SLES is not sourced from M52-SUP-01". |
| 7 | Negative | ERP re-authorisation | Before the ERP linked the buyer to an officer with `procurement.create`, both proposals were refused, non-retryable. FormuLab kept them as `rejected` with the ERP's reason. |
| 8 | Negative | ERP unreachable | Commands stayed queued and were retried. |
| 9 | Negative | Non-approver publish/release | Covered by server tests (403). |

## Defects found and fixed

**FormuLab:**

1. **No production path put approved versions on the server.** Releases worked only in tests. Added:
   - `POST /v1/formulations/publish`;
   - the desktop "Release to the ERP" panel;
   - architecture §4g.
2. **SDS upload to unreachable ERP storage answered 500.** It now answers 502 `erp_refused` and names the host.
3. **SDS reviews with a non-SHA-256 digest were releasable.** The rehearsal fixture had stored `{}`, and v5's SDS PDF read "Document digest [object Object]"; the ERP lead was told to disregard that artifact. Such reviews are now refused.
4. **Company sign-in sends `audience` at the token endpoint too** (the stand-in IdP reads it there).
5. **Decisions on pending commands were never learned.** The server now replays `pending_approval` commands, each at most once per `FORMULAB_ERP_DECISION_SECONDS`, to pick up the ERP staff decision.

**ERP (fixed by the ERP lead the same day):**

- Upload grant URL used a placeholder host.
- Signed upload PUT also demanded a bearer (ERP `5c2f23ca`).
- Seed product category `FOOD` → `HOUSEHOLD`.
- Buyer linked to an ERP user holding `procurement.create`.
- `/authorize` without `login_hint` now shows an account chooser.
- A replay of a decided command returned the stored first answer (`pending_approval`) forever. Fixed in ERP `ebfdd7ee`: the staff decision now replaces the stored result.

## Not covered by this rehearsal

- **GUI captures.** Local desktop sign-in needs the owner's password, and the desktop runs as a single instance. Both workstations here ran the desktop's client code, not its screens. The gate run captures the Settings server card, the outbox and the Approval "Release to the ERP" panel on the owner's signed-in desktop.
- **Real company IdP and PackLab PL-0503..0506.** Owner and PackLab dependencies.

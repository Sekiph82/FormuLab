# ECO-02 acceptance — FormuLab Server (FL-SERVER)

Date: 2026-12-03. Actor: Claude (implementation and verification). This records what was run and what it
showed; it is not an approval of any regulated record.

## Scope

ECO-02.010: two workstations (laboratory and production) plus server jobs with every desktop off.

## Set-up

- Server: `formulab-server:0.1.0` image built from `apps/server/Dockerfile`, started with
  `deploy/server/docker-compose.yml` (PostgreSQL 17, server, Caddy TLS proxy). For the workstation
  clients the server port was additionally published on 127.0.0.1 (a test-only compose override), because
  the desktop client accepts plain http only on the same computer; the proxy path (HTTPS) was verified
  separately in ECO-02.009.
- Workstations: the desktop's own client code (`apps/desktop/src-tauri/src/server_client.rs`), driven by
  the `acceptance_workstation` test, with a separate outbox directory and device id per workstation
  (`dev_lab`, `dev_prod`). Both ran on one computer. The same test can be run on two real computers:
  see the doc comment on `acceptance_workstation` for the environment variables.
- Accounts (company `plant`): `lab` and `lab2` (researcher), `prod` (production_engineering), `admin` (owner).

## Steps and results

| # | Step | Result |
|---|------|--------|
| 1 | Server stopped. Laboratory queues an optimization job and a `process_parameters` record (ACC-1, revision 0). | Both kept `pending` (each round: retrying 1, sent 0). Nothing lost. |
| 2 | Server started. Laboratory sends again. | Sent 2, in order. |
| 3a | Production workstation, signed in as the production engineer, writes a `process_parameters` record. | Refused by the server's role check: "Your role cannot change this collection." Kept as `rejected` in the outbox. |
| 3b | A formulator (`lab2`) at the production workstation edits ACC-1 from revision 0 after the laboratory saved it. | Not applied; kept as a conflict branch: "Someone changed this record since you read it; your version was kept as a conflict branch." |
| 3c | Production engineer runs a scale-up check job. | Sent. |
| 4 | Every desktop off. Four optimization jobs submitted, then the server container is killed and started again. | All six jobs (4 + laboratory + production) ended `succeeded`; none left running. |
| 5 | Workstations back: results read; laboratory applies the conflict branch against revision 1. | Laboratory job: optimal. Production check: batch 300 L. Resolution wrote revision 2. History: "1: from the laboratory", "2: formulator at the production desk". |
| 6 | Backup inside the container; access log by device. | `acceptance.dump` sha256 fd663ea7…25bb22 (40 963 bytes). Access log: `dev_lab` 2 requests, `dev_prod` 3 requests. |

## Found and fixed during acceptance

- "Send now" while the server is unreachable computed the next attempt from a sentinel time and
  overflowed (debug builds panicked; release builds would have scheduled the retry in the past). The
  outbox now takes the real time plus an explicit "ignore back-off" flag; a regression assertion covers it.
- A job running when its server process dies was left `running` forever. Runners now stamp a heartbeat
  (every 10 s); a job without one for 120 s is ended as failed with "The server stopped while this job was
  running; submit it again." (or cancelled, if cancellation was asked). It is never re-run silently. In the
  container run above the jobs finished before the kill, so this path is proven by the PostgreSQL test
  (`ends jobs whose server process stopped…`), not by the container run.
- Job progress lines could be stored out of order under load (concurrent writes); fixed in ECO-02.007.

## Full regression at milestone closure

- `packages/shared`: 2790 passed.
- `apps/server`: 28 passed (PostgreSQL 18 throwaway cluster).
- `apps/desktop/src-tauri` (Rust): 448 passed, 2 ignored (the joint and acceptance tests, run separately
  against a live server and passing).
- `apps/desktop` (Vitest): 2000 passed (217 files).

## Not covered here

- Two physical computers on a company network with the company certificate: the same tests apply; it
  needs the owner's network and hardware.
- Company identity provider sign-in (ECO-03.002, waits on ERP gate E3).

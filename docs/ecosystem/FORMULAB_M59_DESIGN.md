# FormuLab side of ERP plan M59 — design (waiting for the contract)

Status: contract 1.7.0 pinned (ECO-03.014, 2026-12-16); ECO-03.014..018 implemented (2026-12-16), see the "As built" notes. Originally: design only. The ERP coordinator asked that no code be written against guessed field names
until the contract version with the M59 fields is merged on ERP main and its version and sha are sent
(2026-12-16). Every field name below that the contract does not have today is marked *(contract)* and
will be replaced by the published name when FormuLab pins the new version.

Decisions this design follows (ERP coordinator, 2026-12-16, on FormuLab's M59 answers):

- Contract stays v1. The new fields and entities are additive and optional.
- Lab movements: both kinds, from the desktop app. The ERP routes them to the QC manager, so the answer is
  `pending_approval` with an adjustment id, not `applied`. Counts stay in the ERP.
- Pilot precondition = the ERP's own approval of the imported draft recipe. FormuLab gets no new approval
  level. Key = FormuLab's `release_id`, echoed. Verdicts `passed | passed_with_deviations | failed`.
- Stability: outbound `stability_study_result` keyed by `release_id`, reviewed results only.
- SDS: the finished-product SDS stays as it is (artifact kind `sds`, ECO-03.005). Raw-material SDSs are
  the ERP's: FormuLab does not send supplier SDSs.
- In ERP scope: lot retest date and retest-overdue flag, QC release status on lot / stock_balance,
  CoA results per lot, finished-product release specs, and a formula release decision event in the feed.

Owner rules that still apply: missing stays missing; no AI or import actor approves; ERP wins for prices,
suppliers and stock; FormuLab wins for formula content; saved versions and results keep their exact identity.

## ECO-03.014 — pin the M59 contract

- Pin the published version and sha in `docs/ecosystem/FORMULAB_HANDOFF_STATUS.md`. Use the same hash rule
  as ECO-03.012: SHA-256 over `contracts/v1/` files in sorted order.
- Add `pilot_batch_result` *(contract)* and the formula release decision entity *(contract)* to
  `ERP_FEED_ENTITIES`. Area: `productionEngineering` for both.
- Server sync test: the new entities are stored, and the PackLab-only entities are still ignored.

## ECO-03.015 — lab sample draws and lab consumption go to the ERP

What is sent: the existing `stock.movement` command (ECO-03.004), extended with the contract's optional
fields.

| Kind | direction | lot | reason code *(contract)* | reference *(contract)* |
|---|---|---|---|---|
| Lab sample draw | out | required | `LAB_SAMPLE` | — |
| Lab consumption, trial | out | required | `LAB_TRIAL` | laboratory trial id |
| Lab consumption, stability | out | required | `STABILITY` | stability study id |

- **Where (as built):** one "Take for lab" action on each ERP stock row of Materials > Inventory
  (`ERP-…` records). The person picks lab sample, laboratory trial or stability study and enters the
  trial or study id for the last two. The list under the table shows the person's lab movements with the
  ERP's answer and approval id.
- **Values:**
  - The amount is entered by the person, in the material's ERP unit. It is never derived.
  - Item and warehouse come from the ERP stock record's crosswalk. A lot that FormuLab cannot link has no
    action (there is no name matching).
  - The free-text `reason` stays required.
- **Who:** the signed-in person, at the lab PC, through the FormuLab Server. The ERP re-authorizes
  that person. The policy area stays `production`. A person without that right does not see the action.
- **Answer handling:**
  - `pending_approval` is the normal result. The action shows "waiting for QC manager approval" with the
    ERP adjustment id.
  - The existing re-check (`ErpCommands`, ECO-03.011) later turns it into `applied` or `rejected`.
  - FormuLab never lowers its own view of stock. Stock changes only when the ERP's `stock_balance` changes
    in the feed.
- **Offline:** the command waits in the desktop queue with its idempotency key, as other commands do.
- **Tests:**
  - shared payload validation, including the lot-required rule for the three reason codes;
  - desktop actions hidden without the right or without a crosswalk;
  - the server keeps `pending_approval` and the adjustment id.

## ECO-03.016 — pilot batch results from the ERP

- **Matching:** feed entity `pilot_batch_result` *(contract)* to the formula release by `release_id`.
  A result whose `release_id` FormuLab did not send is kept in the projection and listed as unmatched,
  never attached by name.
- **Recording:** each result is stored as a release event `pilot_feedback`, with source `erp` and the
  ERP record id and version. The existing manual entry (`POST …/pilot-feedback`, ECO-03.008) stays for
  companies without the feed, but is labelled manual.
- **Values:**
  - Measurements are kept as sent: attribute, value, unit, method, temperature, spec limits, in-spec.
    A missing measurement stays missing.
  - Actual yield, scrap and verdict are kept as sent.
  - The approver and any QA waiver (who, role, reason) are shown as the ERP's record.
- **Not a measured validation:** a pilot result is not a FormuLab `TestResult` and does not count as a
  measured laboratory result. It is production evidence linked to the release, shown next to the
  version's lab results.
- **Shown in the desktop release panel:**
  - order number, batch/lot, verdict, measurements against spec, yield, scrap and approver.
  - `failed`, and `passed_with_deviations` without a waiver, are highlighted.
- **Tests:**
  - feed record → release event;
  - unmatched `release_id`;
  - a new version of the same ERP record supersedes the earlier one, and history is kept.
- **As built:**
  - The release (`GET /v1/erp/releases…`) carries `erp: { pilotResults, decision }`, read from the
    projections by the echoed `release_id`; history stays in `erp_projection_history`.
  - Each applied ERP version of a pilot result is also a `pilot_feedback` release event with source `erp`
    (and the ERP record id and version); the manual entry stays, labelled "recorded in FormuLab".
  - Unmatched: `GET /v1/erp/releases/unmatched`.
  - Visible to production engineering, the laboratory and production approvers.
  - Desktop: `ErpProductionRecords` in the Approval workspace release card.

## ECO-03.017 — stability study results to the ERP

- **What is sent:** an outbound `stability_study_result` *(contract)* per study, keyed by the
  `release_id` of the study's source version (`releaseIdFor(erpCompany, sourceFormulaVersionId)`).
- **When it can be sent:**
  - Only when the study's source version has a release to the ERP. A study on a working draft, or on a
    version that was never released, is not sent, and the panel says why.
  - Only reviewed results are included (`reviewedBy` and `reviewedAt` present). A result that is not
    reviewed is left out, and the count left out is shown.
  - The study status must be `completed` or `failed`.
- **What it contains:**
  - Conditions: code, temperature and humidity with tolerances, light, orientation.
  - Time points: code and days from start.
  - One row per reviewed result: attribute (from the test definition), value or replicate statistics,
    unit, pass/fail, any override, reviewer and time.
  - Study status, the critical-failure flag, and failure types and reasons.
- **Rules:**
  - Nothing is computed into a new verdict: the study status is the verdict.
  - The record is immutable. A later revision of a result sends a new record that names the one it
    supersedes.
- **Sending:** the person sends it from `StabilityPanel`. Delivery uses the same send-and-retry path
  as releases, and the panel shows the ERP's answer.
- **Tests:**
  - only reviewed results are sent;
  - a draft-sourced study is refused;
  - a version with no release is refused;
  - the payload is deterministic for the same records.
- **As built:**
  - Command `formula_release.stability_result`, payload `stability_study_result_payload` (1.7.0),
    built by `buildStabilityErpResult` (shared) and sent from `StabilityErpCard` in `StabilityPanel`.
  - Reviewer = the signed-in person's company IdP subject; sending needs stability `approve` on the server
    (alone: quality and research managers approve but do not create studies; fixed in ECO-03.019).
  - Value = replicate mean, else the single non-outlier replicate, else the recorded text/category/boolean.
    Codes the contract pattern cannot carry are refused, not rewritten.
  - Superseding a sent study: the contract makes (release_id, study_id) idempotent and answers
    `study_conflict` to a different body, and has no supersedes field. A revised study needs a new
    study id until the contract says otherwise. ERP answer (2026-12-16): contract 1.8.0 will add optional
    `supersedes_study_id`; until then a corrected study goes out under a new study id.
  - Contract 1.8.0 (ECO-03.019, ERP `846fba0c`): a changed study the ERP already recorded goes out as a
    correction under `<study id>.rN` with `supersedes_study_id` = the newest recorded send; a refused send
    goes again under the same ids; an unchanged study offers no send. Refusals `unknown_study`,
    `invalid_supersedes` and `study_already_superseded` are shown as the ERP's answer.
  - ERP confirmed (2026-12-16): the reviewer must be the IdP subject; local-only accounts do not send.

## ECO-03.018 — use the lot, CoA, QC and decision fields

- **Availability** (`inventoryFromErp`, ECO-03.013):
  - A lot with the retest-overdue flag *(contract)* is not usable. A lot that passed its retest date *(contract)*
    as of the evaluation date is not usable either.
  - When the QC release status *(contract)* is present, `released` follows it.
  - When the QC release status is absent, today's rule stays: not blocked, and not quarantined.
  - A lot whose status is unknown is never counted as usable.
- **CoA results per lot** *(contract)*:
  - Shown on the lot in Materials: measured value against spec, with unit.
  - Not used to change active matter or formula numbers in this task. Lot-specific active matter needs
    its own decision.
- **Finished-product release specs** *(contract)*, if the ERP sends them: shown next to FormuLab's own
  specifications for the SKU, marked as the ERP's. FormuLab's specifications are not overwritten.
- **Formula release decision event** *(contract)*: recorded as the `erp_decision` release event, with
  source `erp`. The manual entry stays for companies without the feed.
- **Tests:**
  - retest overdue → not usable;
  - QC status overrides the fallback rule;
  - absent fields keep today's behaviour;
  - decision event → release event.
- **As built:**
  - `inventoryFromErp` takes `coaResults` and `asOf`; lot `qc_status` (else the stock balance's) decides
    `released`; `quarantine`/`rejected` are quarantined; `pending` is neither; retest overdue (flag, or
    `retest_date` before `asOf`) is not usable; a lot with a CoA result is CoA `received`.
  - CoA results and finished-product release specs are shown read-only in Materials > Inventory
    (`ErpQualityRecords`) when the inventory is ERP-replaced; FormuLab's own specifications are untouched.
  - Each applied ERP version of a decision is an `erp_decision` release event with source `erp`.
  - Also from 1.7.0: the SDS artifact carries `language: "en"` and `revision_date` (the approved SDS
    review date). `approved_claim_details` / `revoked_claims` are not sent yet: FormuLab's claim reviews
    do not record per-claim conditions in that shape.

## ERP answers on acceptance (2026-12-16)

The ERP lead recorded FormuLab's acceptance of 1.7.0 at commit 031f515 and confirmed:

- QC hold is lot-level only. Lot-less stock is never QC-held: FormuLab uses `is_blocked` for it, and a
  null `qc_status` means "no QC statement".
- The ERP never relies on FormuLab sending `pilot_batch_result` back as lab data.
- `approved_claims` alone counts as "supported" in the ERP. `approved_claim_details` and `revoked_claims`
  are sent once FormuLab's claim reviews record them.
- FormuLab Server stays down until the ERP announces the S04 real-server acceptance.

## Not changing

- Finished-product SDS: rendering, approval and the artifact flow stay as in ECO-01.012 and ECO-03.005.
- FormuLab does not write prices, suppliers or stock. Stock counts stay in the ERP.
- No FormuLab approval level is added for pilots.

# AI approval council (advisory)

COUNCIL-01.001, owner decision D-COUNCIL-01-1 (2026-12-04): "konseyi danisman modelinde kur".

The council is Claude reviewing the evidence for **one approval decision of one saved formulation version** (pilot or production approval) and recording an advisory recommendation. It does not decide.

## Rules

- Advisory only. A council record never approves, rejects or verifies anything, and never fills in the decision form. The owner makes every approval on the Approval page.
- Reviewers are AI identities (`ai:claude-council/<member>`, labelled "AI review, advisory"). The recorder sets this itself; a council record can never carry a person's name.
- Missing stays missing. A member who did not review, or who lacks evidence, means the council cannot recommend approval.
- Any member recommending rejection makes the council's recommendation a rejection.
- Supplier reference formulas are reference evidence, not measured validation. SDS/TDS facts are not performance proof. Safety, regulatory, compatibility, manufacturing and availability gates outrank everything else.

## Members

| Member | Reviews |
|---|---|
| `formulation_chemistry` | Composition, totals, functions, compatibility findings, reference-formula support |
| `safety_regulatory` | Safety findings, GHS and SDS reviews, regulatory findings and human regulatory reviews, claims and labels |
| `quality_laboratory` | Laboratory trials, required and critical tests, deviations, corrective actions, stability study and packaging compatibility |
| `cost_supply` | Cost snapshot, material prices and suppliers, availability of every line's material |

## Running it

1. Pick a version that is up for approval (`data/formulations/<formulationId>/versions/<versionId>.json`) and the requested status.
2. Run one Claude reviewer per member. Each reads that version and the records it names in `data/master`, and returns a verdict (`recommend_approve`, `recommend_reject` or `insufficient_evidence`), 1–20 reasons, and the records it read.
3. Record the verdicts:

   ```
   python runtime/pipeline/approval_council.py data <verdicts.json>
   ```

   with `{"formulationId", "versionId", "targetStatus", "members": [{"member", "verdict", "reasons", "evidence"}]}`. A version that is not saved is refused, and the same verdict is recorded only once.

4. The Approval page shows the council's recommendation above the decision, with each member's reasons and the time of the review. Evidence recorded after that time is not reflected; run the council again.

-- ECO-03.008: pilot feedback and the ERP staff's decision on an imported draft recipe are not in contract v1
-- (ERP lead, 2026-12-03); FormuLab people record them on the release's event log by hand.
ALTER TABLE formula_release_events DROP CONSTRAINT formula_release_events_event_check;
ALTER TABLE formula_release_events ADD CONSTRAINT formula_release_events_event_check
  CHECK (event IN ('prepared', 'send_failed', 'imported', 'refused', 'revoked', 'pilot_feedback', 'erp_decision'));

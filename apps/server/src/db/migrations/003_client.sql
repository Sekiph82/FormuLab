-- ECO-02.006: desktop client mode. A desktop replays queued submissions after a reconnect with the same
-- Idempotency-Key, so one submission never becomes two jobs. The access log records which device and
-- client version made each request.
ALTER TABLE jobs ADD COLUMN idempotency_key text;
CREATE UNIQUE INDEX jobs_idempotency ON jobs (company_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE access_log ADD COLUMN device_id text, ADD COLUMN client_version text;

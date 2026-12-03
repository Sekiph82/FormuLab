-- ECO-03.004: commands FormuLab forwards to the ERP on behalf of a signed-in person. Stored before they
-- are sent, sent with a fixed idempotency key (a retry after a lost answer gets the ERP's stored result),
-- and kept with the ERP's answer.
CREATE TABLE erp_commands (
  id               uuid        PRIMARY KEY,
  company_id       text        NOT NULL,
  idempotency_key  text        NOT NULL,
  created_by       text        NOT NULL,
  type             text        NOT NULL,
  command          jsonb       NOT NULL,
  command_sha256   text        NOT NULL,
  state            text        NOT NULL CHECK (state IN ('queued', 'applied', 'pending_approval', 'rejected')),
  result           jsonb,
  last_error       text,
  attempts         integer     NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at       timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (company_id, idempotency_key)
);
CREATE INDEX erp_commands_queued ON erp_commands (created_at) WHERE state = 'queued';

-- ECO-03.003: read-only projections of ERP master data from the ERP change feed (contract v1).
-- The ERP owns these records. FormuLab applies each record version once, in feed order, and keeps
-- every version it received (prices and exchange rates are never rewritten in place).
CREATE TABLE erp_projections (
  company_id    text        NOT NULL,
  entity        text        NOT NULL,
  record_id     uuid        NOT NULL,
  version       integer     NOT NULL CHECK (version >= 1),
  sequence      bigint      NOT NULL,
  op            text        NOT NULL CHECK (op IN ('upsert', 'tombstone')),
  data          jsonb,
  committed_at  timestamptz NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (company_id, entity, record_id)
);

CREATE TABLE erp_projection_history (
  company_id    text        NOT NULL,
  entity        text        NOT NULL,
  record_id     uuid        NOT NULL,
  version       integer     NOT NULL,
  sequence      bigint      NOT NULL,
  op            text        NOT NULL,
  data          jsonb,
  committed_at  timestamptz NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (company_id, entity, record_id, version)
);
CREATE TRIGGER erp_projection_history_immutable BEFORE UPDATE OR DELETE ON erp_projection_history FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

CREATE TABLE erp_sync_state (
  company_id      text        PRIMARY KEY,
  erp_company_id  uuid,
  cursor          text,
  last_sequence   bigint      NOT NULL DEFAULT 0,
  last_snapshot   uuid,
  last_success_at timestamptz,
  last_error      text,
  last_error_at   timestamptz
);

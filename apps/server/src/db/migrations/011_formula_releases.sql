-- ECO-03.007: formula releases sent to the ERP. A release is written once and never changed; what happens
-- to it afterwards (sent, imported, refused, superseded, revoked) is an append-only event log.
CREATE TABLE formula_releases (
  release_id      uuid        PRIMARY KEY,
  company_id      text        NOT NULL,
  formulation_id  text        NOT NULL,
  version_id      text        NOT NULL,
  supersedes      uuid,
  release         jsonb       NOT NULL,
  release_sha256  text        NOT NULL CHECK (release_sha256 ~ '^[0-9a-f]{64}$'),
  version_sha256  text        NOT NULL CHECK (version_sha256 ~ '^[0-9a-f]{64}$'),
  created_by      text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (company_id, version_id)
);
CREATE TRIGGER formula_releases_immutable BEFORE UPDATE OR DELETE ON formula_releases FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

CREATE TABLE formula_release_events (
  seq         bigserial   PRIMARY KEY,
  release_id  uuid        NOT NULL REFERENCES formula_releases (release_id),
  event       text        NOT NULL CHECK (event IN ('prepared', 'send_failed', 'imported', 'refused', 'revoked')),
  detail      jsonb,
  actor       text        NOT NULL,
  at          timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX formula_release_events_release ON formula_release_events (release_id, seq);
CREATE TRIGGER formula_release_events_immutable BEFORE UPDATE OR DELETE ON formula_release_events FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

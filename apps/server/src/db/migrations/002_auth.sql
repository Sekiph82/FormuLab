-- FormuLab Server migration 002 (ECO-02.004): local accounts until the company identity provider
-- exists (ERP gate E3), opaque bearer sessions stored only as SHA-256, and an append-only access log.

CREATE TABLE users (
  id              text        PRIMARY KEY,
  company_id      text        NOT NULL,
  username        text        NOT NULL,
  display_name    text        NOT NULL,
  role            text        NOT NULL,
  password_hash   text        NOT NULL,
  active          boolean     NOT NULL DEFAULT true,
  failed_logins   integer     NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (username)
);

CREATE TABLE sessions (
  token_sha256  text        PRIMARY KEY CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
  user_id       text        NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz
);

CREATE TABLE access_log (
  seq          bigserial   PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT clock_timestamp(),
  company_id   text,
  user_id      text,
  method       text        NOT NULL,
  path         text        NOT NULL,
  status       integer     NOT NULL,
  remote       text
);
CREATE INDEX access_log_user ON access_log (user_id, seq);

CREATE TRIGGER access_log_immutable BEFORE UPDATE OR DELETE ON access_log FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

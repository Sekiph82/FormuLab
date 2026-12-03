-- FormuLab Server central store, migration 001 (ECO-02.003).
-- Every row carries company_id (company scope, enforced per request in ECO-02.004).
-- Immutable history is enforced in the database, not only in application code.

CREATE TABLE append_only_collections (
  collection text PRIMARY KEY
);

-- Current state of every masterdata collection record (the desktop's data/master/*.json).
CREATE TABLE records (
  company_id  text        NOT NULL,
  collection  text        NOT NULL,
  record_key  text        NOT NULL,
  revision    integer     NOT NULL CHECK (revision >= 1),
  body        jsonb       NOT NULL,
  updated_by  text        NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, collection, record_key)
);

-- Every revision ever written; never updated or deleted.
CREATE TABLE record_revisions (
  company_id  text        NOT NULL,
  collection  text        NOT NULL,
  record_key  text        NOT NULL,
  revision    integer     NOT NULL,
  body        jsonb       NOT NULL,
  written_by  text        NOT NULL,
  written_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, collection, record_key, revision)
);

CREATE TABLE formulations (
  company_id  text        NOT NULL,
  id          text        NOT NULL,
  body        jsonb       NOT NULL,
  updated_by  text        NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id)
);

-- Saved formulation versions: write-once, bound to their formulab.version-content.v1 digest.
CREATE TABLE formulation_versions (
  company_id      text        NOT NULL,
  id              text        NOT NULL,
  formulation_id  text        NOT NULL,
  version_number  integer     NOT NULL CHECK (version_number >= 1),
  content_sha256  text        NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  body            jsonb       NOT NULL,
  created_by      text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id),
  UNIQUE (company_id, formulation_id, version_number),
  FOREIGN KEY (company_id, formulation_id) REFERENCES formulations (company_id, id)
);

CREATE TABLE approval_records (
  company_id              text        NOT NULL,
  id                      text        NOT NULL,
  formulation_id          text        NOT NULL,
  version_id              text        NOT NULL,
  version_content_sha256  text        CHECK (version_content_sha256 IS NULL OR version_content_sha256 ~ '^[0-9a-f]{64}$'),
  body                    jsonb       NOT NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, id),
  FOREIGN KEY (company_id, version_id) REFERENCES formulation_versions (company_id, id)
);

CREATE TABLE audit_events (
  seq             bigserial   PRIMARY KEY,
  company_id      text        NOT NULL,
  formulation_id  text        NOT NULL,
  body            jsonb       NOT NULL,
  recorded_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_formulation ON audit_events (company_id, formulation_id, seq);

CREATE TABLE jobs (
  id            uuid        PRIMARY KEY,
  company_id    text        NOT NULL,
  kind          text        NOT NULL,
  input         jsonb,
  input_sha256  text        NOT NULL,
  submitted_by  text        NOT NULL,
  state         text        NOT NULL CHECK (state IN ('queued', 'running', 'cancelling', 'succeeded', 'failed', 'cancelled')),
  progress      jsonb       NOT NULL DEFAULT '[]'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  started_at    timestamptz,
  finished_at   timestamptz,
  worker_id     text,
  result        jsonb,
  error         text
);
CREATE INDEX jobs_queue ON jobs (created_at) WHERE state = 'queued';

CREATE FUNCTION formulab_forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER record_revisions_immutable BEFORE UPDATE OR DELETE ON record_revisions FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();
CREATE TRIGGER formulation_versions_immutable BEFORE UPDATE OR DELETE ON formulation_versions FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();
CREATE TRIGGER approval_records_immutable BEFORE UPDATE OR DELETE ON approval_records FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();
CREATE TRIGGER audit_events_immutable BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

CREATE FUNCTION formulab_enforce_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM append_only_collections WHERE collection = OLD.collection) THEN
    RAISE EXCEPTION 'records in % are append-only', OLD.collection USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE TRIGGER records_append_only BEFORE UPDATE OR DELETE ON records FOR EACH ROW EXECUTE FUNCTION formulab_enforce_append_only();

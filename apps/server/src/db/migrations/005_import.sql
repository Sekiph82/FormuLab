-- ECO-02.008: non-destructive migration of a desktop's local records and accounts into the central store.
-- A batch only adds what the server does not have; it never overwrites server data. Rolling a batch
-- back removes its records from the current state only where nobody has changed them since, and
-- deactivates the accounts it created. History rows stay.
CREATE TABLE migration_batches (
  id              uuid        PRIMARY KEY,
  company_id      text        NOT NULL,
  created_by      text        NOT NULL,
  source_device   text,
  created_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  report          jsonb       NOT NULL,
  rolled_back_at  timestamptz,
  rolled_back_by  text,
  rollback_report jsonb
);

CREATE TABLE migration_batch_items (
  batch_id    uuid    NOT NULL REFERENCES migration_batches (id),
  seq         integer NOT NULL,
  kind        text    NOT NULL CHECK (kind IN ('record', 'user')),
  collection  text,
  record_key  text,
  revision    integer,
  user_id     text,
  PRIMARY KEY (batch_id, seq)
);
CREATE TRIGGER migration_batch_items_immutable BEFORE UPDATE OR DELETE ON migration_batch_items FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

-- Which batch wrote a revision (NULL for ordinary writes).
ALTER TABLE record_revisions ADD COLUMN migration_batch uuid;

-- Append-only records stay append-only, with one narrow exception: rolling back the migration batch that
-- wrote a record's current revision, inside that rollback's own transaction. Its history row stays.
CREATE OR REPLACE FUNCTION formulab_enforce_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM record_revisions r
     WHERE r.company_id = OLD.company_id AND r.collection = OLD.collection AND r.record_key = OLD.record_key
       AND r.revision = OLD.revision AND r.migration_batch IS NOT NULL
       AND r.migration_batch::text = current_setting('formulab.rollback_batch', true)
  ) THEN
    RETURN OLD;
  END IF;
  IF EXISTS (SELECT 1 FROM append_only_collections WHERE collection = OLD.collection) THEN
    RAISE EXCEPTION 'records in % are append-only', OLD.collection USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

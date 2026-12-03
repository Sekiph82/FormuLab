-- ECO-02.007: multi-user collaboration.
-- A write made against an older revision is never applied over someone else's newer work and never
-- lost: it is kept as a conflict branch until someone applies or discards it. Branches and their
-- resolutions are append-only.
CREATE TABLE record_conflicts (
  id                uuid        PRIMARY KEY,
  company_id        text        NOT NULL,
  collection        text        NOT NULL,
  record_key        text        NOT NULL,
  base_revision     integer     NOT NULL CHECK (base_revision >= 0),
  current_revision  integer     NOT NULL CHECK (current_revision >= 0),
  body              jsonb       NOT NULL,
  written_by        text        NOT NULL,
  written_at        timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX record_conflicts_record ON record_conflicts (company_id, collection, record_key);

CREATE TABLE record_conflict_resolutions (
  conflict_id  uuid        PRIMARY KEY REFERENCES record_conflicts (id),
  company_id   text        NOT NULL,
  resolution   text        NOT NULL CHECK (resolution IN ('applied', 'discarded')),
  revision     integer,
  resolved_by  text        NOT NULL,
  resolved_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((resolution = 'applied') = (revision IS NOT NULL))
);

CREATE TRIGGER record_conflicts_immutable BEFORE UPDATE OR DELETE ON record_conflicts FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();
CREATE TRIGGER record_conflict_resolutions_immutable BEFORE UPDATE OR DELETE ON record_conflict_resolutions FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

-- Formulation drafts belong to one person. Only the author writes their draft; a draft is visible to
-- others only when its author shares it. Every draft revision is kept.
CREATE TABLE formulation_drafts (
  company_id      text        NOT NULL,
  formulation_id  text        NOT NULL,
  owner_id        text        NOT NULL,
  revision        integer     NOT NULL CHECK (revision >= 1),
  shared          boolean     NOT NULL,
  body            jsonb       NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (company_id, formulation_id, owner_id)
);

CREATE TABLE formulation_draft_revisions (
  company_id      text        NOT NULL,
  formulation_id  text        NOT NULL,
  owner_id        text        NOT NULL,
  revision        integer     NOT NULL,
  shared          boolean     NOT NULL,
  body            jsonb       NOT NULL,
  written_at      timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (company_id, formulation_id, owner_id, revision)
);
CREATE TRIGGER formulation_draft_revisions_immutable BEFORE UPDATE OR DELETE ON formulation_draft_revisions FOR EACH ROW EXECUTE FUNCTION formulab_forbid_change();

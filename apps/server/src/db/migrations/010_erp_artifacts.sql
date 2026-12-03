-- ECO-03.005: files FormuLab has placed in ERP storage for formula releases (content-addressed). A file
-- with the same digest is never uploaded twice.
CREATE TABLE erp_artifacts (
  company_id      text        NOT NULL,
  content_sha256  text        NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  kind            text        NOT NULL,
  version_id      text,
  artifact        jsonb       NOT NULL,
  uploaded_by     text        NOT NULL,
  uploaded_at     timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (company_id, content_sha256)
);
CREATE INDEX erp_artifacts_version ON erp_artifacts (company_id, version_id, kind);

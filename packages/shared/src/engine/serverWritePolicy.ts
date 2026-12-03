/**
 * ECO-02.007 — which collections FormuLab Server may write through its generic record endpoint.
 *
 * The desktop writes these collections only through dedicated, validating paths: immutable supplier
 * evidence (own append commands), records whose actor/time fields the backend stamps, and rules whose
 * verification needs the `verify` capability. The server refuses generic writes to them until each has
 * its own server endpoint with the same rules, so a client can never forge a stamp through the server.
 * Kept in parity with `apps/desktop/src-tauri/src/masterdata.rs` by a test.
 */
export const SERVER_REFUSED_GENERIC_WRITES = [
  // ensure_generic_collection_write_allowed: immutable supplier evidence
  "supplier_document_acquisitions",
  "reference_formulations",
  "reference_formulation_reviews",
  "reference_formulation_ai_reviews",
  "approval_council_reviews",
  "reference_formulation_normalizations",
  "supplier_sds_product_evidence",
  "supplier_product_evidence",
  "identity_field_reviews",
  // upsert_master_records: backend-stamped actor and time fields
  "safety_resolutions",
  "ghs_classification_reviews",
  "regulatory_changes",
  "regulatory_reverifications",
  "eln_entries",
  "eln_reviews",
  "lab_samples",
  "lab_sample_events",
  "fragrance_declarations",
  "sds_reviews",
  // validate_verified_rule_writes: verification needs the `verify` capability
  "safety_rules",
  "compatibility_rules",
] as const;

const REFUSED: ReadonlySet<string> = new Set(SERVER_REFUSED_GENERIC_WRITES);

export function serverGenericWriteAllowed(collection: string): boolean {
  return !REFUSED.has(collection);
}

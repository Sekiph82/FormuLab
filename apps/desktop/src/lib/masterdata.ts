/**
 * Master-data access: materials, suppliers, prices, inventory, packaging,
 * exchange rates, factory profiles and cost snapshots.
 *
 * Thin bindings over the Rust store. The collection names are the same
 * allow-list the Rust side enforces — repeating them here as a union type means
 * a typo is a compile error rather than a runtime "unknown collection".
 */
import type {
  ApprovalPolicy,
  ApprovalPolicyRevision,
  AlternativeRankingRecord,
  ClaimEvidenceLink,
  ClaimReview,
  ClaimReviewRevocation,
  CompatibilityRule,
  CompatibilitySnapshot,
  ConnectorConnection,
  CorrectiveAction,
  CostSnapshot,
  DataExchangeExportJob,
  DataExchangeImportJob,
  DataExchangeImportRowResult,
  DataExchangeSchemaVersion,
  DoeAnalysis,
  DoeCandidate,
  DoeConstraint,
  DoeDesign,
  DoeFactor,
  DoeObservation,
  DoeResponse,
  DoeReviewAction,
  DoeRun,
  DoeStudy,
  ExchangeRate,
  ExternalIdCrosswalk,
  FactoryCostProfile,
  FinishedProduct,
  FinishedProductSpecification,
  FormulaCostOverride,
  FormulaVersionEquivalence,
  GeneratedDocumentRecord,
  InventoryRecord,
  LabelArtwork,
  LabelContentBlock,
  LabelReview,
  LabelReviewRevocation,
  LaboratoryStandard,
  LaboratoryTestMethod,
  LaboratoryTrial,
  MasterProductFamily,
  MaterialDocument,
  MaterialHazardRecord,
  MaterialPrice,
  MaterialSupplier,
  MappingProfile,
  OptimizationProfile,
  OptimizationRun,
  OptimizationScenario,
  PredictiveModelArtifact,
  PackagingBom,
  PackagingComponent,
  ProcessParameter,
  ProductClaim,
  ProductLabel,
  RawMaterial,
  RegulatoryDossier,
  RegulatoryDossierEvidenceItem,
  RegulatoryDossierManualRequirementAction,
  RegulatoryDossierRequirement,
  RegulatoryDossierReview,
  RegulatoryDossierReviewRevocation,
  RegulatoryDossierSubmission,
  RegulatoryEvidenceConfirmation,
  RegulatoryEvidenceConfirmationRevocation,
  RegulatoryRequirementEvidenceLink,
  RegulatoryReview,
  RegulatoryReviewEquivalence,
  RegulatoryReviewRevocation,
  RegulatoryRule,
  RegulatoryRuleRevision,
  ReferenceFormulationRecord,
  ReferenceFormulationNormalizationVersion,
  ReferenceFormulationImportJob,
  ReferenceFormulationImportFile,
  ReferenceFormulationReview,
  ApprovalCouncilReview,
  ReverseFormulationStudy,
  BenchmarkProduct,
  BenchmarkEvidenceItem,
  IngredientDeclarationLine,
  IdentityFieldReview,
  AnalyticalCompositionResult,
  TargetProductProfile,
  ReverseConstraintSet,
  IngredientMapping,
  SubstitutionRule,
  ReverseFormulaCandidate,
  CandidateScoreExplanation,
  SafetyResolution,
  GhsClassificationReview,
  SdsReview,
  FragranceDeclaration,
  LabSample,
  LabSampleEvent,
  LabNotebookEntry,
  LabNotebookReview,
  RegulatoryChange,
  RegulatoryReverification,
  SafetyRule,
  SafetySnapshot,
  StabilityFailure,
  StabilityResult,
  StabilitySample,
  StabilityStudy,
  SubstitutionRun,
  Supplier,
  SupplierAcquisitionJob,
  SupplierAcquisitionJobItem,
  SupplierDocumentAcquisition,
  SupplierSdsProductEvidenceRecord,
  SupplierProductDocumentEvidence,
  SupplierProductCardVersion,
  SupplierProductClaimReview,
  SupplierProductEvidenceRecord,
  TestDefinition,
  TestResult,
  TrialComparison,
  TrialDeviation,
} from "@formulab/shared";
import { isTauri } from "./tauri";
import { currentSessionToken } from "./sessionToken";
import type { MasterdataCollection } from "@formulab/shared";
import { supplierProductEvidenceRecordSchema, supplierSdsProductEvidenceRecordSchema } from "@formulab/shared";
import { inventoryFromErp, packagingBomsFromErp, type ErpProjection } from "@formulab/shared";
import { serverClientReadErp } from "./serverClient";

/** Phase 13 Session 4A: now derived from `@formulab/shared`'s
 *  `MasterdataCollection` (`masterdataPolicyAreas.ts`) — the same 103-name
 *  list `masterdata.rs`'s `COLLECTIONS` and the generated policy-area
 *  fixture both answer to, not a second hand-typed union that could drift
 *  from either. */
export type Collection = MasterdataCollection;

interface CollectionTypes {
  materials: RawMaterial;
  suppliers: Supplier;
  material_prices: MaterialPrice;
  inventory: InventoryRecord;
  packaging_components: PackagingComponent;
  packaging_boms: PackagingBom;
  exchange_rates: ExchangeRate;
  factory_profiles: FactoryCostProfile;
  cost_snapshots: CostSnapshot;
  material_suppliers: MaterialSupplier;
  compatibility_rules: CompatibilityRule;
  compatibility_snapshots: CompatibilitySnapshot;
  safety_rules: SafetyRule;
  safety_snapshots: SafetySnapshot;
  safety_resolutions: SafetyResolution;
  ghs_classification_reviews: GhsClassificationReview;
  sds_reviews: SdsReview;
  fragrance_declarations: FragranceDeclaration;
  lab_samples: LabSample;
  lab_sample_events: LabSampleEvent;
  eln_entries: LabNotebookEntry;
  eln_reviews: LabNotebookReview;
  regulatory_changes: RegulatoryChange;
  regulatory_reverifications: RegulatoryReverification;
  material_hazard_records: MaterialHazardRecord;
  optimization_profiles: OptimizationProfile;
  optimization_runs: OptimizationRun;
  optimization_scenarios: OptimizationScenario;
  predictive_models: PredictiveModelArtifact;
  alternative_rankings: AlternativeRankingRecord;
  substitution_runs: SubstitutionRun;
  laboratory_trials: LaboratoryTrial;
  test_definitions: TestDefinition;
  test_results: TestResult;
  trial_comparisons: TrialComparison;
  trial_deviations: TrialDeviation;
  corrective_actions: CorrectiveAction;
  laboratory_standards: LaboratoryStandard;
  laboratory_test_methods: LaboratoryTestMethod;
  stability_studies: StabilityStudy;
  stability_samples: StabilitySample;
  stability_results: StabilityResult;
  stability_failures: StabilityFailure;
  approval_policies: ApprovalPolicy;
  approval_policy_revisions: ApprovalPolicyRevision;
  approval_council_reviews: ApprovalCouncilReview;
  formula_version_equivalences: FormulaVersionEquivalence;
  regulatory_rules: RegulatoryRule;
  regulatory_rule_revisions: RegulatoryRuleRevision;
  regulatory_reviews: RegulatoryReview;
  regulatory_review_revocations: RegulatoryReviewRevocation;
  regulatory_evidence_confirmations: RegulatoryEvidenceConfirmation;
  regulatory_evidence_confirmation_revocations: RegulatoryEvidenceConfirmationRevocation;
  regulatory_review_equivalences: RegulatoryReviewEquivalence;
  regulatory_dossiers: RegulatoryDossier;
  regulatory_dossier_requirements: RegulatoryDossierRequirement;
  regulatory_evidence_items: RegulatoryDossierEvidenceItem;
  regulatory_requirement_evidence_links: RegulatoryRequirementEvidenceLink;
  regulatory_dossier_reviews: RegulatoryDossierReview;
  regulatory_dossier_review_revocations: RegulatoryDossierReviewRevocation;
  regulatory_dossier_submissions: RegulatoryDossierSubmission;
  regulatory_dossier_manual_requirement_actions: RegulatoryDossierManualRequirementAction;
  product_claims: ProductClaim;
  claim_evidence_links: ClaimEvidenceLink;
  claim_reviews: ClaimReview;
  claim_review_revocations: ClaimReviewRevocation;
  product_labels: ProductLabel;
  label_content_blocks: LabelContentBlock;
  label_artworks: LabelArtwork;
  label_reviews: LabelReview;
  label_review_revocations: LabelReviewRevocation;
  doe_studies: DoeStudy;
  doe_factors: DoeFactor;
  doe_constraints: DoeConstraint;
  doe_responses: DoeResponse;
  doe_designs: DoeDesign;
  doe_runs: DoeRun;
  doe_observations: DoeObservation;
  doe_analyses: DoeAnalysis;
  doe_candidates: DoeCandidate;
  doe_review_actions: DoeReviewAction;
  product_families: MasterProductFamily;
  finished_products: FinishedProduct;
  finished_product_specifications: FinishedProductSpecification;
  material_documents: MaterialDocument;
  supplier_document_acquisitions: SupplierDocumentAcquisition;
  supplier_sds_product_evidence: SupplierSdsProductEvidenceRecord;
  supplier_product_evidence: SupplierProductEvidenceRecord;
  identity_field_reviews: IdentityFieldReview;
  reference_formulations: ReferenceFormulationRecord;
  reference_formulation_reviews: ReferenceFormulationReview;
  reference_formulation_ai_reviews: ReferenceFormulationReview;
  reference_formulation_normalizations: ReferenceFormulationNormalizationVersion;
  reference_formulation_import_jobs: ReferenceFormulationImportJob;
  reference_formulation_import_files: ReferenceFormulationImportFile;
  supplier_acquisition_jobs: SupplierAcquisitionJob;
  supplier_acquisition_job_items: SupplierAcquisitionJobItem;
  process_parameters: ProcessParameter;
  formula_cost_overrides: FormulaCostOverride;
  data_exchange_import_jobs: DataExchangeImportJob;
  data_exchange_import_row_results: DataExchangeImportRowResult;
  data_exchange_export_jobs: DataExchangeExportJob;
  data_exchange_schema_versions: DataExchangeSchemaVersion;
  reverse_formulation_studies: ReverseFormulationStudy;
  benchmark_products: BenchmarkProduct;
  benchmark_evidence_items: BenchmarkEvidenceItem;
  ingredient_declaration_lines: IngredientDeclarationLine;
  analytical_composition_results: AnalyticalCompositionResult;
  target_product_profiles: TargetProductProfile;
  reverse_constraint_sets: ReverseConstraintSet;
  ingredient_mappings: IngredientMapping;
  substitution_rules: SubstitutionRule;
  reverse_formula_candidates: ReverseFormulaCandidate;
  candidate_score_explanations: CandidateScoreExplanation;
  generated_document_records: GeneratedDocumentRecord;
  mapping_profiles: MappingProfile;
  external_id_crosswalks: ExternalIdCrosswalk;
  connector_connections: ConnectorConnection;
}

/** Phase 13 Session 4: `token` is attached here, once, for every command in
 *  this file that expects it (all but `list_master_collections`, which
 *  takes no arguments at all — an extra field Tauri's command deserializer
 *  doesn't declare is simply ignored, so this stays a single shared
 *  helper). See `formulations.ts`'s `call()` for the full rationale. */
async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isTauri) throw new Error("not-desktop");
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, { token: currentSessionToken(), ...args });
}

/**
 * The reference formula corpus is several hundred MB and immutable; pages that list it and
 * build its search index read it more than once. Keep one copy until this app writes to it.
 * ponytail: a change made to the file outside the app shows only after a restart.
 */
let referenceFormulationRows: Promise<unknown[]> | null = null;

export async function listRecords<C extends Collection>(
  collection: C,
): Promise<CollectionTypes[C][]> {
  if (!isTauri) return [];
  if (collection === "reference_formulations") {
    const rows = referenceFormulationRows ??= call<unknown[]>("list_master_records", { collection });
    rows.catch(() => { if (referenceFormulationRows === rows) referenceFormulationRows = null; });
    return [...(await rows)] as CollectionTypes[C][];
  }
  if (collection === "inventory" || collection === "packaging_boms") {
    const erp = await erpReplacementRecords(collection);
    if (erp) return erp as CollectionTypes[C][];
  }
  return call<CollectionTypes[C][]>("list_master_records", { collection });
}

/**
 * ECO-03.013: once the server reports the ERP replacement of inventory or packaging BOMs as verified
 * (ECO-03.009), every reader (availability, cost, compatibility, Materials) gets the ERP's stock and
 * packaging BOMs; the frozen local records stay untouched and are not read. `null`: not replaced, or no
 * server answer, so the local collection is read. An ERP entity this person cannot read, or that is not
 * cached offline, counts as no records: availability then says unknown, never zero.
 */
async function erpReplacementRecords(collection: "inventory" | "packaging_boms") {
  let replaced: string[];
  try {
    replaced = (await serverClientReadErp<{ verifiedReplacements?: string[] }>("status"))?.records?.verifiedReplacements ?? [];
  } catch {
    return null;
  }
  if (!replaced.includes(collection)) return null;
  const read = (entity: string) =>
    serverClientReadErp<ErpProjection[]>(entity).then((r) => (Array.isArray(r?.records) ? r.records : []), () => [] as ErpProjection[]);
  if (collection === "inventory") {
    const [stockBalances, lots, warehouses, materials, crosswalks, coaResults] = await Promise.all(
      ["stock_balance", "lot", "warehouse", "material", "crosswalk", "coa_result"].map(read),
    );
    const asOf = new Date().toISOString().slice(0, 10);
    return inventoryFromErp({ stockBalances, lots, warehouses, materials, crosswalks, coaResults, asOf }).records;
  }
  const [fillingTargets, boms, bomLines, products, packagingItems, crosswalks] = await Promise.all(
    ["filling_target", "bom", "bom_line", "product", "packaging_item", "crosswalk"].map(read),
  );
  return packagingBomsFromErp({ fillingTargets, boms, bomLines, products, packagingItems, crosswalks }).boms;
}

/** Persist one immutable SDS extraction snapshot after the document acquisition exists. */
export async function appendSupplierSdsProductEvidenceRecord(
  evidence: SupplierSdsProductEvidenceRecord,
): Promise<SupplierSdsProductEvidenceRecord> {
  const parsed = supplierSdsProductEvidenceRecordSchema.parse(evidence);
  return call<SupplierSdsProductEvidenceRecord>("append_supplier_sds_product_evidence", { evidence: parsed });
}

/** Persist one immutable SDS/TDS product claim or product-card version. */
export async function appendSupplierProductEvidenceUpdate(
  evidence: SupplierProductDocumentEvidence,
  cardVersion: SupplierProductCardVersion,
): Promise<{ evidence: SupplierProductDocumentEvidence; cardVersion: SupplierProductCardVersion }> {
  const parsedEvidence = supplierProductEvidenceRecordSchema.parse(evidence);
  const parsedCardVersion = supplierProductEvidenceRecordSchema.parse(cardVersion);
  if (parsedEvidence.recordType !== "document" || parsedCardVersion.recordType !== "card_version") {
    throw new Error("A product evidence update requires a document snapshot and card version.");
  }
  return call("append_supplier_product_evidence", { evidence: parsedEvidence, cardVersion: parsedCardVersion });
}

/** Append a decision for one exact cited claim; Rust supplies trusted reviewer identity and time. */
export async function appendSupplierProductClaimReview(
  review: Omit<SupplierProductClaimReview, "reviewedBy" | "reviewerRole" | "reviewedAt">,
): Promise<SupplierProductClaimReview> {
  const parsed = supplierProductEvidenceRecordSchema.parse(review);
  if (parsed.recordType !== "claim_review") throw new Error("A supplier product claim review is required.");
  return call<SupplierProductClaimReview>("append_supplier_product_claim_review", { review: parsed });
}

/** Persist a named human's immutable, field-level supplier identity decision. */
export async function appendIdentityFieldReviewRecord(
  review: Omit<IdentityFieldReview, "reviewedBy" | "reviewerRole" | "reviewedAt">,
): Promise<IdentityFieldReview> {
  return call<IdentityFieldReview>("append_identity_field_review", { review });
}

export interface UpsertResult {
  inserted: number;
  updated: number;
  total: number;
}

/**
 * Insert or update by stable code.
 *
 * Append-only collections (prices, exchange rates, cost snapshots) reject an
 * existing code at the storage layer — historical records are not editable, and
 * the error says so rather than silently overwriting.
 */
export async function upsertRecords<C extends Collection>(
  collection: C,
  records: CollectionTypes[C][],
): Promise<UpsertResult> {
  if (collection === "supplier_document_acquisitions") {
    return call<UpsertResult>("append_supplier_document_acquisitions", { records });
  }
  if (collection === "reference_formulations") {
    try {
      return await call<UpsertResult>("append_reference_formulations", { records });
    } finally {
      referenceFormulationRows = null;
    }
  }
  return call<UpsertResult>("upsert_master_records", { collection, records });
}

/** Persist a field-level formulation review through the native authorization boundary. */
export async function appendReferenceFormulationReviewRecord(
  review: ReferenceFormulationReview,
): Promise<ReferenceFormulationReview> {
  return call<ReferenceFormulationReview>("append_reference_formulation_review", { review });
}

/** Persist a candidate-only normalization version through native source/version validation. */
export async function appendReferenceFormulationNormalizationRecord(
  normalization: ReferenceFormulationNormalizationVersion,
): Promise<ReferenceFormulationNormalizationVersion> {
  return call<ReferenceFormulationNormalizationVersion>("append_reference_formulation_normalization", { normalization });
}

/** Append many normalization versions in one native write; all pass or none is stored. */
export async function appendReferenceFormulationNormalizationRecords(
  normalizations: ReferenceFormulationNormalizationVersion[],
): Promise<number> {
  return call<number>("append_reference_formulation_normalizations", { normalizations });
}

/** Store owner-selected PDF bytes by verified content hash in the project document store. */
export async function storeSupplierDocumentPdf(
  bytes: Uint8Array,
  expectedSha256: string,
): Promise<{ sha256: string; byte_size: number; relative_path: string; deduplicated: boolean }> {
  if (!/^[a-f0-9]{64}$/i.test(expectedSha256)) throw new Error("Supplier document hash is invalid.");
  return call("store_supplier_document_pdf", { bytes: Array.from(bytes), expectedSha256 });
}

/** The offline reader's (MinerU) output for a stored PDF, located by content hash; null when there is none. */
export async function readSupplierDocumentReaderOutput(sha256: string): Promise<string | null> {
  if (!/^[a-f0-9]{64}$/i.test(sha256)) throw new Error("Supplier document hash is invalid.");
  return call<string | null>("read_supplier_document_reader_output", { sha256 });
}

/** Open an acquired source PDF through the native hash-verified project boundary. */
export async function openSupplierDocumentPdf(sha256: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/i.test(sha256)) throw new Error("Supplier document hash is invalid.");
  await call("open_supplier_document_pdf", { sha256 });
}

/** Read a source PDF only by its stored, native-verified content hash. */
export async function readSupplierDocumentPdf(sha256: string): Promise<Uint8Array> {
  if (!/^[a-f0-9]{64}$/i.test(sha256)) throw new Error("Supplier document hash is invalid.");
  const bytes = await call<number[]>("read_supplier_document_pdf", { sha256 });
  return Uint8Array.from(bytes);
}

export async function deleteRecord(collection: Collection, code: string): Promise<void> {
  await call("delete_master_record", { collection, code });
}

/** Copy a collection aside before a destructive change. Returns the path. */
export async function backupCollection(collection: Collection): Promise<string> {
  return call<string>("backup_master_collection", { collection });
}

/**
 * Load a collection, seeding it from `seed` the first time it is ever empty.
 *
 * Used for the compatibility/safety rule libraries: they ship as code
 * (`SEED_COMPATIBILITY_RULES` / `SEED_SAFETY_RULES`) so the app has a rule
 * set on first run with no import step, but from that point on they live in
 * the project's own data and are editable — re-seeding never overwrites an
 * edit, because it only runs when the collection is still empty.
 *
 * Outside Tauri (a non-desktop context, e.g. a component test), there is no
 * collection to persist into at all — `listRecords` already degrades to `[]`
 * for exactly this reason. Mirror that here by returning `seed` directly
 * rather than attempting `upsertRecords`, which would otherwise throw
 * `"not-desktop"` (`call()`'s own guard) on every render.
 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Seed rows whose stored copy nobody has edited (it still carries the seed's own updatedAt)
 * but whose shipped seed has since been corrected — e.g. a safety rule that flagged water as a
 * flammable solvent. A row a person edited has a later updatedAt and is never returned. Only
 * the seed's own fields are compared, so defaults added on read never force a rewrite.
 */
export function staleSeedRows<T>(existing: readonly unknown[], seed: readonly T[]): T[] {
  const keyOf = (row: unknown) => {
    const record = row as { id?: unknown; code?: unknown };
    return String(record.id ?? record.code ?? "");
  };
  const stored = new Map(existing.map((row) => [keyOf(row), row as Record<string, unknown>]));
  return seed.filter((row) => {
    const current = stored.get(keyOf(row));
    const fields = row as Record<string, unknown>;
    return current !== undefined && current.updatedAt === fields.updatedAt
      && Object.keys(fields).some((key) => canonical(current[key]) !== canonical(fields[key]));
  });
}

export async function listRecordsSeeded<C extends Collection>(
  collection: C,
  seed: CollectionTypes[C][],
): Promise<CollectionTypes[C][]> {
  if (!isTauri) return seed;
  const existing = await listRecords(collection);
  if (seed.length === 0) return existing;
  if (existing.length === 0) {
    await upsertRecords(collection, seed);
    return listRecords(collection);
  }
  const stale = staleSeedRows(existing, seed);
  if (stale.length === 0) return existing;
  try {
    await upsertRecords(collection, stale);
  } catch {
    return existing; // An append-only collection keeps its stored seed.
  }
  return listRecords(collection);
}

/** Every allow-listed collection name and whether it is append-only — read
 *  directly from the Rust `COLLECTIONS` array (`masterdata.rs`), so this
 *  never drifts from what the storage layer actually enforces. Used by the
 *  schema migration runner to enumerate collections without a second,
 *  hand-maintained list. */
export async function listMasterCollections(): Promise<Array<[string, boolean]>> {
  if (!isTauri) return [];
  return call<Array<[string, boolean]>>("list_master_collections");
}

/**
 * Migration-only: overwrites an entire collection file, including an
 * append-only one — bypasses `upsertRecords`'s refusal to update an
 * existing key. Never call this outside the migration runner, which only
 * reaches it after a verified pre-migration backup already exists.
 */
export async function writeMasterCollectionRaw(
  collection: Collection,
  records: unknown[],
): Promise<void> {
  await call("write_master_collection_raw", { collection, records });
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function newMaterial(code: string, displayName: string): RawMaterial {
  return {
    schemaVersion: "1.0",
    code,
    displayName,
    casNumbers: [],
    ecNumbers: [],
    functions: [],
    // "missing" rather than a zero: nobody has told us the active content yet,
    // and a 0 would silently zero out every active-matter total it appears in.
    activeMatterState: "missing",
    documents: [],
    regulatoryStatuses: [],
    hazardClassifications: [],
    allergens: [],
    incompatibilities: [],
    substituteCodes: [],
    active: true,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
}

export function newSupplier(code: string, displayName: string): Supplier {
  return {
    schemaVersion: "1.0",
    code,
    legalName: displayName,
    displayName,
    currency: "KES",
    // Approval is a quality decision, so a new supplier starts unapproved.
    approved: false,
    qualityStatus: "not_assessed",
    active: true,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
}

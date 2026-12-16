// Stable domain types for FormuLab.
// Imported by the desktop app now, and by the SDK / runtime in later slices.

export type RuntimeStatus = "connecting" | "ready" | "error" | "offline";
export type ModelStatus = "connected" | "disconnected" | "error";

export interface Project {
  id: string;
  name: string;
  sessions: Session[];
}

export type SessionGroup = "Examples" | "Today" | "Active" | "Earlier";

export interface Session {
  id: string;
  projectId: string;
  title: string;
  group: SessionGroup;
  /** Optional right-aligned count badge, e.g. running agents. */
  badge?: number;
  /** Status dot color hint. */
  status?: "idle" | "running" | "done" | "warn";
  blocks: ThreadBlock[];
  inspector?: Inspector;
}

// ---- Thread blocks (center pane) ----

export type ThreadBlock =
  | UserMessageBlock
  | AgentMessageBlock
  | StepSummaryBlock
  | ToolCallBlock
  | ReviewerBlock
  | DataTableBlock
  | FigureBlock
  | ArtifactBlock
  | RunningJobsBlock
  | StatusLineBlock;

export interface UserMessageBlock {
  kind: "user";
  text: string;
}

export interface AgentMessageBlock {
  kind: "agent";
  /** Markdown; inline `code` tokens are rendered as blue mono. */
  markdown: string;
}

export interface StepSummaryBlock {
  kind: "step-summary";
  summary: string;
  steps: number;
  details?: string[];
}

export type ToolCallStatus =
  | "pending"
  | "running"
  | "waiting-approval"
  | "success"
  | "warning"
  | "failed";

/** Closed vocabulary emitted by `toolPresentation()` (apps/desktop/src/lib/runtime.ts)
 *  — never derived from LLM/tool output, so each value maps to a per-key
 *  translation (`session:tool.verb.<Verb>`), not raw text. */
export type ToolVerb = "Ran" | "Created" | "Edited" | "Read" | "Searched" | "Listed" | "Fetched";

export interface ToolCallBlock {
  kind: "tool-call";
  /** What to recognize the step by: a de-noised command, a file path, a
   *  pattern — never the raw `cd … && …` line (that lives in `command`). */
  title: string;
  status: ToolCallStatus;
  /** Right-aligned meta, e.g. "142 lines of output" or "16m 2s". */
  meta?: string;
  /** Display verb rendered before the title ("Ran", "Created", "Edited"…). */
  verb?: ToolVerb;
  /** OpenCode tool name ("bash", "write", …) — picks the detail renderer. */
  tool?: string;
  /** Full command line as executed (bash) — shown in the expanded detail. */
  command?: string;
  filePath?: string;
  /** Written file content (write tools), for the inline detail view. */
  content?: string;
  /** Unified diff (edit tools), for the inline detail view. */
  diff?: string;
  /** Live stdout tail while the tool is running (already \r-folded + capped). */
  partialOutput?: string;
  /** Final output, for the expanded detail view. */
  output?: string;
  /** Epoch ms — drive the elapsed timer (running) and duration meta (done). */
  startedAt?: number;
  endedAt?: number;
  /** Output of a user-typed "!" command — its detail view opens by default. */
  outputSummary?: string;
  /** Subagent session spawned by this task tool — lets the UI show its live activity. */
  childSessionId?: string;
}

export type FindingLevel = "warn" | "ok" | "error";

/**
 * Which check produced a finding: P0-4's three traceability audits, `domain`
 * for P0-5's domain-correctness gates, and `integrity` for P1-6's
 * analysis-integrity gate. `domain`/`integrity` findings carry their own `tag`
 * (e.g. "physics · units", "stats · prereg") so new checks need no UI change.
 */
export type ReviewCheck = "citation" | "number" | "figure" | "domain" | "integrity";

export interface ReviewFinding {
  level: FindingLevel;
  title: string;
  /** Monospace evidence body. */
  evidence?: string;
  check?: ReviewCheck;
  /** Freeform label shown on the card, overriding the check name (used by
   *  domain-correctness findings, e.g. "earth · crs"). */
  tag?: string;
}

export interface ReviewerBlock {
  kind: "reviewer";
  findings: ReviewFinding[];
  note?: string;
}

export interface DataTableBlock {
  kind: "table";
  columns: string[];
  /** Cells rendered with mono where they look code-like. */
  rows: string[][];
  caption?: string;
}

export interface FigureBlock {
  kind: "figure";
  title: string;
  /** Image URL / data URI; a placeholder this slice. */
  src: string;
  caption?: string;
  /** Reviewer/user pins dropped on the figure. */
  annotations?: FigureAnnotation[];
}

export interface FigureAnnotation {
  index: number;
  note: string;
  /** Percent position of the pin within the image. */
  x: number;
  y: number;
}

/** File the agent produced, surfaced as a traceable artifact in the thread. */
export type ArtifactKind =
  | "figure"
  | "script"
  | "report"
  | "table"
  | "notebook"
  | "model"
  | "data";

export interface ArtifactBlock {
  kind: "artifact";
  /** Workspace-relative path the tool wrote. */
  path: string;
  filename: string;
  artifact: ArtifactKind;
  /** Tool that produced it, e.g. "write" / "edit". */
  tool: string;
  /** Text content when the producing tool carried it (write/edit); absent for binary. */
  content?: string;
  language?: string;
}

export interface RunningJob {
  label: string;
  elapsed: string;
}

export interface RunningJobsBlock {
  kind: "running-jobs";
  title: string; // e.g. "REMOTE · 8"
  jobs: RunningJob[];
}

export interface StatusLineBlock {
  kind: "status-line";
  text: string; // e.g. "8 running · 16m 2s"
  tone?: "running" | "done" | "review" | "error";
  divider?: boolean;
}

// ---- Inspector (right pane) ----

export type Inspector =
  | ArtifactInspector
  | NotebookInspector
  | PdfInspector
  | FilePreviewInspector
  | NotebookFileInspector;

/** Folder tree a root-relative file path resolves in: the active session
 *  workspace (default) or the base folder all session workspaces live under. */
export type FileRoot = "data" | "formulas" | "workspace" | "base";

/** A real .ipynb in the workspace, opened in the runnable notebook editor. */
export interface NotebookFileInspector {
  variant: "notebook-file";
  /** Root-relative path of the notebook. */
  path: string;
  /** Folder tree `path` resolves in (default "workspace"). */
  root?: FileRoot;
}

/** A workspace file surfaced for preview — the agent wrote it OR code produced it.
 *  Rendered by type: HTML → live iframe, PDF → pdf.js, image → <img>, text → code. */
export interface FilePreviewInspector {
  variant: "file";
  path: string;
  filename: string;
  artifact: ArtifactKind;
  language?: string;
  /** Inline text content when known (write/edit tools); else loaded from disk. */
  content?: string;
  /** Folder tree `path` resolves in (default "workspace"). */
  root?: FileRoot;
}

export interface ArtifactVersion {
  label: string; // "v1", "v2"
  /** Per-version overrides; fall back to the inspector-level fields when absent. */
  code?: string;
  executionLog?: string;
  messages?: string[];
  environment?: string;
  reviewPassed?: boolean;
}

export type ArtifactTab =
  | "Code"
  | "Execution Log"
  | "Messages"
  | "Environment"
  | "Review";

export type ArtifactType =
  | "figure"
  | "report"
  | "table"
  | "script"
  | "notebook"
  | "pdf";

export interface ArtifactInspector {
  variant: "artifact";
  title: string;
  /** Name used when downloading the script (defaults to `title`). */
  filename?: string;
  versions: ArtifactVersion[];
  activeVersion: string;
  reviewPassed?: boolean;
  inputs: string[];
  /** Source shown in the Code tab. */
  code: string;
  language: string;
  /** First line number to show. */
  codeStartLine?: number;
  executionLog?: string;
  environment?: string;
  messages?: string[];
}

export interface NotebookCell {
  index: number;
  language: string;
  code: string;
  output?: string;
  /** Base64 PNG from a display_data/execute_result output (e.g. a matplotlib figure). */
  image?: string;
}

export interface NotebookInspector {
  variant: "notebook";
  name: string;
  live: boolean;
  kernelLabel: string;
  kernelNote: string;
  cells: NotebookCell[];
}

export interface PdfInspector {
  variant: "pdf";
  title: string; // "review.pdf"
  /** HTML facsimile document sections rendered as a paper this slice. */
  doc: PdfDoc;
}

export interface PdfDoc {
  title: string;
  subtitle?: string;
  summaryTable?: DataTableBlock;
  figure?: FigureBlock;
  sections: PdfSection[];
}

export interface PdfSection {
  heading: string;
  body: string;
}

// ---- Provenance / citations ----

/** One recorded write of an artifact — a line in `.FormuLab/provenance.jsonl`.
 *  Every agent write appends one, so any artifact can reveal its generating
 *  code, environment, and originating conversation, per version. */
export interface ProvenanceRecord {
  /** Workspace-relative artifact path with `/` separators. */
  path: string;
  /** 1-based version, assigned on append. */
  version: number;
  /** Seconds since the epoch. */
  ts: number;
  /** Tool that produced this version, e.g. "write". */
  tool: string;
  sessionId?: string;
  /** Model configured when the version was recorded. */
  model?: string;
  /** Text the tool wrote (capped); absent for binary or indirect writes. */
  content?: string;
  /** Unified diff of an incremental edit, when the full content wasn't captured
   *  (edits carry a diff, not the whole file). Shown as the version's lineage. */
  diff?: string;
  log?: string;
  /** Runtime environment captured when the version was recorded. */
  env?: ProvenanceEnv;
  /** The run that produced this version, when it came from executing code
   *  (not an authored write). Links the file to its reproducibility recipe. */
  runId?: string;
}

/** The environment a version was produced in — enough to reproduce. */
export interface ProvenanceEnv {
  /** Local Python version, e.g. "3.12.4". */
  python?: string;
  /** OS and architecture, e.g. "macos-aarch64". */
  platform: string;
  /** FormuLab app version that recorded it. */
  app: string;
  /** Installed Python packages (pip freeze), content-addressed to a lockfile. */
  packages?: PackageSnapshot;
  /** Hardware the code executed on (CPU/GPU/accelerator). */
  hardware?: HardwareInfo;
}

/** The silicon a run executed on — the part of reproducibility software can't
 *  capture. Every field is best-effort ("record what we can"). */
export interface HardwareInfo {
  /** CPU brand string, e.g. "Apple M2 Pro" or "Intel Core i7-9750H". */
  cpu?: string;
  /** Logical CPU count. */
  cores?: number;
  /** Total physical memory in GB (rounded). */
  memGb?: number;
  /** GPU model(s), e.g. ["NVIDIA A100-SXM4-40GB"]; empty when none detected. */
  gpu?: string[];
  /** Compute accelerator available: "cuda" | "mps" | "cpu". */
  accelerator?: string;
}

/**
 * One experiment/analysis execution — the reproducibility recipe. Unlike a
 * `ProvenanceRecord` (an authored file's text), a run captures WHAT ran, WHERE
 * (env + hardware), and WHAT it produced, so a result can be regenerated and
 * compared. Stored append-only in `.FormuLab/runs.jsonl`.
 */
export interface RunRecord {
  /** Short content+time id, e.g. "run_ab12cd34". */
  runId: string;
  /** Seconds since the epoch (run start). */
  ts: number;
  sessionId?: string;
  /** Model configured when the run was recorded. */
  model?: string;
  /** The exact command that ran, e.g. "python train.py --lr 3e-4". */
  command: string;
  /** The compute surface the run targeted. Absent means "local". Remote
   *  surfaces (hpc/modal/ssh) are recorded honestly but their outputs live off-box. */
  surface?: "local" | "hpc" | "modal" | "jupyter" | "ssh";
  /** Remote runs only: the cluster host / Modal app the run executed on. */
  host?: string;
  /** Remote runs only: the scheduler job id / Modal call id, for traceability. */
  jobId?: string;
  /** Remote runs only: human-readable remote hardware (e.g. "1x A100, CUDA 12.2")
   *  — the silicon the app can't probe from the laptop. */
  remoteHardware?: string;
  /** Terminal outcome of the command. */
  status: "ok" | "failed";
  /** Wall-clock duration in ms, when start/end timing was available. */
  wallMs?: number;
  /** Code version: entry scripts named on the command line, each hashed, so a
   *  later edit to the script is detectable when reproducing. May be absent
   *  (the store omits empty arrays). */
  code?: RunArtifact[];
  /** Files created or modified during the run's time window — its outputs.
   *  May be absent (the store omits empty arrays). */
  outputs?: RunArtifact[];
  /** Captured stdout/stderr, content-addressed to `.FormuLab/logs/<hash>.txt`. */
  logHash?: string;
  /** Runtime environment (software + hardware) the run executed in. */
  env?: ProvenanceEnv;
}

/** A file referenced by a run — its code input or produced output. */
export interface RunArtifact {
  /** Workspace-relative path with `/` separators. */
  path: string;
  /** Short content hash; absent when the file was too large to hash. */
  hash?: string;
  /** Size in bytes. */
  size: number;
}

export interface PackageSnapshot {
  /** Number of installed packages captured. */
  count: number;
  /** Short content hash; the lockfile is `.FormuLab/env/<hash>.txt`. */
  hash: string;
}

export interface Citation {
  id: string; // DOI / PMID / arXiv id
  title: string;
  year?: number;
  source?: string;
}

// ---- Chart design system (P1-5) ----
// One validated palette, the single source of truth for BOTH native app charts
// (SVG stat tiles, mini-bars) and agent-generated figures (matplotlib, via the
// bundled `FormuLab.mplstyle` which carries the same hexes). Validated with
// the dataviz skill against the app's real surfaces — light #ffffff, dark
// #1e1d24 — for the lightness band, chroma floor, CVD separation, and contrast.
// Categorical hues are assigned in this fixed order, never cycled.

export type ChartTheme = "light" | "dark";

export interface ChartPalette {
  /** Categorical series hues, in fixed assignment order (identity encoding). */
  categorical: string[];
  /** Single-hue sequential ramp, light→dark (magnitude encoding). */
  sequential: string[];
  /** Reserved state colors — never reused as a series hue. */
  status: { good: string; warning: string; serious: string; critical: string };
}

/** Light-mode palette (chart surface #ffffff). */
export const CHART_PALETTE_LIGHT: ChartPalette = {
  categorical: ["#2a78d6", "#1baf7a", "#eda100", "#008300", "#4a3aa7", "#e34948", "#e87ba4", "#eb6834"],
  sequential: ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#104281"],
  status: { good: "#0ca30c", warning: "#c98a2b", serious: "#ec835a", critical: "#d03b3b" },
};

/** Dark-mode palette — the same hues stepped for the dark surface (#1e1d24). */
export const CHART_PALETTE_DARK: ChartPalette = {
  categorical: ["#3987e5", "#199e70", "#c98500", "#008300", "#9085e9", "#e66767", "#d55181", "#d95926"],
  sequential: ["#104281", "#184f95", "#256abf", "#3987e5", "#6da7ec", "#9ec5f4", "#cde2fb"],
  status: { good: "#0ca30c", warning: "#d7a24a", serious: "#ec835a", critical: "#d03b3b" },
};

export function chartPalette(theme: ChartTheme): ChartPalette {
  return theme === "dark" ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;
}

/** Categorical hue for series `i`, assigned in fixed order (wraps only past 8). */
export function seriesColor(i: number, theme: ChartTheme): string {
  const c = chartPalette(theme).categorical;
  return c[((i % c.length) + c.length) % c.length];
}

// ---- Formulation domain schemas (Kenya R&D platform) ------------------------
// Versioned, validated shapes shared by the UI, the Python pipeline and exports.
export * from "./schemas/product";
export * from "./schemas/formulation";
export * from "./schemas/status";
export * from "./schemas/events";
export * from "./catalog/kenya";
export * from "./catalog/templates";
export * from "./engine/formula";
export * from "./engine/versioning";
export * from "./engine/declaration";
export * from "./engine/declarationParser";
export * from "./engine/ingredientMapper";
export * from "./engine/analyticalInference";
export * from "./engine/candidateGenerator";
export * from "./engine/scoringModel";
export * from "./schemas/materials";
export * from "./schemas/costing";
export * from "./engine/cost";
export * from "./engine/inventoryAvailability";
export * from "./engine/importer";
export * from "./schemas/ruleConditions";
export * from "./engine/ruleConditions";
export * from "./schemas/compatibility";
export * from "./engine/compatibility";
export * from "./catalog/compatibilityRules";
export * from "./schemas/safety";
export * from "./engine/safety";
export * from "./catalog/safetyRules";
export * from "./engine/approvalReadiness";
export * from "./engine/lifecycle";
export * from "./engine/exports";
export * from "./schemas/optimization";
export * from "./engine/optimization";
export * from "./engine/scenarios";
export * from "./catalog/optimizationProfiles";
export * from "./catalog/productFamilyTaxonomy";
export * from "./engine/referenceFormulationCurrent";
export * from "./engine/referenceFormulationCanonicalChemistry";
export * from "./engine/referenceMaterialCandidates";
export * from "./schemas/substitution";
export * from "./engine/substitution";
export * from "./engine/systemSubstitution";
export * from "./engine/migrations";
export * from "./schemas/laboratoryStandards";
export * from "./schemas/testDefinitions";
export * from "./schemas/correctiveActions";
export * from "./schemas/laboratory";
export * from "./schemas/stability";
export * from "./engine/testResults";
export * from "./engine/correctiveActions";
export * from "./engine/laboratory";
export * from "./engine/laboratoryStandards";
export * from "./engine/stability";
export * from "./catalog/testDefinitions";
export * from "./catalog/laboratoryStandards";
export * from "./catalog/stabilityConditions";
export * from "./engine/labExports";
export * from "./engine/stabilityExports";
export * from "./engine/testApplicability";
export * from "./engine/approvalDerivation";
export * from "./schemas/approvalPolicy";
export * from "./engine/approvalPolicy";
export * from "./schemas/equivalence";
export * from "./engine/equivalence";
export * from "./engine/resultHistory";
export * from "./schemas/regulatory";
export * from "./schemas/dossier";
export * from "./schemas/claimsLabels";
export * from "./schemas/reverseFormulation";
export * from "./schemas/documentExport";
export * from "./engine/dossierExportAssembly";
export * from "./engine/regulatoryClassification";
export * from "./engine/regulatoryAuthorization";
export * from "./engine/regulatoryRules";
export * from "./engine/regulatoryApproval";
export * from "./engine/regulatoryReviews";
export * from "./engine/regulatoryDossier";
export * from "./engine/regulatoryDossierApproval";
export * from "./engine/dossierRecordDiscovery";
export * from "./engine/claims";
export * from "./engine/labels";
export * from "./engine/claimsLabelApproval";
export * from "./schemas/doe";
export * from "./engine/doeExpression";
export * from "./engine/doeMath";
export * from "./engine/doeDesign";
export * from "./engine/doeAnalysis";
export * from "./engine/doeCandidates";
export * from "./engine/doeLabIntegration";
export * from "./engine/doeExports";
export * from "./schemas/dataExchange";
export * from "./engine/dataExchangeRegistry";
export * from "./engine/dataExchangeCsv";
export * from "./engine/dataExchangeValidation";
export * from "./engine/dataExchangeIncremental";
export * from "./engine/connectorImportBridge";
export * from "./catalog/regulatoryRules";
export * from "./engine/rolePolicy";
export * from "./engine/masterdataPolicyAreas";
export * from "./schemas/connector";
export * from "./schemas/supplierProvider";
export * from "./schemas/supplierDocument";
export * from "./schemas/referenceFormulationSource";
export * from "./schemas/referenceFormulationRecord";
export * from "./schemas/referenceFormulationReview";
export * from "./schemas/approvalCouncilReview";
export * from "./schemas/referenceFormulationNormalization";
export * from "./schemas/referenceFormulationContribution";
export * from "./schemas/referenceFormulationFunction";
export * from "./schemas/commercialProduct";
export * from "./schemas/canonicalChemical";
export * from "./schemas/chemicalIdentifiers";
export * from "./schemas/chemicalNameNormalization";
export * from "./schemas/commercialProductType";
export * from "./schemas/supplierSdsProductEvidence";
export * from "./schemas/supplierProductEvidence";
export * from "./schemas/singleComponentResolver";
export * from "./schemas/solutionResolver";
export * from "./schemas/canonicalPolymer";
export * from "./schemas/polymerResolver";
export * from "./schemas/blendResolver";
export * from "./schemas/proprietaryDisclosureResolver";
export * from "./schemas/identityConfidence";
export * from "./schemas/compositionFraction";
export * from "./schemas/activeMatterEvidence";
export * from "./schemas/formulaContribution";
export * from "./schemas/physicalPropertyEvidence";
export * from "./schemas/identityFieldReview";
export * from "./schemas/rawMaterialApplicationProposal";
export * from "./schemas/resolverRevision";
export * from "./schemas/supplierAcquisition";
export * from "./schemas/supplierCoverage";
export * from "./engine/connectorFingerprint";
export * from "./engine/supplierProviderRegistry";
export * from "./engine/supplierRecheck";
export * from "./engine/supplierAdapterConformance";
export * from "./engine/supplierRestAdapter";
export * from "./engine/supplierAdapterRuntime";
export * from "./engine/supplierPortalAdapter";
export * from "./engine/supplierManualAdapter";
export * from "./engine/supplierSdsSectionDetection";
export * from "./engine/supplierSdsDocumentIdentity";
export * from "./engine/referenceFormulationParserContract";
export * from "./engine/referenceFormulationIdentityExtraction";
export * from "./engine/referenceFormulationIngredientExtraction";
export * from "./engine/referenceFormulationArithmetic";
export * from "./engine/supplierSdsSection1Extraction";
export * from "./engine/supplierSdsSection2HazardExtraction";
export * from "./engine/supplierSdsSection3CompositionExtraction";
export * from "./engine/supplierSdsSection7StorageHandling";
export * from "./engine/supplierSdsSection8ExposureExtraction";
export * from "./engine/supplierSdsSection9PhysicalProperties";
export * from "./engine/supplierSdsMeasurementContext";
export * from "./engine/supplierSdsSections10To15Extraction";
export * from "./engine/dowSupplierAdapter";
export * from "./engine/clariantSupplierAdapter";
export * from "./engine/evonikSupplierAdapter";
export * from "./engine/crodaSupplierAdapter";
export * from "./engine/nouryonPublicSdsAdapter";
export * from "./engine/myNouryonAdapter";
export * from "./engine/chtPublicDiscoveryAdapter";
export * from "./engine/myChtAdapter";
export * from "./engine/basfDocumentCenterAdapter";
export * from "./engine/basfPortalAdapter";
export * from "./engine/archromaSupplierAdapter";
export * from "./engine/dystarSupplierAdapter";
export * from "./engine/xmlParser";
export * from "./engine/fileConnector";
export * from "./engine/databaseConnector";
export * from "./engine/restApiConnector";
export * from "./engine/relationalAssembly";
export * from "./engine/httpFetchAdapter";
export * from "./engine/schemaDiscovery";
export * from "./engine/mappingProfile";
export * from "./engine/crosswalk";
export * from "./engine/commercialOwnership";
export * from "./engine/materialIdentifiers";
export * from "./engine/ghsMixture";
export * from "./engine/sdsDraft";
export * from "./engine/fragranceCompliance";
export * from "./engine/patentEvidence";
export * from "./engine/sampleRegister";
export * from "./schemas/samples";
export * from "./schemas/labNotebook";
export * from "./engine/labNotebook";
export * from "./engine/efficacyTemplates";
export * from "./engine/scaleUpCheck";
export * from "./engine/jobInputs";
export * from "./engine/serverWritePolicy";
export * from "./engine/erpProjections";
export * from "./engine/erpStockAndBoms";
export * from "./engine/labMovement";
export * from "./engine/stabilityErpResult";
export * from "./engine/erpCommands";
export * from "./engine/releaseChemicalData";
export * from "./engine/specialistServices";
export * from "./engine/formulaRelease";
export * from "./engine/packagingImpact";
export * from "./engine/regulatoryChange";
export * from "./engine/unitConversion";
export * from "./engine/transformation";
export * from "./engine/artifactNaming";
export * from "./engine/connectorConnection";
export * from "./schemas/dataset";
export * from "./engine/formulaVersionDatasetExtractor";
export * from "./engine/formulaVersionProcessDatasetExtractor";
export * from "./engine/formulaVersionTestResultDatasetExtractor";
export * from "./engine/formulaVersionStabilityDatasetExtractor";
export * from "./engine/formulaVersionDoeDatasetExtractor";
export * from "./engine/formulaVersionCorrectiveCostContextDatasetExtractor";
export * from "./engine/formulaVersionFeatureExtractor";
export * from "./engine/formulaVersionTargetExtractor";
export * from "./schemas/datasetManifest";
export * from "./engine/datasetManifestBuilder";
export type { FormulaVersionBundleInput } from "./engine/datasetManifestBuilder";
export * from "./engine/versionContentHash";
export * from "./schemas/datasetPartition";
export * from "./engine/datasetPartitioner";
export * from "./schemas/predictiveModel";
export * from "./engine/predictivePerformance";
export * from "./schemas/alternativeRanking";
export * from "./engine/alternativeRanking";
export * from "./engine/laboratoryLineage";
export {
  PRECISION,
  CURRENCY_DP,
  moneyDp,
  tryDec,
  parseHumanDecimal,
  fmt,
  fmtMoney,
  displayMoney,
  sum,
  nearlyEqual,
  type PrecisionKind,
} from "./engine/decimal";
export * from "./engine/referenceFormulationProcedureExtraction";
export * from "./schemas/referenceFormulationProcessNormalization";
export * from "./schemas/referenceFormulationTargetNormalization";
export * from "./schemas/referenceFormulationQuery";
export * from "./schemas/referenceFormulationBulkImport";
export * from "./engine/referenceFormulationIndex";
export * from "./engine/referenceFormulationQualityMetrics";
export * from "./engine/referenceFormulationRealismEvaluation";
export * from "./engine/referenceFormulationSupplierRights";
export * from "./engine/referenceFormulationEligibility";
export * from "./engine/referenceFormulationIngredientFrequencyPriors";
export * from "./engine/referenceFormulationDosageDistributions";
export * from "./engine/referenceFormulationCooccurrence";
export * from "./engine/referenceFormulationContributionDistributions";
export * from "./engine/referenceFormulationProcessPatterns";
export * from "./engine/referenceFormulationTargetDistributions";
export * from "./engine/referenceFormulationSimilarityFeatures";
export * from "./engine/referenceFormulationNearestReferences";
export * from "./engine/referenceFormulationGenerationContext";
export * from "./engine/referenceFormulationTargetExtraction";
export * from "./engine/referenceFormulationProductMatching";
export * from "./engine/referenceFormulationUnresolvedQueue";

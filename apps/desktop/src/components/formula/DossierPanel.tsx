/**
 * Phase 3 — Regulatory Dossier and Evidence Matrix workspace. A dossier is
 * always bound to a real, saved formula version (never a working draft),
 * an explicit jurisdiction scope, and optionally a packaging SKU. This
 * panel is the first-class `/dossiers` workspace (never a Formula Builder
 * tab) that turns the frozen requirement/evidence/link records
 * (`schemas/dossier.ts`) into the live evidence matrix a reviewer reads —
 * see `engine/regulatoryDossier.ts` and docs/REGULATORY_DOSSIERS.md.
 *
 * Compliance-assistance only: nothing here ever asserts legal compliance
 * from an uploaded document, an accepted link, or a completed checkbox —
 * only an authorized human's `verifyEvidence` / `recordDossierReview` ever
 * counts toward readiness, and "unknown" applicability/human-review-
 * required requirements never silently become "ready".
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { PatentSearchCard } from "./PatentSearchCard";
import { Link } from "react-router-dom";
import { ArrowLeft, FileCheck2, History, Plus, RotateCcw, ShieldCheck, Tags } from "lucide-react";
import { useTrustedActor } from "@/lib/currentActor";
import {
  assembleDossierExportSnapshot,
  DOSSIER_EVIDENCE_CANDIDATE_SOURCE_KINDS,
  DOSSIER_EVIDENCE_TYPES,
  patentEvidenceFields,
  type PatentHit,
  DOSSIER_REQUIREMENT_TYPES,
  DOSSIER_REVIEW_OUTCOMES,
  DOSSIER_STATUSES,
  DOSSIER_SUBMISSION_STATUSES,
  REGULATORY_JURISDICTIONS,
  SEED_REGULATORY_RULES,
  acceptEvidenceLink,
  activeLinksForDossier,
  addDraftEvidence,
  addManualRequirement,
  buildDossierRequirementSnapshot,
  buildEvidenceMatrix,
  activeLinksForClaim,
  calculateDossierReadiness,
  candidateToDraftEvidenceInput,
  classifyDossierCandidateMatch,
  compareDossierRequirementsToCurrentRules,
  createDossier,
  currentRequirementsForRevision,
  deriveArtworkEffectiveStatus,
  deriveClaimEffectiveStatus,
  deriveDossierStatus,
  deriveEvidenceStatus,
  deriveLabelEffectiveStatus,
  discoverDossierEvidenceCandidates,
  evaluateClaimEvidence,
  excludeRequirement,
  AUTHORIZED_REGULATORY_ROLES,
  isAuthorizedRegulatoryActor,
  requireAuthorizedRegulatoryActor,
  isClaimReviewActive,
  isDossierImmutable,
  mapEvidenceToRequirements,
  newId,
  parseCsv,
  proposeEvidenceLink,
  recordDossierReview,
  recordDossierSubmission,
  rejectEvidence,
  rejectEvidenceLink,
  replaceEvidence,
  resolveDossierRevisionChain,
  resolveEvidenceRevisionChain,
  reviseDossier,
  revokeDossierReview,
  revokeEvidence,
  revokeEvidenceLink,
  toCsv,
  updateDossierStatus,
  updateDossierSubmissionStatus,
  verifyEvidence,
  APPROVAL_ROLES,
  type Actor,
  type ApprovalRole,
  type AuditEvent,
  type ClaimEvidenceLink,
  type ClaimReview,
  type CompatibilitySnapshot,
  type DocumentFormat,
  type DossierEvidenceCandidate,
  type DossierExportSnapshotInput,
  type DossierRequirementRow,
  type Formulation,
  type FormulationVersion,
  type LabelArtwork,
  type LaboratoryTrial,
  type ProductClaim,
  type ProductLabel,
  type RawMaterial,
  type RegulatoryDossier,
  type RegulatoryDossierEvidenceItem,
  type RegulatoryDossierManualRequirementAction,
  type RegulatoryDossierRequirement,
  type RegulatoryDossierReview,
  type RegulatoryDossierReviewRevocation,
  type RegulatoryDossierSubmission,
  type RegulatoryEvidenceConfirmation,
  type RegulatoryJurisdiction,
  type RegulatoryRequirementEvidenceLink,
  type RegulatoryReview,
  type RegulatoryRule,
  type StabilityResult,
  type StabilityStudy,
  type TestResult,
} from "@formulab/shared";
import { listRecords, listRecordsSeeded, upsertRecords } from "@/lib/masterdata";
import { appendAudit, auditEvent } from "@/lib/formulations";
import { cn } from "@/lib/cn";
import { DisabledActionButton } from "@/components/help/DisabledActionButton";
import type { DisabledReason } from "@/lib/help/disabledReason";
import { buildXlsxBlob } from "@/lib/xlsx";
import { saveBinaryWithFeedback } from "@/lib/download";
import {
  renderDossierDocument,
  computeSnapshotWatermark,
  sha256Hex,
  startExportRecord,
  finalizeExportSucceeded,
  finalizeExportFailed,
  finalizeExportCancelled,
} from "@/lib/documentExports";
import { AttachmentField } from "./AttachmentField";

type SimpleT = (key: string, opts?: Record<string, unknown>) => string;

const DETAIL_SECTIONS = ["overview", "matrix", "requirements", "evidence", "reviews", "submissions", "history", "audit"] as const;
type DetailSection = (typeof DETAIL_SECTIONS)[number];

const READINESS_STYLE: Record<string, string> = {
  not_ready: "bg-error/10 text-error",
  partially_ready: "bg-warn/10 text-warn",
  ready_for_review: "bg-success/10 text-success",
  under_review: "bg-accent/10 text-accent",
  review_complete: "bg-success/10 text-success",
  blocked: "bg-error/10 text-error",
  unknown: "bg-error/10 text-error",
};

const SATISFACTION_STYLE: Record<string, string> = {
  satisfied_verified: "bg-success/10 text-success",
  satisfied_unverified: "bg-warn/10 text-warn",
  partially_satisfied: "bg-warn/10 text-warn",
  not_started: "bg-surface-2 text-muted",
  missing: "bg-error/10 text-error",
  rejected: "bg-error/10 text-error",
  expired: "bg-error/10 text-error",
  revoked: "bg-error/10 text-error",
  not_applicable: "bg-surface-2 text-muted",
  blocked: "bg-error/10 text-error",
  unknown: "bg-error/10 text-error",
};

const IMPORT_FORMATS = ["json", "csv", "excel"] as const;
const EVIDENCE_MATRIX_HEADERS = ["requirement", "jurisdiction", "mandatory", "applicability", "linkedEvidence", "satisfaction", "blockingReason", "lastActivity"];
const EVIDENCE_IMPORT_HEADERS = ["title", "evidenceType", "documentType", "issuer", "documentNumber", "issuedAt", "expiresAt"];

const DEFAULT_MATRIX_FILTER = {
  jurisdiction: "",
  requirementType: "",
  evidenceType: "",
  mandatoryOnly: false,
  criticalOnly: false,
  satisfaction: "",
  linkedEvidence: "" as "" | "has" | "none",
};

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DossierPanel({
  formulation,
  versions,
  auditLog,
  initialVersionId,
  initialJurisdiction,
  initialPackagingSkuCode,
  initialDossierId,
  onAuditChanged,
}: {
  formulation: Formulation;
  versions: FormulationVersion[];
  auditLog: AuditEvent[];
  initialVersionId?: string;
  initialJurisdiction?: RegulatoryJurisdiction;
  initialPackagingSkuCode?: string;
  initialDossierId?: string;
  onAuditChanged: () => Promise<void>;
}) {
  const { t: tRaw } = useTranslation(["session", "common"]);
  const t = tRaw as SimpleT;

  const [rules, setRules] = useState<RegulatoryRule[]>(SEED_REGULATORY_RULES);
  const [dossiers, setDossiers] = useState<RegulatoryDossier[]>([]);
  const [requirements, setRequirements] = useState<RegulatoryDossierRequirement[]>([]);
  const [evidenceItems, setEvidenceItems] = useState<RegulatoryDossierEvidenceItem[]>([]);
  const [links, setLinks] = useState<RegulatoryRequirementEvidenceLink[]>([]);
  const [reviews, setReviews] = useState<RegulatoryDossierReview[]>([]);
  const [reviewRevocations, setReviewRevocations] = useState<RegulatoryDossierReviewRevocation[]>([]);
  const [submissions, setSubmissions] = useState<RegulatoryDossierSubmission[]>([]);
  const [manualActions, setManualActions] = useState<RegulatoryDossierManualRequirementAction[]>([]);
  // Phase 3 §7/gap-closure — automatic evidence-discovery sources.
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [laboratoryTrials, setLaboratoryTrials] = useState<LaboratoryTrial[]>([]);
  const [testResults, setTestResults] = useState<TestResult[]>([]);
  const [stabilityStudies, setStabilityStudies] = useState<StabilityStudy[]>([]);
  const [stabilityResults, setStabilityResults] = useState<StabilityResult[]>([]);
  const [compatibilitySnapshots, setCompatibilitySnapshots] = useState<CompatibilitySnapshot[]>([]);
  const [regulatoryReviews, setRegulatoryReviews] = useState<RegulatoryReview[]>([]);
  const [regulatoryEvidenceConfirmations, setRegulatoryEvidenceConfirmations] = useState<RegulatoryEvidenceConfirmation[]>([]);
  // Phase 4 §15 — read-only Claims & Labels summary on the dossier
  // Overview: never edited from here, only linked out to /claims-labels.
  const [claims, setClaims] = useState<ProductClaim[]>([]);
  const [claimLinks, setClaimLinks] = useState<ClaimEvidenceLink[]>([]);
  const [claimReviews, setClaimReviews] = useState<ClaimReview[]>([]);
  const [productLabels, setProductLabels] = useState<ProductLabel[]>([]);
  const [labelArtworks, setLabelArtworks] = useState<LabelArtwork[]>([]);
  const [suggestionFilter, setSuggestionFilter] = useState<{ exactOnly: boolean; sourceKind: string; evidenceType: string; hasAttachment: boolean }>({
    exactOnly: false,
    sourceKind: "",
    evidenceType: "",
    hasAttachment: false,
  });

  // Phase 13 Session 3: prefer the trusted authenticated user over the
  // freely-editable local selector — see `useTrustedActor`'s doc comment.
  const trusted = useTrustedActor();
  const [reviewerRole, setReviewerRole] = useState<ApprovalRole>("regulatory");
  // Phase 8 — PDF/DOCX document export. Never more than one format
  // generating at a time; a failure is surfaced, never silently dropped.
  const [exportingFormat, setExportingFormat] = useState<DocumentFormat | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [selectedDossierId, setSelectedDossierId] = useState<string | null>(initialDossierId ?? null);
  const [section, setSection] = useState<DetailSection>("overview");
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [jurisdictionFilter, setJurisdictionFilter] = useState<string>("");
  const [matrixFilter, setMatrixFilter] = useState(DEFAULT_MATRIX_FILTER);

  const effectiveReviewerRole = trusted?.role ?? reviewerRole;
  const actor: Actor = useMemo(
    () => ({ kind: "human", role: effectiveReviewerRole, userId: trusted?.userId ?? "local" }),
    [effectiveReviewerRole, trusted?.userId],
  );
  // The backend throws regardless — this only hides/disables buttons so an
  // unauthorized reviewer role doesn't see actions it can never perform.
  const canActRegulatory = isAuthorizedRegulatoryActor(actor);

  const load = async () => {
    const [ds, reqs, ev, lk, rv, rvrv, sub, ma, ru, mats, trials, tresults, studies, sresults, compat, regReviews, regConfirmations, cl, clk, crv, plab, lart] = await Promise.all([
      listRecords("regulatory_dossiers"),
      listRecords("regulatory_dossier_requirements"),
      listRecords("regulatory_evidence_items"),
      listRecords("regulatory_requirement_evidence_links"),
      listRecords("regulatory_dossier_reviews"),
      listRecords("regulatory_dossier_review_revocations"),
      listRecords("regulatory_dossier_submissions"),
      listRecords("regulatory_dossier_manual_requirement_actions"),
      listRecordsSeeded("regulatory_rules", SEED_REGULATORY_RULES),
      listRecords("materials"),
      listRecords("laboratory_trials"),
      listRecords("test_results"),
      listRecords("stability_studies"),
      listRecords("stability_results"),
      listRecords("compatibility_snapshots"),
      listRecords("regulatory_reviews"),
      listRecords("regulatory_evidence_confirmations"),
      listRecords("product_claims"),
      listRecords("claim_evidence_links"),
      listRecords("claim_reviews"),
      listRecords("product_labels"),
      listRecords("label_artworks"),
    ]);
    const ownDossiers = ds.filter((d) => d.formulationId === formulation.id);
    const ownIds = new Set(ownDossiers.map((d) => d.id));
    setDossiers(ownDossiers);
    setRequirements(reqs.filter((r) => ownIds.has(r.dossierId)));
    setEvidenceItems(ev.filter((e) => e.formulationId === formulation.id));
    setLinks(lk.filter((l) => ownIds.has(l.dossierId)));
    setReviews(rv.filter((r) => ownIds.has(r.dossierId)));
    setReviewRevocations(rvrv);
    setSubmissions(sub.filter((s) => ownIds.has(s.dossierId)));
    setManualActions(ma.filter((m) => ownIds.has(m.dossierId)));
    setRules(ru);
    setMaterials(mats);
    setLaboratoryTrials(trials.filter((tr) => tr.projectId === formulation.id));
    setTestResults(tresults);
    setStabilityStudies(studies.filter((s) => s.projectId === formulation.id));
    setStabilityResults(sresults);
    setCompatibilitySnapshots(compat.filter((c) => c.formulationId === formulation.id));
    setRegulatoryReviews(regReviews.filter((r) => r.formulationId === formulation.id));
    setRegulatoryEvidenceConfirmations(regConfirmations.filter((c) => c.formulationId === formulation.id));
    const ownClaims = cl.filter((c) => c.formulationId === formulation.id);
    setClaims(ownClaims);
    const ownClaimIds = new Set(ownClaims.map((c) => c.id));
    setClaimLinks(clk.filter((l) => ownClaimIds.has(l.claimId)));
    setClaimReviews(crv.filter((r) => ownClaimIds.has(r.claimId)));
    const ownLabels = plab.filter((l) => l.formulationId === formulation.id);
    setProductLabels(ownLabels);
    const ownLabelIds = new Set(ownLabels.map((l) => l.id));
    setLabelArtworks(lart.filter((a) => ownLabelIds.has(a.labelId)));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formulation.id]);

  const selectedDossier = dossiers.find((d) => d.id === selectedDossierId);

  // ------------------------------------------------------------------ create
  const [creating, setCreating] = useState(false);
  const [draftCode, setDraftCode] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftVersionId, setDraftVersionId] = useState(initialVersionId ?? "");
  const [draftSku, setDraftSku] = useState(initialPackagingSkuCode ?? "");
  const [draftJurisdictions, setDraftJurisdictions] = useState<RegulatoryJurisdiction[]>(initialJurisdiction ? [initialJurisdiction] : []);
  const [createBusy, setCreateBusy] = useState(false);

  const openCreate = () => {
    setCreating(true);
    setDraftCode(`DOS-${Date.now().toString(36).toUpperCase()}`);
    setDraftTitle("");
    setDraftVersionId(initialVersionId ?? versions[0]?.id ?? "");
    setDraftSku(initialPackagingSkuCode ?? "");
    setDraftJurisdictions(initialJurisdiction ? [initialJurisdiction] : []);
    setError(null);
  };

  const submitCreate = async () => {
    if (!draftVersionId) {
      setError(t("dossier.needSavedVersion"));
      return;
    }
    if (draftJurisdictions.length === 0) {
      setError(t("dossier.needJurisdiction"));
      return;
    }
    setCreateBusy(true);
    setError(null);
    try {
      const dossier = createDossier(
        {
          dossierCode: draftCode.trim() || newId("dossier"),
          title: draftTitle.trim() || draftCode.trim(),
          formulationId: formulation.id,
          formulaVersionId: draftVersionId,
          packagingSkuCode: draftSku || undefined,
          jurisdictions: draftJurisdictions,
          productFamilyCode: formulation.productFamilyCode,
          targetMarkets: formulation.targetMarkets,
        },
        actor,
      );
      // Findings are not yet threaded through from a live regulatory
      // evaluation at creation time (Part 7 wires automatic discovery from
      // existing FormuLab records) — an empty findings array here means
      // every generated requirement starts "applicable" rather than a
      // fabricated finding-derived applicability. Documented in the Phase 3
      // execution log as a deliberate simplification, not a shortcut.
      const requirementRows = buildDossierRequirementSnapshot(dossier, {
        jurisdictions: draftJurisdictions,
        productFamilyCode: formulation.productFamilyCode,
        rules,
        findings: [],
      });
      await upsertRecords("regulatory_dossiers", [dossier]);
      await upsertRecords("regulatory_dossier_requirements", requirementRows);
      setDossiers((prev) => [...prev, dossier]);
      setRequirements((prev) => [...prev, ...requirementRows]);
      await appendAudit(
        auditEvent(formulation.id, "dossier.created", {
          versionId: dossier.formulaVersionId,
          detail: dossier.dossierCode,
          metadata: { dossierId: dossier.id, dossierRevision: String(dossier.revision), formulaVersionId: dossier.formulaVersionId },
        }),
      );
      await appendAudit(
        auditEvent(formulation.id, "dossier.requirements_generated", {
          versionId: dossier.formulaVersionId,
          detail: `${requirementRows.length} requirement(s)`,
          metadata: { dossierId: dossier.id, dossierRevision: String(dossier.revision) },
        }),
      );
      await onAuditChanged();
      setCreating(false);
      setSelectedDossierId(dossier.id);
      setSection("overview");
    } catch (e) {
      setError(String(e));
    } finally {
      setCreateBusy(false);
    }
  };

  // --------------------------------------------------------- status/revision
  const [statusDraft, setStatusDraft] = useState<RegulatoryDossier["status"]>("draft");
  useEffect(() => {
    if (selectedDossier) setStatusDraft(selectedDossier.status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDossier?.id, selectedDossier?.status]);

  const doChangeStatus = async () => {
    if (!selectedDossier) return;
    try {
      const updated = updateDossierStatus(selectedDossier, statusDraft, actor);
      await upsertRecords("regulatory_dossiers", [updated]);
      setDossiers((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      await appendAudit(
        auditEvent(formulation.id, "dossier.status_changed", {
          versionId: updated.formulaVersionId,
          detail: statusDraft,
          metadata: { dossierId: updated.id, dossierRevision: String(updated.revision) },
        }),
      );
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  const doRevise = async () => {
    if (!selectedDossier) return;
    try {
      const { superseded, revised } = reviseDossier(selectedDossier, actor);
      await upsertRecords("regulatory_dossiers", [superseded, revised]);
      setDossiers((prev) => [...prev.map((d) => (d.id === superseded.id ? superseded : d)), revised]);
      await appendAudit(
        auditEvent(formulation.id, "dossier.revised", {
          versionId: revised.formulaVersionId,
          detail: revised.dossierCode,
          metadata: { dossierId: revised.id, dossierRevision: String(revised.revision), supersedesDossierId: superseded.id },
        }),
      );
      await appendAudit(
        auditEvent(formulation.id, "dossier.superseded", {
          versionId: superseded.formulaVersionId,
          detail: superseded.dossierCode,
          metadata: { dossierId: superseded.id },
        }),
      );
      await onAuditChanged();
      setSelectedDossierId(revised.id);
    } catch (e) {
      setError(String(e));
    }
  };

  // -------------------------------------------------------------- computed
  const currentReqs = selectedDossier ? currentRequirementsForRevision(requirements, selectedDossier.id, selectedDossier.revision) : [];
  const activeLinks = selectedDossier ? activeLinksForDossier(links, selectedDossier.id) : [];
  const dossierEvidence = selectedDossier ? evidenceItems.filter((e) => e.dossierId === selectedDossier.id) : [];
  const selectedFormulaVersion = selectedDossier ? versions.find((v) => v.id === selectedDossier.formulaVersionId) : undefined;
  // Every already-accepted suggestion is a real, persisted evidence item
  // (`sourceType: "formulab_record"`) — deriving "already accepted" from
  // that instead of transient component state means duplicate acceptance
  // stays prevented across a remount/reload, not just within one session.
  const acceptedSourceEntityIds = new Set(dossierEvidence.filter((e) => e.sourceType === "formulab_record").map((e) => e.sourceEntityId));
  const discoveredCandidates: DossierEvidenceCandidate[] = selectedDossier
    ? discoverDossierEvidenceCandidates({
        formulationId: formulation.id,
        formulaVersionId: selectedDossier.formulaVersionId,
        packagingSkuCode: selectedDossier.packagingSkuCode,
        jurisdictions: selectedDossier.jurisdictions,
        formulaVersionMaterialCodes: (selectedFormulaVersion?.lines ?? []).map((l) => l.materialCode).filter((c): c is string => !!c),
        materials,
        laboratoryTrials,
        testResults,
        stabilityStudies,
        stabilityResults,
        compatibilitySnapshots,
        regulatoryReviews,
        regulatoryEvidenceConfirmations,
      }).filter((c) => !acceptedSourceEntityIds.has(c.sourceEntityId))
    : [];
  const filteredCandidates = discoveredCandidates.filter((c) => {
    const matchState = classifyDossierCandidateMatch(c);
    if (suggestionFilter.exactOnly && matchState !== "exact_match") return false;
    if (suggestionFilter.sourceKind && c.sourceKind !== suggestionFilter.sourceKind) return false;
    if (suggestionFilter.evidenceType && c.evidenceType !== suggestionFilter.evidenceType) return false;
    if (suggestionFilter.hasAttachment && !c.attachment) return false;
    return true;
  });
  const matrix: DossierRequirementRow[] = selectedDossier
    ? buildEvidenceMatrix(currentReqs, activeLinks, dossierEvidence, selectedDossier.formulaVersionId, selectedDossier.packagingSkuCode)
    : [];
  const readiness = selectedDossier ? calculateDossierReadiness(selectedDossier, matrix) : undefined;
  // Phase 3 gap-closure — UI-only display filtering, never mutating the
  // underlying matrix/engine output; a pure local function rather than an
  // engine helper since this is view state, not a reusable domain concept.
  const filteredMatrix = matrix.filter((row) => {
    if (matrixFilter.jurisdiction && row.requirement.jurisdiction !== matrixFilter.jurisdiction) return false;
    if (matrixFilter.requirementType && row.requirement.requirementType !== matrixFilter.requirementType) return false;
    if (matrixFilter.evidenceType && !row.linkedEvidence.some((e) => e.evidenceType === matrixFilter.evidenceType)) return false;
    if (matrixFilter.mandatoryOnly && !row.requirement.mandatory) return false;
    if (matrixFilter.criticalOnly && !row.requirement.critical) return false;
    if (matrixFilter.satisfaction && row.satisfaction !== matrixFilter.satisfaction) return false;
    if (matrixFilter.linkedEvidence === "has" && row.linkedEvidence.length === 0) return false;
    if (matrixFilter.linkedEvidence === "none" && row.linkedEvidence.length > 0) return false;
    return true;
  });
  const matrixFilterActiveCount = Object.entries(matrixFilter).filter(([k, v]) => v !== DEFAULT_MATRIX_FILTER[k as keyof typeof DEFAULT_MATRIX_FILTER]).length;
  const drift = selectedDossier
    ? compareDossierRequirementsToCurrentRules(currentReqs, {
        jurisdictions: selectedDossier.jurisdictions,
        productFamilyCode: selectedDossier.productFamilyCode,
        rules,
        findings: [],
      })
    : undefined;
  const hasDrift = !!drift && (drift.newRequirementCodes.length > 0 || drift.removedRequirementCodes.length > 0 || drift.changedRuleVersionCodes.length > 0 || drift.changedMandatoryStatusCodes.length > 0 || drift.changedAcceptedEvidenceTypesCodes.length > 0 || drift.changedJurisdictionApplicabilityCodes.length > 0);
  const revisionChain = selectedDossier ? resolveDossierRevisionChain(selectedDossier, dossiers) : [];
  const suggestions = selectedDossier ? mapEvidenceToRequirements(currentReqs, dossierEvidence, { formulaVersionId: selectedDossier.formulaVersionId, packagingSkuCode: selectedDossier.packagingSkuCode }) : new Map();

  // Phase 4 §15 — read-only summary of this exact formula version's claims
  // and labels, never editable here (that workflow lives on /claims-labels).
  const versionClaims = selectedDossier ? claims.filter((c) => c.formulaVersionId === selectedDossier.formulaVersionId && deriveClaimEffectiveStatus(c, claims) !== "superseded") : [];
  const claimsRequiringEvidence = versionClaims.filter(
    (c) => evaluateClaimEvidence(c, claimLinks, dossierEvidence, { formulaVersionId: c.formulaVersionId, packagingSkuCode: c.packagingSkuCode, jurisdictions: c.jurisdictions }).missingEvidence,
  ).length;
  const claimsWithActiveEvidenceLinks = versionClaims.filter((c) => activeLinksForClaim(claimLinks, c.id).some((l) => l.linkStatus === "accepted")).length;
  const claimsWithActiveReview = versionClaims.filter((c) => claimReviews.some((r) => r.claimId === c.id && isClaimReviewActive(r, [], 1))).length;
  const versionLabels = selectedDossier ? productLabels.filter((l) => l.formulaVersionId === selectedDossier.formulaVersionId && deriveLabelEffectiveStatus(l, productLabels) !== "superseded") : [];
  const versionLabelArtworkStatuses = versionLabels.map((l) => {
    const artworksForLabel = labelArtworks.filter((a) => a.labelId === l.id && a.labelRevision === l.revision);
    return artworksForLabel.find((a) => deriveArtworkEffectiveStatus(a, artworksForLabel) !== "superseded")?.status;
  });
  const labelsWithApprovedArtwork = versionLabelArtworkStatuses.filter((s) => s === "approved").length;

  // ----------------------------------------------------------- export/import
  // Phase 3 §15: JSON dossier export, CSV/Excel evidence-matrix export, and
  // JSON/CSV/Excel evidence-metadata import. Imported rows are always
  // forced into addDraftEvidence's own unverified/draft path; the import
  // actor can never verify what it just imported (verifyEvidence still
  // requires requireAuthorizedRegulatoryActor).
  const exportDossierJson = () => {
    if (!selectedDossier) return;
    const payload = {
      dossier: selectedDossier,
      requirements: currentReqs,
      evidence: dossierEvidence,
      links: activeLinks,
      reviews: reviews.filter((r) => r.dossierId === selectedDossier.id),
      submissions: submissions.filter((s) => s.dossierId === selectedDossier.id),
    };
    downloadBlob(`${selectedDossier.dossierCode}.json`, new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  };

  // Phase 8 — real PDF/DOCX document export, for the selected dossier's
  // exact current revision. Builds a fresh, frozen assembleDossierExportSnapshot
  // from the records already loaded above (never a second query path), so
  // any assembly-level integrity check (mismatched revision, cross-dossier
  // record, missing formulaVersionId) fails the export cleanly instead of
  // producing an incomplete or fabricated document. The formula version's
  // own real status drives the watermark — nothing here can imply approval
  // or authority submission, and nothing here mutates a dossier record.
  //
  // Session 6: gated on the same regulatory-actor authorization every other
  // dossier action uses (checked before any generation work starts, so an
  // unauthorized attempt never even creates a history record), and every
  // attempt is persisted as a `GeneratedDocumentRecord` (`generating` ->
  // `succeeded`/`failed`/`cancelled`, never skipped, never silently
  // upgraded) plus an audit event on every terminal outcome.
  const dossierFormulaVersion = selectedDossier ? versions.find((v) => v.id === selectedDossier.formulaVersionId) : undefined;
  const exportDossierDocument = async (format: DocumentFormat) => {
    if (!selectedDossier || exportingFormat) return;
    setExportError(null);
    setExportingFormat(format);
    const dossier = selectedDossier;
    let historyRecord: Awaited<ReturnType<typeof startExportRecord>> | undefined;
    try {
      requireAuthorizedRegulatoryActor(actor, "generate a dossier export document");
      const dossierId = dossier.id;
      const scopedReviews = reviews.filter((r) => r.dossierId === dossierId);
      const scopedReviewIds = new Set(scopedReviews.map((r) => r.id));
      const input: DossierExportSnapshotInput = {
        dossier,
        dossierRevision: dossier.revision,
        requirements: requirements.filter((r) => r.dossierId === dossierId),
        evidenceItems: evidenceItems.filter((e) => e.dossierId === dossierId),
        links: links.filter((l) => l.dossierId === dossierId),
        reviews: scopedReviews,
        reviewRevocations: reviewRevocations.filter((rv) => scopedReviewIds.has(rv.revokesReviewId)),
        submissions: submissions.filter((s) => s.dossierId === dossierId),
        manualRequirementActions: manualActions.filter((a) => a.dossierId === dossierId),
        formulaApprovalStatusAtGeneration: dossierFormulaVersion?.status,
        generationTimestamp: new Date().toISOString(),
        generatedBy: actor.userId,
      };
      const snapshot = assembleDossierExportSnapshot(input);

      historyRecord = await startExportRecord({
        reportDefinitionCode: "dossier",
        source: snapshot.source,
        format,
        generatedBy: actor.userId,
      });

      const { bytes, mimeType } = await renderDossierDocument(snapshot, format);
      const checksum = await sha256Hex(bytes);
      const fileName = `${dossier.dossierCode}-rev${dossier.revision}.${format}`;
      const watermark = computeSnapshotWatermark(snapshot.source.approvalStatusAtGeneration);

      const saveResult = await saveBinaryWithFeedback(fileName, bytes, mimeType);
      if (saveResult.kind === "canceled") {
        await finalizeExportCancelled(historyRecord);
        await appendAudit(
          auditEvent(formulation.id, "dossier.export_cancelled", {
            versionId: dossier.formulaVersionId,
            detail: `${format.toUpperCase()} export cancelled`,
            metadata: { dossierId: dossier.id, dossierRevision: String(dossier.revision), format, recordId: historyRecord.id },
            actor: actor.userId,
          }),
        );
      } else {
        // "saved" (native dialog) or "not-desktop" (browser Blob download) —
        // both mean the file genuinely reached the user.
        await finalizeExportSucceeded(historyRecord, {
          fileName,
          mimeType,
          byteSize: bytes.byteLength,
          checksum,
          watermarkState: watermark.state,
          watermarkText: watermark.text ?? undefined,
        });
        await appendAudit(
          auditEvent(formulation.id, "dossier.export_succeeded", {
            versionId: dossier.formulaVersionId,
            detail: `${format.toUpperCase()} — ${fileName}`,
            metadata: { dossierId: dossier.id, dossierRevision: String(dossier.revision), format, checksum, recordId: historyRecord.id },
            actor: actor.userId,
          }),
        );
      }
      await onAuditChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setExportError(message);
      if (historyRecord) {
        await finalizeExportFailed(historyRecord, { errorCode: "EXPORT_FAILED", errorMessage: message });
        await appendAudit(
          auditEvent(formulation.id, "dossier.export_failed", {
            versionId: dossier.formulaVersionId,
            detail: message,
            metadata: { dossierId: dossier.id, dossierRevision: String(dossier.revision), format, recordId: historyRecord.id },
            actor: actor.userId,
          }),
        );
        await onAuditChanged();
      }
    } finally {
      setExportingFormat(null);
    }
  };
  const matrixExportRows = (rows: DossierRequirementRow[]) =>
    rows.map((row) => ({
      requirement: row.requirement.title,
      jurisdiction: row.requirement.jurisdiction,
      mandatory: row.requirement.mandatory ? (row.requirement.critical ? "critical" : "mandatory") : "optional",
      applicability: row.requirement.applicabilityStatus,
      linkedEvidence: row.linkedEvidence.map((e) => e.title).join("; "),
      satisfaction: row.satisfaction,
      blockingReason: row.blockingReason ?? "",
      lastActivity: row.lastActivityAt ?? "",
    }));
  const exportMatrixCsv = (rows: DossierRequirementRow[], suffix: string) => {
    if (!selectedDossier) return;
    downloadBlob(`${selectedDossier.dossierCode}-evidence-matrix-${suffix}.csv`, new Blob([toCsv(EVIDENCE_MATRIX_HEADERS, matrixExportRows(rows))], { type: "text/csv;charset=utf-8" }));
  };
  const exportMatrixXlsx = async (rows: DossierRequirementRow[], suffix: string) => {
    if (!selectedDossier) return;
    downloadBlob(`${selectedDossier.dossierCode}-evidence-matrix-${suffix}.xlsx`, await buildXlsxBlob(EVIDENCE_MATRIX_HEADERS, matrixExportRows(rows), "evidence-matrix"));
  };

  const [importing, setImporting] = useState(false);
  const [importFormat, setImportFormat] = useState<(typeof IMPORT_FORMATS)[number]>("json");
  const [importText, setImportText] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<{ valid: Record<string, unknown>[]; errors: string[]; duplicates: number } | null>(null);

  const buildImportPreview = (rows: Record<string, unknown>[]) => {
    const valid: Record<string, unknown>[] = [];
    const errors: string[] = [];
    let duplicates = 0;
    const existing = new Set(dossierEvidence.map((e) => `${e.title}::${e.evidenceType}`));
    rows.forEach((row, i) => {
      const title = row.title ? String(row.title) : "";
      if (!title) {
        errors.push(t("dossier.importRowError", { row: i + 1 }));
        return;
      }
      const evidenceType = (DOSSIER_EVIDENCE_TYPES as readonly string[]).includes(String(row.evidenceType)) ? String(row.evidenceType) : "other";
      // Idempotent re-import: a row whose (title, evidenceType) already
      // exists on this dossier is skipped rather than duplicated — reimporting
      // the same file twice must not create a second copy of the same
      // evidence claim.
      if (existing.has(`${title}::${evidenceType}`)) {
        duplicates += 1;
        return;
      }
      valid.push({ ...row, title, evidenceType });
    });
    setImportPreview({ valid, errors, duplicates });
  };

  const previewJsonOrCsv = () => {
    setImportError(null);
    if (importFormat === "json") {
      let parsed: unknown;
      try {
        parsed = JSON.parse(importText);
      } catch {
        setImportError(t("dossier.invalidJson"));
        return;
      }
      buildImportPreview((Array.isArray(parsed) ? parsed : [parsed]) as Record<string, unknown>[]);
    } else if (importFormat === "csv") {
      const parsedRows = parseCsv(importText);
      if (parsedRows.length < 2) {
        setImportError(t("dossier.invalidShape"));
        return;
      }
      const [header, ...dataRows] = parsedRows;
      buildImportPreview(dataRows.map((cells) => Object.fromEntries(header.map((h, i) => [h, cells[i]]))));
    }
  };
  const previewExcel = async () => {
    setImportError(null);
    if (!importFile) return;
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await importFile.arrayBuffer());
    const sheet = wb.worksheets[0];
    if (!sheet) {
      setImportError(t("dossier.invalidShape"));
      return;
    }
    const header = (sheet.getRow(1).values as unknown[]).slice(1).map((v) => String(v ?? ""));
    const rows: Record<string, unknown>[] = [];
    for (let r = 2; r <= sheet.rowCount; r++) {
      const values = (sheet.getRow(r).values as unknown[]).slice(1);
      if (values.every((v) => v === undefined || v === null || v === "")) continue;
      rows.push(Object.fromEntries(header.map((h, i) => [h, values[i]])));
    }
    buildImportPreview(rows);
  };

  const commitImportEvidence = async () => {
    if (!selectedDossier || !importPreview || importPreview.valid.length === 0) return;
    try {
      const items = importPreview.valid.map((row) =>
        addDraftEvidence(
          {
            dossierId: selectedDossier.id,
            formulationId: formulation.id,
            formulaVersionId: selectedDossier.formulaVersionId,
            packagingSkuCode: selectedDossier.packagingSkuCode,
            jurisdictions: selectedDossier.jurisdictions,
            evidenceType: row.evidenceType as RegulatoryDossierEvidenceItem["evidenceType"],
            title: String(row.title),
            documentType: row.documentType ? String(row.documentType) : undefined,
            issuer: row.issuer ? String(row.issuer) : undefined,
            documentNumber: row.documentNumber ? String(row.documentNumber) : undefined,
            issuedAt: row.issuedAt ? String(row.issuedAt) : undefined,
            expiresAt: row.expiresAt ? String(row.expiresAt) : undefined,
            sourceType: "manual_entry",
          },
          actor,
        ),
      );
      await upsertRecords("regulatory_evidence_items", items);
      setEvidenceItems((prev) => [...prev, ...items]);
      await appendAudit(
        auditEvent(formulation.id, "dossier.evidence_added", {
          versionId: selectedDossier.formulaVersionId,
          detail: `imported ${items.length} evidence item(s), ${importPreview.duplicates} skipped as duplicates`,
          metadata: { dossierId: selectedDossier.id },
        }),
      );
      await onAuditChanged();
      setImporting(false);
      setImportText("");
      setImportFile(null);
      setImportPreview(null);
    } catch (e) {
      setError(String(e));
    }
  };

  const filteredDossiers = dossiers.filter((d) => {
    const effective = deriveDossierStatus(d, dossiers);
    if (statusFilter && effective !== statusFilter) return false;
    if (jurisdictionFilter && !d.jurisdictions.includes(jurisdictionFilter as RegulatoryJurisdiction)) return false;
    return true;
  });

  // -------------------------------------------------------------- evidence
  const [evidenceForm, setEvidenceForm] = useState(false);
  const [evType, setEvType] = useState<(typeof DOSSIER_EVIDENCE_TYPES)[number]>("sds");
  const [evTitle, setEvTitle] = useState("");
  const [evExpiresAt, setEvExpiresAt] = useState("");
  const [evAttachments, setEvAttachments] = useState<RegulatoryDossierEvidenceItem["attachmentIds"]>([]);

  const submitEvidence = async () => {
    if (!selectedDossier) return;
    try {
      const item = addDraftEvidence(
        {
          dossierId: selectedDossier.id,
          formulationId: formulation.id,
          formulaVersionId: selectedDossier.formulaVersionId,
          packagingSkuCode: selectedDossier.packagingSkuCode,
          jurisdictions: selectedDossier.jurisdictions,
          evidenceType: evType,
          title: evTitle.trim() || evType,
          expiresAt: evExpiresAt || undefined,
          attachmentIds: evAttachments,
        },
        actor,
      );
      await upsertRecords("regulatory_evidence_items", [item]);
      setEvidenceItems((prev) => [...prev, item]);
      await appendAudit(
        auditEvent(formulation.id, "dossier.evidence_added", {
          versionId: selectedDossier.formulaVersionId,
          detail: item.title,
          metadata: { dossierId: selectedDossier.id, evidenceItemId: item.id },
        }),
      );
      await onAuditChanged();
      setEvidenceForm(false);
      setEvTitle("");
      setEvExpiresAt("");
      setEvAttachments([]);
    } catch (e) {
      setError(String(e));
    }
  };

  /** ECO-01.014: a public patent hit becomes unverified `patent_reference` evidence. */
  const addPatentEvidence = async (hit: PatentHit, query: string) => {
    if (!selectedDossier) return;
    try {
      const item = addDraftEvidence(
        {
          dossierId: selectedDossier.id,
          formulationId: formulation.id,
          formulaVersionId: selectedDossier.formulaVersionId,
          packagingSkuCode: selectedDossier.packagingSkuCode,
          jurisdictions: selectedDossier.jurisdictions,
          ...patentEvidenceFields(hit, query),
        },
        actor,
      );
      await upsertRecords("regulatory_evidence_items", [item]);
      setEvidenceItems((prev) => [...prev, item]);
      await appendAudit(
        auditEvent(formulation.id, "dossier.evidence_added", {
          versionId: selectedDossier.formulaVersionId,
          detail: `patent ${hit.id}`,
          metadata: { dossierId: selectedDossier.id, evidenceItemId: item.id },
        }),
      );
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  const persistEvidence = (item: RegulatoryDossierEvidenceItem) => {
    setEvidenceItems((prev) => prev.map((e) => (e.id === item.id ? item : e)));
    return upsertRecords("regulatory_evidence_items", [item]);
  };

  const doVerify = async (item: RegulatoryDossierEvidenceItem) => {
    try {
      const updated = verifyEvidence(item, actor);
      await persistEvidence(updated);
      await appendAudit(auditEvent(formulation.id, "dossier.evidence_verified", { detail: item.title, metadata: { dossierId: item.dossierId, evidenceItemId: item.id } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };
  const doReject = async (item: RegulatoryDossierEvidenceItem) => {
    const reason = window.prompt(t("dossier.rejectReasonPrompt"));
    if (!reason) return;
    try {
      const updated = rejectEvidence(item, actor, reason);
      await persistEvidence(updated);
      await appendAudit(auditEvent(formulation.id, "dossier.evidence_rejected", { detail: reason, metadata: { dossierId: item.dossierId, evidenceItemId: item.id } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };
  const doRevoke = async (item: RegulatoryDossierEvidenceItem) => {
    const reason = window.prompt(t("dossier.revokeReasonPrompt"));
    if (!reason) return;
    try {
      const updated = revokeEvidence(item, actor, reason);
      await persistEvidence(updated);
      await appendAudit(auditEvent(formulation.id, "dossier.evidence_revoked", { detail: reason, metadata: { dossierId: item.dossierId, evidenceItemId: item.id } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  // Accepting a suggestion creates draft, unverified evidence — it never
  // verifies anything, and duplicate acceptance is prevented by the
  // acceptedSourceEntityIds filter already excluding it from the list.
  const doAcceptSuggestion = async (candidate: DossierEvidenceCandidate) => {
    if (!selectedDossier) return;
    try {
      const item = addDraftEvidence(candidateToDraftEvidenceInput(candidate, selectedDossier), actor);
      await upsertRecords("regulatory_evidence_items", [item]);
      setEvidenceItems((prev) => [...prev, item]);
      await appendAudit(
        auditEvent(formulation.id, "dossier.evidence_added", {
          versionId: selectedDossier.formulaVersionId,
          detail: `suggested: ${candidate.sourceLabel}`,
          metadata: { dossierId: selectedDossier.id, evidenceItemId: item.id, sourceKind: candidate.sourceKind, sourceEntityId: candidate.sourceEntityId },
        }),
      );
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  // ------------------------------------------------------- evidence replace
  const [replacingEvidence, setReplacingEvidence] = useState<RegulatoryDossierEvidenceItem | null>(null);
  const [replaceTitle, setReplaceTitle] = useState("");
  const [replaceReason, setReplaceReason] = useState("");
  const [replaceAttachments, setReplaceAttachments] = useState<RegulatoryDossierEvidenceItem["attachmentIds"]>([]);

  const openReplace = (item: RegulatoryDossierEvidenceItem) => {
    setReplacingEvidence(item);
    setReplaceTitle(item.title);
    setReplaceReason("");
    setReplaceAttachments([]);
  };

  const submitReplace = async () => {
    if (!replacingEvidence || !selectedDossier) return;
    if (!replaceReason.trim()) {
      setError(t("dossier.needReplacementReason"));
      return;
    }
    try {
      const { superseded, replacement } = replaceEvidence(
        replacingEvidence,
        {
          evidenceType: replacingEvidence.evidenceType,
          title: replaceTitle.trim() || replacingEvidence.title,
          attachmentIds: replaceAttachments,
        },
        actor,
      );
      await upsertRecords("regulatory_evidence_items", [superseded, replacement]);
      setEvidenceItems((prev) => [...prev.map((e) => (e.id === superseded.id ? superseded : e)), replacement]);
      await appendAudit(
        auditEvent(formulation.id, "dossier.evidence_replaced", {
          versionId: selectedDossier.formulaVersionId,
          detail: replaceReason,
          metadata: { dossierId: selectedDossier.id, oldEvidenceItemId: superseded.id, newEvidenceItemId: replacement.id },
        }),
      );
      await onAuditChanged();
      setReplacingEvidence(null);
      setReplaceTitle("");
      setReplaceReason("");
      setReplaceAttachments([]);
    } catch (e) {
      setError(String(e));
    }
  };

  // ------------------------------------------------------------------ links
  const [linkReqId, setLinkReqId] = useState("");
  const [linkEvId, setLinkEvId] = useState("");

  const doPropose = async () => {
    if (!selectedDossier || !linkReqId || !linkEvId) return;
    try {
      const link = proposeEvidenceLink({ dossierId: selectedDossier.id, requirementId: linkReqId, evidenceItemId: linkEvId }, actor);
      await upsertRecords("regulatory_requirement_evidence_links", [link]);
      setLinks((prev) => [...prev, link]);
      await appendAudit(auditEvent(formulation.id, "dossier.evidence_link_proposed", { metadata: { dossierId: selectedDossier.id, requirementId: linkReqId, evidenceItemId: linkEvId } }));
      await onAuditChanged();
      setLinkReqId("");
      setLinkEvId("");
    } catch (e) {
      setError(String(e));
    }
  };
  const doAcceptLink = async (link: RegulatoryRequirementEvidenceLink) => {
    try {
      const updated = acceptEvidenceLink(link, actor);
      await upsertRecords("regulatory_requirement_evidence_links", [updated]);
      setLinks((prev) => [...prev, updated]);
      await appendAudit(auditEvent(formulation.id, "dossier.evidence_link_accepted", { metadata: { dossierId: link.dossierId, requirementId: link.requirementId, evidenceItemId: link.evidenceItemId } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };
  const doRejectLink = async (link: RegulatoryRequirementEvidenceLink) => {
    const reason = window.prompt(t("dossier.rejectReasonPrompt"));
    if (!reason) return;
    try {
      const updated = rejectEvidenceLink(link, actor, reason);
      await upsertRecords("regulatory_requirement_evidence_links", [updated]);
      setLinks((prev) => [...prev, updated]);
      await appendAudit(auditEvent(formulation.id, "dossier.evidence_link_rejected", { detail: reason, metadata: { dossierId: link.dossierId, requirementId: link.requirementId, evidenceItemId: link.evidenceItemId } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };
  const doRevokeLink = async (link: RegulatoryRequirementEvidenceLink) => {
    const reason = window.prompt(t("dossier.revokeReasonPrompt"));
    if (!reason) return;
    try {
      const updated = revokeEvidenceLink(link, actor, reason);
      await upsertRecords("regulatory_requirement_evidence_links", [updated]);
      setLinks((prev) => [...prev, updated]);
      await appendAudit(auditEvent(formulation.id, "dossier.evidence_link_revoked", { detail: reason, metadata: { dossierId: link.dossierId, requirementId: link.requirementId, evidenceItemId: link.evidenceItemId } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  // ------------------------------------------------------------ requirements
  const [manualForm, setManualForm] = useState(false);
  const [manCode, setManCode] = useState("");
  const [manTitle, setManTitle] = useState("");
  const [manType, setManType] = useState<(typeof DOSSIER_REQUIREMENT_TYPES)[number]>("document");
  const [manJurisdiction, setManJurisdiction] = useState<RegulatoryJurisdiction>("KE");
  const [manJustification, setManJustification] = useState("");

  const submitManual = async () => {
    if (!selectedDossier) return;
    try {
      const { requirement, action } = addManualRequirement(
        selectedDossier,
        {
          schemaVersion: "1.0",
          jurisdiction: manJurisdiction,
          requirementCode: manCode.trim() || newId("manreq"),
          requirementType: manType,
          title: manTitle.trim() || manCode.trim(),
          mandatory: true,
          critical: false,
          applicabilityStatus: "applicable",
          applicabilityReason: t("dossier.manuallyAddedReason"),
          evidenceRequirement: true,
          documentTypesAccepted: [],
          minimumEvidenceCount: 1,
        },
        actor,
        manJustification,
      );
      await upsertRecords("regulatory_dossier_requirements", [requirement]);
      await upsertRecords("regulatory_dossier_manual_requirement_actions", [action]);
      setRequirements((prev) => [...prev, requirement]);
      setManualActions((prev) => [...prev, action]);
      await appendAudit(auditEvent(formulation.id, "dossier.requirement_added", { detail: requirement.title, metadata: { dossierId: selectedDossier.id, requirementId: requirement.id } }));
      await onAuditChanged();
      setManualForm(false);
      setManCode("");
      setManTitle("");
      setManJustification("");
    } catch (e) {
      setError(String(e));
    }
  };

  const doExclude = async (requirement: RegulatoryDossierRequirement) => {
    const justification = window.prompt(t("dossier.excludeJustificationPrompt"));
    if (!justification) return;
    try {
      const { requirement: excluded, action } = excludeRequirement(requirement, actor, justification);
      await upsertRecords("regulatory_dossier_requirements", [excluded]);
      await upsertRecords("regulatory_dossier_manual_requirement_actions", [action]);
      setRequirements((prev) => [...prev, excluded]);
      setManualActions((prev) => [...prev, action]);
      await appendAudit(auditEvent(formulation.id, "dossier.requirement_excluded", { detail: justification, metadata: { dossierId: excluded.dossierId, requirementId: excluded.id } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  // ---------------------------------------------------------------- reviews
  const [reviewOutcome, setReviewOutcome] = useState<RegulatoryDossierReview["outcome"]>("approved");
  const [reviewNotes, setReviewNotes] = useState("");

  const submitReview = async () => {
    if (!selectedDossier) return;
    try {
      const review = recordDossierReview(
        {
          dossierId: selectedDossier.id,
          dossierRevision: selectedDossier.revision,
          outcome: reviewOutcome,
          notes: reviewNotes,
          requirementSnapshot: currentReqs,
          evidenceSnapshot: dossierEvidence,
        },
        actor,
      );
      await upsertRecords("regulatory_dossier_reviews", [review]);
      setReviews((prev) => [...prev, review]);
      await appendAudit(auditEvent(formulation.id, "dossier.review_recorded", { detail: `${reviewOutcome}`, metadata: { dossierId: selectedDossier.id, reviewId: review.id } }));
      await onAuditChanged();
      setReviewNotes("");
    } catch (e) {
      setError(String(e));
    }
  };
  const doRevokeReview = async (review: RegulatoryDossierReview) => {
    const reason = window.prompt(t("dossier.revokeReasonPrompt"));
    if (!reason) return;
    try {
      const revocation = revokeDossierReview(review.id, actor, reason);
      await upsertRecords("regulatory_dossier_review_revocations", [revocation]);
      setReviewRevocations((prev) => [...prev, revocation]);
      await appendAudit(auditEvent(formulation.id, "dossier.review_revoked", { detail: reason, metadata: { dossierId: review.dossierId, reviewId: review.id } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  // ------------------------------------------------------------ submissions
  const [subJurisdiction, setSubJurisdiction] = useState<RegulatoryJurisdiction>("KE");
  const [subReference, setSubReference] = useState("");
  const [subNotes, setSubNotes] = useState("");

  const submitSubmission = async () => {
    if (!selectedDossier) return;
    try {
      const submission = recordDossierSubmission(
        { dossierId: selectedDossier.id, dossierRevision: selectedDossier.revision, jurisdiction: subJurisdiction, submissionReference: subReference || undefined, notes: subNotes || undefined },
        actor,
      );
      await upsertRecords("regulatory_dossier_submissions", [submission]);
      setSubmissions((prev) => [...prev, submission]);
      await appendAudit(auditEvent(formulation.id, "dossier.submission_recorded", { detail: subJurisdiction, metadata: { dossierId: selectedDossier.id, submissionId: submission.id } }));
      await onAuditChanged();
      setSubReference("");
      setSubNotes("");
    } catch (e) {
      setError(String(e));
    }
  };
  const doUpdateSubmission = async (submission: RegulatoryDossierSubmission, status: RegulatoryDossierSubmission["status"]) => {
    try {
      const updated = updateDossierSubmissionStatus(submission, status, actor);
      await upsertRecords("regulatory_dossier_submissions", [updated]);
      setSubmissions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      await appendAudit(auditEvent(formulation.id, "dossier.submission_status_changed", { detail: status, metadata: { dossierId: submission.dossierId, submissionId: submission.id } }));
      await onAuditChanged();
    } catch (e) {
      setError(String(e));
    }
  };

  const dossierAuditLog = selectedDossier ? auditLog.filter((e) => e.action.startsWith("dossier.") && e.metadata?.dossierId === selectedDossier.id) : [];

  // -------------------------------------------------------------- rendering
  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto px-4 py-3">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <FileCheck2 size={14} className="text-accent" />
        <h2 className="text-[14px] font-medium text-text">{t("dossier.heading")}</h2>
        <div className="flex-1" />
        {trusted ? (
          <p className="text-[10px] text-muted" data-testid="trusted-actor-badge">
            {t("auth.actingAsTrusted", { name: trusted.displayName, role: trusted.role })}
          </p>
        ) : (
          <label className="flex items-center gap-1 text-[10px] text-muted">
            {t("dossier.actingAsRole")}
            <select value={reviewerRole} onChange={(e) => setReviewerRole(e.target.value as ApprovalRole)} className="rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
              {APPROVAL_ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && (
        <div role="alert" className="mb-3 rounded-input bg-error/10 px-3 py-2 text-[12px] text-error">
          {error}
        </div>
      )}

      {!selectedDossier && (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
              <option value="">{t("dossier.allStatuses")}</option>
              {DOSSIER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select value={jurisdictionFilter} onChange={(e) => setJurisdictionFilter(e.target.value)} className="rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
              <option value="">{t("dossier.allJurisdictions")}</option>
              {REGULATORY_JURISDICTIONS.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
            <div className="flex-1" />
            <button onClick={openCreate} className="flex items-center gap-1 rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10">
              <Plus size={12} /> {t("dossier.newDossier")}
            </button>
          </div>

          {filteredDossiers.length === 0 ? (
            <div className="rounded-card border border-dashed border-border-faint px-4 py-8 text-center">
              <p className="mb-2 text-[12px] text-muted">{t("dossier.emptyState")}</p>
              <button onClick={openCreate} className="rounded-input border border-accent px-3 py-1.5 text-[11px] text-accent hover:bg-accent/10">
                {t("dossier.newDossier")}
              </button>
            </div>
          ) : (
            <ul className="space-y-1">
              {filteredDossiers.map((d) => {
                const reqs = currentRequirementsForRevision(requirements, d.id, d.revision);
                const lks = activeLinksForDossier(links, d.id);
                const ev = evidenceItems.filter((e) => e.dossierId === d.id);
                const mtx = buildEvidenceMatrix(reqs, lks, ev, d.formulaVersionId, d.packagingSkuCode);
                const r = calculateDossierReadiness(d, mtx);
                const versionLabel = versions.find((v) => v.id === d.formulaVersionId);
                const effective = deriveDossierStatus(d, dossiers);
                return (
                  <li key={d.id} className="rounded-input border border-border-faint px-2 py-1.5 text-[11px]">
                    <button onClick={() => { setSelectedDossierId(d.id); setSection("overview"); }} className="flex w-full flex-wrap items-center gap-1.5 text-left">
                      <span className="text-text">{d.dossierCode}</span>
                      <span className="text-[10px] text-muted">{d.title}</span>
                      <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{versionLabel ? t("dossier.versionOption", { n: versionLabel.versionNumber }) : d.formulaVersionId}</span>
                      {d.packagingSkuCode && <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{d.packagingSkuCode}</span>}
                      <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{d.jurisdictions.join(", ")}</span>
                      <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{effective}</span>
                      <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{t("dossier.revisionLabel", { n: d.revision })}</span>
                      <span className={cn("ml-auto rounded px-1.5 py-0.5 text-[9px]", READINESS_STYLE[r.overallReadiness])}>{t(`dossier.readiness.${r.overallReadiness}`)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {selectedDossier && (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <button onClick={() => setSelectedDossierId(null)} className="flex items-center gap-1 text-[11px] text-muted hover:text-text">
              <ArrowLeft size={12} /> {t("dossier.backToList")}
            </button>
            <span className="text-[12px] font-medium text-text">{selectedDossier.dossierCode}</span>
            <span className="text-[11px] text-muted">{selectedDossier.title}</span>
            {readiness && <span className={cn("rounded px-1.5 py-0.5 text-[9px]", READINESS_STYLE[readiness.overallReadiness])}>{t(`dossier.readiness.${readiness.overallReadiness}`)}</span>}
            <div className="flex-1" />
            <div className="flex flex-wrap gap-1">
              {DETAIL_SECTIONS.map((s) => (
                <button
                  key={s}
                  data-tour={`dossiers.tab.${s}`}
                  onClick={() => setSection(s)}
                  className={cn("rounded px-2 py-1 text-[11px]", section === s ? "bg-accent/10 font-medium text-accent" : "text-muted hover:bg-surface-2")}
                >
                  {t(`dossier.section.${s}`)}
                </button>
              ))}
            </div>
          </div>

          {hasDrift && section !== "history" && (
            <p className="mb-2 rounded-input bg-warn/10 px-2 py-1 text-[10px] text-warn">{t("dossier.driftBanner")}</p>
          )}

          {section === "overview" && (
            <div className="space-y-2">
              <div className="rounded-card border border-border-faint px-3 py-2 text-[11px]">
                <p className="mb-1 font-medium text-muted">{t("dossier.statusHeading")}</p>
                {isDossierImmutable(selectedDossier) ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] text-text">{selectedDossier.status}</span>
                    <span className="text-[10px] text-muted">{t("dossier.immutableNotice")}</span>
                    {/* Any human role may revise (requireHumanActor) — same authorization tier as creating a dossier. */}
                    <button onClick={() => void doRevise()} className="rounded-input border border-accent px-2 py-1 text-[10px] text-accent hover:bg-accent/10">
                      {t("dossier.createRevision")}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <select value={statusDraft} onChange={(e) => setStatusDraft(e.target.value as RegulatoryDossier["status"])} className="rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                      {DOSSIER_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                    <button onClick={() => void doChangeStatus()} disabled={statusDraft === selectedDossier.status} className="rounded-input border border-accent px-2 py-1 text-[10px] text-accent hover:bg-accent/10 disabled:opacity-40">
                      {t("dossier.saveStatus")}
                    </button>
                  </div>
                )}
              </div>
              {readiness && (
                <div data-tour="dossiers.readinessSummary" className="rounded-card border border-border-faint px-3 py-2 text-[11px]">
                  <p className="mb-1 font-medium text-muted">{t("dossier.readinessSummary")}</p>
                  <div className="flex flex-wrap gap-2 text-[10px]">
                    <span className="rounded bg-surface-2 px-1.5 py-0.5">{t("dossier.totalRequirements", { n: readiness.totalRequirements })}</span>
                    <span className="rounded bg-surface-2 px-1.5 py-0.5">{t("dossier.mandatorySatisfied", { n: readiness.satisfiedMandatoryRequirements, total: readiness.mandatoryRequirements })}</span>
                    <span className="rounded bg-error/10 px-1.5 py-0.5 text-error">{t("dossier.missingMandatory", { n: readiness.missingMandatoryRequirements })}</span>
                    <span className="rounded bg-warn/10 px-1.5 py-0.5 text-warn">{t("dossier.expiredEvidence", { n: readiness.expiredEvidenceCount })}</span>
                    <span className="rounded bg-error/10 px-1.5 py-0.5 text-error">{t("dossier.rejectedEvidence", { n: readiness.rejectedEvidenceCount })}</span>
                    <span className="rounded bg-error/10 px-1.5 py-0.5 text-error">{t("dossier.humanReviewRequired", { n: readiness.humanReviewRequiredCount })}</span>
                  </div>
                </div>
              )}
              <div className="rounded-card border border-border-faint px-3 py-2 text-[11px]">
                <p className="mb-1 font-medium text-muted">{t("dossier.multiJurisdictionSummary")}</p>
                <ul className="space-y-1">
                  {selectedDossier.jurisdictions.map((j) => {
                    const jReqs = currentReqs.filter((r) => r.jurisdiction === j);
                    const jMatrix = matrix.filter((row) => row.requirement.jurisdiction === j);
                    const jMandatory = jMatrix.filter((row) => row.requirement.mandatory);
                    const jSatisfied = jMandatory.filter((row) => row.satisfaction === "satisfied_verified");
                    return (
                      <li key={j} className="flex items-center gap-2 text-[10px] text-muted">
                        <span className="rounded bg-surface-2 px-1 py-0.5 text-text">{j}</span>
                        <span>{t("dossier.jurisdictionRequirementCount", { n: jReqs.length })}</span>
                        <span>{t("dossier.mandatorySatisfied", { n: jSatisfied.length, total: jMandatory.length })}</span>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-1 text-[9px] text-muted">{t("dossier.neverMergedNotice")}</p>
              </div>
              <div className="rounded-card border border-border-faint px-3 py-2 text-[11px]">
                <div className="mb-1 flex items-center justify-between">
                  <p className="flex items-center gap-1 font-medium text-muted"><Tags size={12} /> {t("dossier.claimsLabelsSummaryHeading")}</p>
                  <Link
                    to={`/claims-labels?project=${formulation.id}&version=${selectedDossier.formulaVersionId}${selectedDossier.packagingSkuCode ? `&sku=${selectedDossier.packagingSkuCode}` : ""}`}
                    className="text-[10px] text-accent hover:underline"
                  >
                    {t("dossier.openClaimsLabels")}
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2 text-[10px]">
                  <span className="rounded bg-surface-2 px-1.5 py-0.5">{t("dossier.claimsCount", { n: versionClaims.length })}</span>
                  <span className="rounded bg-error/10 px-1.5 py-0.5 text-error">{t("dossier.claimsRequiringEvidence", { n: claimsRequiringEvidence })}</span>
                  <span className="rounded bg-surface-2 px-1.5 py-0.5">{t("dossier.claimsWithEvidenceLinks", { n: claimsWithActiveEvidenceLinks })}</span>
                  <span className="rounded bg-surface-2 px-1.5 py-0.5">{t("dossier.claimsReviewed", { n: claimsWithActiveReview, total: versionClaims.length })}</span>
                  <span className="rounded bg-surface-2 px-1.5 py-0.5">{t("dossier.labelsCount", { n: versionLabels.length })}</span>
                  <span className="rounded bg-surface-2 px-1.5 py-0.5">{t("dossier.artworkApproved", { n: labelsWithApprovedArtwork, total: versionLabels.length })}</span>
                </div>
              </div>
            </div>
          )}

          {section === "matrix" && (
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                <select value={matrixFilter.jurisdiction} onChange={(e) => setMatrixFilter((f) => ({ ...f, jurisdiction: e.target.value }))} className="rounded-input border border-border bg-surface px-1.5 py-1">
                  <option value="">{t("dossier.matrixFilter.allJurisdictions")}</option>
                  {REGULATORY_JURISDICTIONS.map((j) => (
                    <option key={j} value={j}>{j}</option>
                  ))}
                </select>
                <select value={matrixFilter.requirementType} onChange={(e) => setMatrixFilter((f) => ({ ...f, requirementType: e.target.value }))} className="rounded-input border border-border bg-surface px-1.5 py-1">
                  <option value="">{t("dossier.matrixFilter.allRequirementTypes")}</option>
                  {DOSSIER_REQUIREMENT_TYPES.map((rt) => (
                    <option key={rt} value={rt}>{rt}</option>
                  ))}
                </select>
                <select value={matrixFilter.evidenceType} onChange={(e) => setMatrixFilter((f) => ({ ...f, evidenceType: e.target.value }))} className="rounded-input border border-border bg-surface px-1.5 py-1">
                  <option value="">{t("dossier.matrixFilter.allEvidenceTypes")}</option>
                  {DOSSIER_EVIDENCE_TYPES.map((et) => (
                    <option key={et} value={et}>{et}</option>
                  ))}
                </select>
                <select value={matrixFilter.satisfaction} onChange={(e) => setMatrixFilter((f) => ({ ...f, satisfaction: e.target.value }))} className="rounded-input border border-border bg-surface px-1.5 py-1">
                  <option value="">{t("dossier.matrixFilter.allSatisfactionStates")}</option>
                  {Object.keys(SATISFACTION_STYLE).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <select value={matrixFilter.linkedEvidence} onChange={(e) => setMatrixFilter((f) => ({ ...f, linkedEvidence: e.target.value as typeof f.linkedEvidence }))} className="rounded-input border border-border bg-surface px-1.5 py-1">
                  <option value="">{t("dossier.matrixFilter.anyLinkedEvidence")}</option>
                  <option value="has">{t("dossier.matrixFilter.hasLinkedEvidence")}</option>
                  <option value="none">{t("dossier.matrixFilter.noLinkedEvidence")}</option>
                </select>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={matrixFilter.mandatoryOnly} onChange={(e) => setMatrixFilter((f) => ({ ...f, mandatoryOnly: e.target.checked }))} />
                  {t("dossier.matrixFilter.mandatoryOnly")}
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={matrixFilter.criticalOnly} onChange={(e) => setMatrixFilter((f) => ({ ...f, criticalOnly: e.target.checked }))} />
                  {t("dossier.matrixFilter.criticalOnly")}
                </label>
                {matrixFilterActiveCount > 0 && (
                  <button onClick={() => setMatrixFilter(DEFAULT_MATRIX_FILTER)} className="rounded-input border border-border px-2 py-1 text-muted hover:bg-surface-2 hover:text-text">
                    {t("dossier.matrixFilter.clear", { n: matrixFilterActiveCount })}
                  </button>
                )}
                <span className="text-muted">{t("dossier.matrixFilter.resultCount", { n: filteredMatrix.length, total: matrix.length })}</span>
                <div className="ml-auto flex gap-1.5">
                  <button onClick={() => exportMatrixCsv(filteredMatrix, "filtered")} className="rounded-input border border-border px-2 py-1 text-muted hover:bg-surface-2 hover:text-text">
                    {t("dossier.matrixFilter.exportFilteredCsv")}
                  </button>
                  <button onClick={() => exportMatrixCsv(matrix, "full")} className="rounded-input border border-border px-2 py-1 text-muted hover:bg-surface-2 hover:text-text">
                    {t("dossier.matrixFilter.exportFullCsv")}
                  </button>
                </div>
              </div>
              <div className="overflow-auto">
                <table className="w-full text-[10px]">
                  <thead>
                    <tr className="border-b border-border-faint text-left text-muted">
                      <th className="py-1 pr-2">{t("dossier.col.requirement")}</th>
                      <th className="py-1 pr-2">{t("dossier.col.jurisdiction")}</th>
                      <th className="py-1 pr-2">{t("dossier.col.mandatory")}</th>
                      <th className="py-1 pr-2">{t("dossier.col.applicability")}</th>
                      <th className="py-1 pr-2">{t("dossier.col.linkedEvidence")}</th>
                      <th className="py-1 pr-2">{t("dossier.col.satisfaction")}</th>
                      <th className="py-1 pr-2">{t("dossier.col.blockingReason")}</th>
                      <th className="py-1 pr-2">{t("dossier.col.lastActivity")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMatrix.map((row) => (
                      <tr key={row.requirement.id} className="border-b border-border-faint/50">
                        <td className="py-1 pr-2 text-text">{row.requirement.title}{row.requirement.isManual && <span className="ml-1 rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{t("dossier.manualTag")}</span>}{row.requirement.status === "excluded" && <span className="ml-1 rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{t("dossier.excludedTag")}</span>}</td>
                        <td className="py-1 pr-2">{row.requirement.jurisdiction}</td>
                        <td className="py-1 pr-2">{row.requirement.mandatory ? (row.requirement.critical ? t("dossier.criticalYes") : t("dossier.mandatoryYes")) : t("dossier.mandatoryNo")}</td>
                        <td className="py-1 pr-2">{row.requirement.applicabilityStatus}</td>
                        <td className="py-1 pr-2">{row.linkedEvidence.map((e) => e.title).join(", ") || "—"}</td>
                        <td className="py-1 pr-2"><span className={cn("rounded px-1 py-0.5 text-[9px]", SATISFACTION_STYLE[row.satisfaction])}>{row.satisfaction}</span></td>
                        <td className="py-1 pr-2 text-muted">{row.blockingReason ?? "—"}</td>
                        <td className="py-1 pr-2 text-muted">{row.lastActivityAt ? new Date(row.lastActivityAt).toLocaleDateString() : "—"}</td>
                      </tr>
                    ))}
                    {filteredMatrix.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-3 text-center text-muted">{matrix.length === 0 ? t("dossier.noRequirements") : t("dossier.matrixFilter.noMatches")}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === "requirements" && (
            <div>
              <div className="mb-2 flex justify-end">
                {canActRegulatory && (
                  <button onClick={() => setManualForm(true)} className="flex items-center gap-1 rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10">
                    <Plus size={12} /> {t("dossier.addManualRequirement")}
                  </button>
                )}
              </div>
              {manualForm && (
                <div className="mb-3 rounded-card border border-border p-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.requirementCode")}</span>
                      <input value={manCode} onChange={(e) => setManCode(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.requirementTitle")}</span>
                      <input value={manTitle} onChange={(e) => setManTitle(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.col.jurisdiction")}</span>
                      <select value={manJurisdiction} onChange={(e) => setManJurisdiction(e.target.value as RegulatoryJurisdiction)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                        {selectedDossier.jurisdictions.map((j) => (
                          <option key={j} value={j}>{j}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.requirementType")}</span>
                      <select value={manType} onChange={(e) => setManType(e.target.value as (typeof DOSSIER_REQUIREMENT_TYPES)[number])} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                        {DOSSIER_REQUIREMENT_TYPES.map((rt) => (
                          <option key={rt} value={rt}>{rt}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.justification")}</span>
                      <textarea value={manJustification} onChange={(e) => setManJustification(e.target.value)} rows={2} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                    </label>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => void submitManual()} disabled={!manJustification.trim()} className="rounded-input bg-accent px-2 py-1 text-[11px] font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
                      {t("common:actions.save")}
                    </button>
                    <button onClick={() => setManualForm(false)} className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2">
                      {t("common:actions.cancel")}
                    </button>
                  </div>
                </div>
              )}
              <ul className="space-y-1">
                {currentReqs.map((r) => (
                  <li key={r.id} className="rounded-input border border-border-faint px-2 py-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-text">{r.title}</span>
                      <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{r.jurisdiction}</span>
                      <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{r.requirementType}</span>
                      {r.isManual && <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{t("dossier.manualTag")}</span>}
                      {r.status === "excluded" && <span className="rounded bg-error/10 px-1 py-0.5 text-[9px] text-error">{t("dossier.excludedTag")}</span>}
                      {r.mandatory && <span className="rounded bg-warn/10 px-1 py-0.5 text-[9px] text-warn">{t("dossier.mandatoryYes")}</span>}
                      {r.critical && <span className="rounded bg-error/10 px-1 py-0.5 text-[9px] text-error">{t("dossier.criticalYes")}</span>}
                      {r.status !== "excluded" && canActRegulatory && (
                        <button onClick={() => void doExclude(r)} className="ml-auto text-[10px] text-error hover:underline">
                          {t("dossier.excludeAction")}
                        </button>
                      )}
                    </div>
                    <p className="mt-0.5 text-[10px] text-muted">{r.applicabilityReason}</p>
                  </li>
                ))}
                {currentReqs.length === 0 && <p className="text-[11px] text-muted">{t("dossier.noRequirements")}</p>}
              </ul>
            </div>
          )}

          {section === "evidence" && (
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-end gap-1.5">
                {exportError && <span className="mr-auto text-[10px] text-error">{t("dossier.exportError", { message: exportError })}</span>}
                {(() => {
                  // Built from the exact `canActRegulatory` boolean the export
                  // buttons were already gated on — previously hidden entirely
                  // for an unauthorized actor; now shown disabled with why, the
                  // same "explain, never guess" discipline this session applies
                  // everywhere else.
                  const exportReason: DisabledReason | null = exportingFormat
                    ? { code: "dossier_export_busy", messageKey: "dossier.reasons.exportBusy", resolvable: true }
                    : !canActRegulatory
                      ? {
                          code: "dossier_export_not_authorized",
                          messageKey: "dossier.reasons.exportNotAuthorized",
                          requiredRole: AUTHORIZED_REGULATORY_ROLES.join(", "),
                          relatedTopicId: "dossiers",
                          resolvable: false,
                        }
                      : null;
                  return (
                    <div data-tour="dossiers.exportButtons" className="flex gap-1.5">
                      <DisabledActionButton
                        reason={exportReason}
                        onClick={() => void exportDossierDocument("pdf")}
                        ns="session"
                        className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-text disabled:opacity-40"
                      >
                        {exportingFormat === "pdf" ? t("dossier.exportGenerating") : t("dossier.exportPdf")}
                      </DisabledActionButton>
                      <DisabledActionButton
                        reason={exportReason}
                        onClick={() => void exportDossierDocument("docx")}
                        ns="session"
                        className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-text disabled:opacity-40"
                      >
                        {exportingFormat === "docx" ? t("dossier.exportGenerating") : t("dossier.exportDocx")}
                      </DisabledActionButton>
                    </div>
                  );
                })()}
                <button onClick={exportDossierJson} className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-text">
                  {t("dossier.exportJson")}
                </button>
                <button onClick={() => exportMatrixCsv(matrix, "full")} className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-text">
                  {t("dossier.exportMatrixCsv")}
                </button>
                <button onClick={() => void exportMatrixXlsx(matrix, "full")} className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-text">
                  {t("dossier.exportMatrixXlsx")}
                </button>
                <button onClick={() => setImporting(true)} className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2 hover:text-text">
                  {t("dossier.importEvidence")}
                </button>
                <button onClick={() => setEvidenceForm(true)} className="flex items-center gap-1 rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10">
                  <Plus size={12} /> {t("dossier.addEvidence")}
                </button>
              </div>
              <PatentSearchCard
                onAdd={addPatentEvidence}
                addedIds={evidenceItems.filter((e) => e.dossierId === selectedDossier.id && e.evidenceType === "patent_reference").map((e) => e.documentNumber ?? "")}
              />
              {evidenceForm && (
                <div className="mb-3 rounded-card border border-border p-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.evidenceType")}</span>
                      <select value={evType} onChange={(e) => setEvType(e.target.value as (typeof DOSSIER_EVIDENCE_TYPES)[number])} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                        {DOSSIER_EVIDENCE_TYPES.map((et) => (
                          <option key={et} value={et}>{et}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.evidenceTitle")}</span>
                      <input value={evTitle} onChange={(e) => setEvTitle(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] text-muted">{t("dossier.expiresAt")}</span>
                      <input type="date" value={evExpiresAt} onChange={(e) => setEvExpiresAt(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                    </label>
                  </div>
                  <div className="mt-2">
                    <span className="mb-1 block text-[10px] text-muted">{t("dossier.attachments")}</span>
                    <AttachmentField formulationId={formulation.id} attachments={evAttachments} onChange={setEvAttachments} t={t} />
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => void submitEvidence()} className="rounded-input bg-accent px-2 py-1 text-[11px] font-medium text-accent-fg hover:opacity-90">
                      {t("common:actions.save")}
                    </button>
                    <button onClick={() => setEvidenceForm(false)} className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2">
                      {t("common:actions.cancel")}
                    </button>
                  </div>
                </div>
              )}

              <ul className="space-y-1">
                {dossierEvidence.map((item) => {
                  const effective = deriveEvidenceStatus(item, dossierEvidence);
                  const chain = resolveEvidenceRevisionChain(item, dossierEvidence);
                  const isSuperseded = effective === "superseded";
                  return (
                    <li key={item.id} className="rounded-input border border-border-faint px-2 py-1.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-text">{item.title}</span>
                        <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{item.evidenceType}</span>
                        <span className={cn("rounded px-1 py-0.5 text-[9px]", effective === "verified" ? "bg-success/10 text-success" : effective === "rejected" || effective === "revoked" ? "bg-error/10 text-error" : "bg-warn/10 text-warn")}>{effective}</span>
                        {item.expiresAt && <span className="text-[9px] text-muted">{t("dossier.expiresLabel", { date: new Date(item.expiresAt).toLocaleDateString() })}</span>}
                        {chain.length > 1 && <span className="flex items-center gap-0.5 text-[9px] text-muted"><History size={9} /> {t("dossier.revisionLabel", { n: chain.length })}</span>}
                        <div className="ml-auto flex gap-1.5">
                          {item.attachmentIds[0] && (
                            <a href="#" onClick={(e) => e.preventDefault()} title={item.attachmentIds[0].location} className="text-[10px] text-muted hover:underline">
                              {t("dossier.openAttachment")}
                            </a>
                          )}
                          {!isSuperseded && effective !== "verified" && canActRegulatory && (
                            <button onClick={() => void doVerify(item)} className="flex items-center gap-1 text-[10px] text-success hover:underline">
                              <ShieldCheck size={10} /> {t("dossier.verifyAction")}
                            </button>
                          )}
                          {!isSuperseded && effective !== "rejected" && canActRegulatory && (
                            <button onClick={() => void doReject(item)} className="text-[10px] text-error hover:underline">
                              {t("dossier.rejectAction")}
                            </button>
                          )}
                          {!isSuperseded && effective !== "revoked" && canActRegulatory && (
                            <button onClick={() => void doRevoke(item)} className="text-[10px] text-error hover:underline">
                              {t("dossier.revokeAction")}
                            </button>
                          )}
                          {!isSuperseded && (
                            <button onClick={() => openReplace(item)} className="text-[10px] text-accent hover:underline">
                              {t("dossier.replaceAction")}
                            </button>
                          )}
                        </div>
                      </div>
                      {chain.length > 1 && (
                        <ul className="mt-1.5 space-y-1 border-l border-border-faint pl-2">
                          {chain.map((rev, i) => {
                            const revEffective = deriveEvidenceStatus(rev, dossierEvidence);
                            return (
                              <li key={rev.id} className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted">
                                <span>{i === chain.length - 1 ? t("dossier.currentRevision") : t("dossier.previousRevision")}</span>
                                <span className="text-text">{rev.title}</span>
                                <span className={cn("rounded px-1 py-0.5 text-[9px]", revEffective === "verified" ? "bg-success/10 text-success" : "bg-surface-2")}>{revEffective}</span>
                                <span>{rev.createdBy} · {new Date(rev.createdAt).toLocaleDateString()}</span>
                                {rev.attachmentIds[0] && (
                                  <a href="#" onClick={(e) => e.preventDefault()} title={rev.attachmentIds[0].location} className="hover:underline">
                                    {t("dossier.openAttachment")}
                                  </a>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </li>
                  );
                })}
                {dossierEvidence.length === 0 && <p className="text-[11px] text-muted">{t("dossier.noEvidence")}</p>}
              </ul>

              <div className="mt-3 rounded-card border border-border p-2.5">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-[11px] font-medium text-muted">{t("dossier.suggestedEvidenceHeading")}</p>
                  <span className="text-[10px] text-muted">{t("dossier.suggestedEvidenceCount", { n: filteredCandidates.length, total: discoveredCandidates.length })}</span>
                </div>
                <div className="mb-2 flex flex-wrap items-center gap-2 text-[10px]">
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={suggestionFilter.exactOnly} onChange={(e) => setSuggestionFilter((f) => ({ ...f, exactOnly: e.target.checked }))} />
                    {t("dossier.exactMatchesOnly")}
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={suggestionFilter.hasAttachment} onChange={(e) => setSuggestionFilter((f) => ({ ...f, hasAttachment: e.target.checked }))} />
                    {t("dossier.hasAttachmentOnly")}
                  </label>
                  <select value={suggestionFilter.sourceKind} onChange={(e) => setSuggestionFilter((f) => ({ ...f, sourceKind: e.target.value }))} className="rounded-input border border-border bg-surface px-1.5 py-1 text-[10px]">
                    <option value="">{t("dossier.allSourceTypes")}</option>
                    {DOSSIER_EVIDENCE_CANDIDATE_SOURCE_KINDS.map((k) => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                  <select value={suggestionFilter.evidenceType} onChange={(e) => setSuggestionFilter((f) => ({ ...f, evidenceType: e.target.value }))} className="rounded-input border border-border bg-surface px-1.5 py-1 text-[10px]">
                    <option value="">{t("dossier.allEvidenceTypes")}</option>
                    {DOSSIER_EVIDENCE_TYPES.map((et) => (
                      <option key={et} value={et}>{et}</option>
                    ))}
                  </select>
                </div>
                <ul className="space-y-1">
                  {filteredCandidates.map((c, i) => {
                    const matchState = classifyDossierCandidateMatch(c);
                    return (
                      <li key={`${c.sourceKind}:${c.sourceEntityId}:${i}`} className="flex flex-wrap items-center gap-1.5 rounded-input border border-border-faint px-2 py-1 text-[10px]">
                        <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{c.sourceKind}</span>
                        <span className="text-text">{c.title}</span>
                        <span className="text-muted">{c.sourceLabel}</span>
                        <span className="text-muted">{c.sourceEntityId}</span>
                        <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{c.evidenceType}</span>
                        <span className={cn("rounded px-1 py-0.5 text-[9px]", matchState === "exact_match" ? "bg-success/10 text-success" : "bg-warn/10 text-warn")}>{t(`dossier.matchState.${matchState}`)}</span>
                        <span className="text-muted">{t("dossier.attachmentCount", { n: c.attachment ? 1 : 0 })}</span>
                        <button onClick={() => void doAcceptSuggestion(c)} className="ml-auto rounded-input border border-accent px-2 py-0.5 text-[10px] text-accent hover:bg-accent/10">
                          {t("dossier.acceptSuggestion")}
                        </button>
                      </li>
                    );
                  })}
                  {filteredCandidates.length === 0 && <p className="text-[11px] text-muted">{t("dossier.noSuggestions")}</p>}
                </ul>
              </div>

              <div className="mt-3 rounded-card border border-border p-2.5">
                <p className="mb-2 text-[11px] font-medium text-muted">{t("dossier.linkEvidenceHeading")}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select value={linkReqId} onChange={(e) => setLinkReqId(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                    <option value="">{t("dossier.selectRequirement")}</option>
                    {currentReqs.map((r) => (
                      <option key={r.id} value={r.id}>{r.title}</option>
                    ))}
                  </select>
                  <select value={linkEvId} onChange={(e) => setLinkEvId(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                    <option value="">{t("dossier.selectEvidence")}</option>
                    {dossierEvidence.map((e) => (
                      <option key={e.id} value={e.id}>{e.title}</option>
                    ))}
                  </select>
                </div>
                {linkReqId && suggestions.get(linkReqId) && suggestions.get(linkReqId)!.length > 0 && (
                  <p className="mt-1 text-[9px] text-muted">{t("dossier.suggestedEvidence", { list: suggestions.get(linkReqId)!.map((e: RegulatoryDossierEvidenceItem) => e.title).join(", ") })}</p>
                )}
                <button onClick={() => void doPropose()} disabled={!linkReqId || !linkEvId} className="mt-2 rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10 disabled:opacity-40">
                  {t("dossier.proposeLink")}
                </button>

                <ul className="mt-2 space-y-1">
                  {activeLinks.map((l) => {
                    const req = requirements.find((r) => r.id === l.requirementId);
                    const ev = evidenceItems.find((e) => e.id === l.evidenceItemId);
                    return (
                      <li key={l.id} className="flex flex-wrap items-center gap-1.5 rounded-input border border-border-faint px-2 py-1 text-[10px] text-muted">
                        <span>{req?.title ?? l.requirementId} ↔ {ev?.title ?? l.evidenceItemId}</span>
                        <span className={cn("rounded px-1 py-0.5 text-[9px]", l.linkStatus === "accepted" ? "bg-success/10 text-success" : "bg-warn/10 text-warn")}>{l.linkStatus}</span>
                        <div className="ml-auto flex gap-1.5">
                          {l.linkStatus === "proposed" && (
                            <>
                              <button onClick={() => void doAcceptLink(l)} className="text-success hover:underline">{t("dossier.acceptLink")}</button>
                              <button onClick={() => void doRejectLink(l)} className="text-error hover:underline">{t("dossier.rejectAction")}</button>
                            </>
                          )}
                          {l.linkStatus === "accepted" && (
                            <button onClick={() => void doRevokeLink(l)} className="text-error hover:underline">{t("dossier.revokeAction")}</button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )}

          {section === "reviews" && (
            <div>
              <div className="mb-3 rounded-card border border-border p-2.5">
                <p className="mb-2 text-[11px] font-medium text-muted">{t("dossier.recordReview")}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[10px] text-muted">{t("dossier.outcomeLabel")}</span>
                    <select value={reviewOutcome} onChange={(e) => setReviewOutcome(e.target.value as RegulatoryDossierReview["outcome"])} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                      {DOSSIER_REVIEW_OUTCOMES.map((o) => (
                        <option key={o} value={o}>{o}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-[10px] text-muted">{t("dossier.reviewNotes")}</span>
                    <textarea value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} rows={3} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                  </label>
                </div>
                <button onClick={() => void submitReview()} disabled={!reviewNotes.trim() || !canActRegulatory} className="mt-2 rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10 disabled:opacity-40">
                  {t("dossier.saveReview")}
                </button>
                {!canActRegulatory && <p className="mt-1 text-[10px] text-warn">{t("dossier.unauthorizedRoleHint")}</p>}
              </div>
              <ul className="space-y-1">
                {reviews.filter((r) => r.dossierId === selectedDossier.id).map((r) => {
                  const revoked = reviewRevocations.some((rv) => rv.revokesReviewId === r.id);
                  return (
                    <li key={r.id} className="rounded-input border border-border-faint px-2 py-1.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={cn("rounded px-1 py-0.5 text-[9px]", r.outcome === "approved" ? "bg-success/10 text-success" : r.outcome === "rejected" ? "bg-error/10 text-error" : "bg-warn/10 text-warn")}>{r.outcome}</span>
                        <span className="text-text">{r.reviewedBy}</span>
                        <span className="text-[10px] text-muted">({r.reviewerRole})</span>
                        <span className="text-[10px] text-muted">{new Date(r.reviewedAt).toLocaleString()}</span>
                        {revoked && <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px] text-muted">{t("dossier.revokedTag")}</span>}
                        {!revoked && canActRegulatory && (
                          <button onClick={() => void doRevokeReview(r)} className="ml-auto text-[10px] text-error hover:underline">
                            {t("dossier.revokeAction")}
                          </button>
                        )}
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted">{r.notes}</p>
                    </li>
                  );
                })}
                {reviews.filter((r) => r.dossierId === selectedDossier.id).length === 0 && <p className="text-[11px] text-muted">{t("dossier.noReviews")}</p>}
              </ul>
            </div>
          )}

          {section === "submissions" && (
            <div>
              <p className="mb-2 text-[10px] text-muted">{t("dossier.submissionTrackingNotice")}</p>
              <div className="mb-3 rounded-card border border-border p-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-[10px] text-muted">{t("dossier.col.jurisdiction")}</span>
                    <select value={subJurisdiction} onChange={(e) => setSubJurisdiction(e.target.value as RegulatoryJurisdiction)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                      {selectedDossier.jurisdictions.map((j) => (
                        <option key={j} value={j}>{j}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] text-muted">{t("dossier.submissionReference")}</span>
                    <input value={subReference} onChange={(e) => setSubReference(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="mb-1 block text-[10px] text-muted">{t("dossier.reviewNotes")}</span>
                    <textarea value={subNotes} onChange={(e) => setSubNotes(e.target.value)} rows={2} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
                  </label>
                </div>
                <button onClick={() => void submitSubmission()} disabled={!canActRegulatory} className="mt-2 rounded-input border border-accent px-2 py-1 text-[11px] text-accent hover:bg-accent/10 disabled:opacity-40">
                  {t("dossier.recordSubmission")}
                </button>
              </div>
              <ul className="space-y-1">
                {submissions.filter((s) => s.dossierId === selectedDossier.id).map((s) => (
                  <li key={s.id} className="rounded-input border border-border-faint px-2 py-1.5 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-surface-2 px-1 py-0.5 text-[9px]">{s.jurisdiction}</span>
                      <span className="text-text">{s.status}</span>
                      <span className="text-[10px] text-muted">{new Date(s.submittedAt).toLocaleString()}</span>
                      {canActRegulatory && (
                        <select value={s.status} onChange={(e) => void doUpdateSubmission(s, e.target.value as RegulatoryDossierSubmission["status"])} className="ml-auto rounded-input border border-border bg-surface px-1 py-0.5 text-[10px]">
                          {DOSSIER_SUBMISSION_STATUSES.map((st) => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </li>
                ))}
                {submissions.filter((s) => s.dossierId === selectedDossier.id).length === 0 && <p className="text-[11px] text-muted">{t("dossier.noSubmissions")}</p>}
              </ul>
            </div>
          )}

          {section === "history" && (
            <div className="space-y-2">
              <div className="rounded-card border border-border-faint px-3 py-2 text-[11px]">
                <p className="mb-1 font-medium text-muted">{t("dossier.revisionChain")}</p>
                <ul className="space-y-1 text-[10px] text-muted">
                  {revisionChain.map((d) => (
                    <li key={d.id}>{t("dossier.revisionLabel", { n: d.revision })} — {d.status} — {new Date(d.createdAt).toLocaleString()}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-card border border-border-faint px-3 py-2 text-[11px]">
                <p className="mb-1 font-medium text-muted">{t("dossier.manualActionsHeading")}</p>
                <ul className="space-y-0.5 text-[10px] text-muted">
                  {/* eslint-disable i18next/no-literal-string -- "—"/"("/")" are punctuation glue between data fields, not prose */}
                  {manualActions
                    .filter((m) => m.dossierId === selectedDossier.id)
                    .map((m) => (
                      <li key={m.id}>
                        {m.action} — {m.performedBy} ({m.performedByRole}) — {new Date(m.performedAt).toLocaleString()} — {m.justification}
                      </li>
                    ))}
                  {/* eslint-enable i18next/no-literal-string */}
                  {manualActions.filter((m) => m.dossierId === selectedDossier.id).length === 0 && <li>{t("dossier.noManualActions")}</li>}
                </ul>
              </div>
              {drift && (
                <div className="rounded-card border border-border-faint px-3 py-2 text-[11px]">
                  <p className="mb-1 font-medium text-muted">{t("dossier.requirementDrift")}</p>
                  {!hasDrift ? (
                    <p className="text-[10px] text-muted">{t("dossier.noDrift")}</p>
                  ) : (
                    <ul className="space-y-0.5 text-[10px] text-muted">
                      {drift.newRequirementCodes.length > 0 && <li>{t("dossier.driftNew", { list: drift.newRequirementCodes.join(", ") })}</li>}
                      {drift.removedRequirementCodes.length > 0 && <li>{t("dossier.driftRemoved", { list: drift.removedRequirementCodes.join(", ") })}</li>}
                      {drift.changedRuleVersionCodes.length > 0 && <li>{t("dossier.driftVersion", { list: drift.changedRuleVersionCodes.join(", ") })}</li>}
                      {drift.changedMandatoryStatusCodes.length > 0 && <li>{t("dossier.driftMandatory", { list: drift.changedMandatoryStatusCodes.join(", ") })}</li>}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {section === "audit" && (
            <ul className="space-y-1">
              {dossierAuditLog.map((e) => (
                <li key={e.id} className="rounded-input border border-border-faint px-2 py-1.5 text-[10px] text-muted">
                  <span className="text-text">{e.action}</span> — {e.detail} — {new Date(e.at).toLocaleString()}
                </li>
              ))}
              {dossierAuditLog.length === 0 && <p className="text-[11px] text-muted">{t("dossier.noAuditEvents")}</p>}
            </ul>
          )}
        </div>
      )}

      {creating && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-6" role="dialog" aria-modal="true" aria-label={t("dossier.newDossier")}>
          <div className="my-auto w-[36rem] max-w-full rounded-card border border-border bg-surface shadow-xl">
            <h2 className="border-b border-border px-5 py-3 text-[14px] font-medium text-text">{t("dossier.newDossier")}</h2>
            <div className="space-y-2 px-5 py-4">
              <label className="block">
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.dossierCode")}</span>
                <input value={draftCode} onChange={(e) => setDraftCode(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.dossierTitle")}</span>
                <input value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.formulaVersion")}</span>
                <select value={draftVersionId} onChange={(e) => setDraftVersionId(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                  <option value="">{t("dossier.selectVersion")}</option>
                  {versions.map((v) => (
                    <option key={v.id} value={v.id}>{t("dossier.versionOption", { n: v.versionNumber })}</option>
                  ))}
                </select>
                {versions.length === 0 && <p className="mt-1 text-[10px] text-warn">{t("dossier.needSavedVersion")}</p>}
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.packagingSku")}</span>
                <select value={draftSku} onChange={(e) => setDraftSku(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]">
                  <option value="">{t("dossier.noPackagingSku")}</option>
                  {formulation.targetSkuCodes.map((sku) => (
                    <option key={sku} value={sku}>{sku}</option>
                  ))}
                </select>
              </label>
              <div>
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.jurisdictions")}</span>
                <div className="flex flex-wrap gap-2">
                  {REGULATORY_JURISDICTIONS.map((j) => (
                    <label key={j} className="flex items-center gap-1 text-[10px]">
                      <input
                        type="checkbox"
                        checked={draftJurisdictions.includes(j)}
                        onChange={(e) => setDraftJurisdictions((prev) => (e.target.checked ? [...prev, j] : prev.filter((x) => x !== j)))}
                      />
                      {j}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
              <button onClick={() => setCreating(false)} className="rounded-input border border-border px-3 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-text">
                {t("common:actions.cancel")}
              </button>
              <button onClick={() => void submitCreate()} disabled={createBusy} className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
                {t("common:actions.save")}
              </button>
            </div>
          </div>
        </div>
      )}

      {replacingEvidence && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-6" role="dialog" aria-modal="true" aria-label={t("dossier.replaceAction")}>
          <div className="my-auto w-[36rem] max-w-full rounded-card border border-border bg-surface shadow-xl">
            <h2 className="border-b border-border px-5 py-3 text-[14px] font-medium text-text">{t("dossier.replaceEvidenceHeading", { title: replacingEvidence.title })}</h2>
            <div className="space-y-2 px-5 py-4">
              <p className="text-[10px] text-muted">{t("dossier.replaceImmutableNotice")}</p>
              <label className="block">
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.evidenceTitle")}</span>
                <input value={replaceTitle} onChange={(e) => setReplaceTitle(e.target.value)} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.replacementReason")}</span>
                <textarea value={replaceReason} onChange={(e) => setReplaceReason(e.target.value)} rows={2} className="w-full rounded-input border border-border bg-surface px-1.5 py-1 text-[11px]" />
              </label>
              <div>
                <span className="mb-1 block text-[10px] text-muted">{t("dossier.newAttachment")}</span>
                <AttachmentField formulationId={formulation.id} attachments={replaceAttachments} onChange={setReplaceAttachments} t={t} />
              </div>
              <p className="text-[10px] text-warn">{t("dossier.replaceLinksNotice")}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
              <button onClick={() => setReplacingEvidence(null)} className="rounded-input border border-border px-3 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-text">
                {t("common:actions.cancel")}
              </button>
              <button onClick={() => void submitReplace()} className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90">
                {t("dossier.confirmReplace")}
              </button>
            </div>
          </div>
        </div>
      )}

      {importing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-6" role="dialog" aria-modal="true" aria-label={t("dossier.importEvidence")}>
          <div className="my-auto w-[42rem] max-w-full rounded-card border border-border bg-surface shadow-xl">
            <h2 className="border-b border-border px-5 py-3 text-[14px] font-medium text-text">{t("dossier.importEvidence")}</h2>
            <div className="space-y-2 px-5 py-4">
              <div className="flex gap-1">
                {IMPORT_FORMATS.map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => {
                      setImportFormat(fmt);
                      setImportPreview(null);
                      setImportError(null);
                    }}
                    className={cn("rounded px-2 py-1 text-[11px]", importFormat === fmt ? "bg-accent/10 font-medium text-accent" : "text-muted hover:bg-surface-2")}
                  >
                    {fmt.toUpperCase()}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted">{t("dossier.importHint", { headers: EVIDENCE_IMPORT_HEADERS.join(", ") })}</p>
              {importFormat !== "excel" ? (
                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={10}
                  aria-label={t("dossier.importEvidence")}
                  className="w-full rounded-input border border-border bg-surface px-2 py-1.5 font-mono text-[11px] text-text outline-none focus:border-accent"
                />
              ) : (
                <input type="file" accept=".xlsx" aria-label={t("dossier.importExcelFile")} onChange={(e) => setImportFile(e.target.files?.[0] ?? null)} className="text-[11px]" />
              )}
              <button
                onClick={() => void (importFormat === "excel" ? previewExcel() : previewJsonOrCsv())}
                className="rounded-input border border-border px-2 py-1 text-[11px] text-muted hover:bg-surface-2"
              >
                {t("dossier.previewImport")}
              </button>
              {importError && <p className="text-[12px] text-error">{importError}</p>}
              {importPreview && (
                <div className="rounded-input border border-border-faint px-2 py-1.5 text-[11px]">
                  <p className="text-success">{t("dossier.previewValidCount", { count: importPreview.valid.length })}</p>
                  {importPreview.duplicates > 0 && <p className="text-muted">{t("dossier.previewDuplicateCount", { count: importPreview.duplicates })}</p>}
                  {importPreview.errors.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-error">
                      {importPreview.errors.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <p className="text-[10px] text-muted">{t("dossier.importUnverifiedNotice")}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
              <button onClick={() => setImporting(false)} className="rounded-input border border-border px-3 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-text">
                {t("common:actions.cancel")}
              </button>
              <button onClick={() => void commitImportEvidence()} disabled={!importPreview || importPreview.valid.length === 0} className="rounded-input bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:opacity-90 disabled:opacity-40">
                {t("dossier.commitImport")}
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="mt-4 flex items-center gap-1 text-[9px] text-muted">
        <RotateCcw size={9} /> {t("dossier.notLegalAdvice")}
      </p>
    </div>
  );
}

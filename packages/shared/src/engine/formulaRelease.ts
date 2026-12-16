/**
 * ECO-03.007 — the formula release package FormuLab sends to the ERP (contract v1 `formula_release`).
 *
 * Built only from a saved version that a named person approved for production, whose stored content
 * digest still verifies and is the digest that person approved. Every line is mapped to an ERP material
 * through an active crosswalk (never by name); decimals are normalised to the contract pattern; the
 * percentages must total exactly 100. `content_sha256` is the SHA-256 of the canonical JSON (sorted keys,
 * no whitespace, UTF-8) of `{product, source, basis, lines}` exactly as sent, and the approval evidence
 * carries the same digest. The release id is derived from the company and the version, so the same
 * version always yields the same release (the ERP imports idempotently by release_id). A later version
 * supersedes an earlier release by naming it.
 */
import Decimal from "decimal.js";
import type { FormulationVersion, ApprovalRecord } from "../schemas/formulation";
import { canonicalizeForFingerprint, sha256Hex } from "./datasetManifestBuilder";
import { verifyVersionContentHash } from "./versionContentHash";

export interface ErpRef {
  id: string;
  code: string;
}
export interface ReleaseActor {
  user_id: string;
  display_name: string;
  role?: string;
}
export interface ReleaseArtifact {
  artifact_id: string;
  media_type: string;
  byte_size: number;
  content_sha256: string;
  file_name: string;
  kind?: string;
  /** Contract 1.7.0 (optional). */
  language?: string;
  revision_date?: string;
}

export interface FormulaReleaseInput {
  /** The ERP company UUID (feed binding). */
  companyId: string;
  product: ErpRef;
  formulation: { id: string; code: string };
  version: FormulationVersion;
  approval: ApprovalRecord;
  /** The approver as the ERP knows people (IdP subject). */
  approver: ReleaseActor;
  /** FormuLab material code → ERP material, from active crosswalks only. */
  materialRefs: Record<string, ErpRef>;
  artifacts?: ReleaseArtifact[];
  supersedesReleaseId?: string;
  shelfLifeDays?: number;
  approvedClaims?: string[];
  releasedAt: string;
}

export type FormulaReleaseResult =
  | { ok: true; release: Record<string, unknown>; releaseDigest: string; versionDigest: string }
  | { ok: false; issues: string[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE = /^[A-Za-z0-9][A-Za-z0-9_.:/-]*$/;
const TS = (s: string) => new Date(s).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Plain decimal without exponent or trailing zeros ("12.50" → "12.5", "0.000001" stays). */
export function contractDecimal(v: string | number): string {
  const s = new Decimal(v).toFixed();
  return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
}

/** Stable release id: the same company and version always give the same UUID. */
export async function releaseIdFor(companyId: string, versionId: string): Promise<string> {
  const h = await sha256Hex(`formulab-release:${companyId}:${versionId}`);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function buildFormulaRelease(input: FormulaReleaseInput): Promise<FormulaReleaseResult> {
  const issues: string[] = [];
  const { version, approval } = input;
  if (approval.versionId !== version.id) issues.push("The approval record is for another version.");
  if (approval.status !== "production_approved" || (approval.decision ?? "approved") !== "approved") issues.push("Only a version approved for production can be released.");
  const check = await verifyVersionContentHash(version);
  if (check !== "valid") issues.push(`The version's stored content digest is ${check}; it cannot be released.`);
  const versionDigest = version.contentHash?.digest ?? "";
  if (!approval.versionContentHash || approval.versionContentHash.digest !== versionDigest) issues.push("The approval is not bound to this version's content digest.");
  if (!UUID.test(input.approver.user_id)) issues.push("The approver has no company identity (IdP subject); link their account first.");
  if (!UUID.test(input.companyId)) issues.push("The ERP company is not known (connect the ERP feed first).");
  if (!UUID.test(input.product.id) || !CODE.test(input.product.code)) issues.push("The product has no active ERP crosswalk.");
  if (!CODE.test(input.formulation.code)) issues.push("The formulation code does not meet the contract's code pattern.");
  if (input.supersedesReleaseId !== undefined && !UUID.test(input.supersedesReleaseId)) issues.push("The superseded release id is not a UUID.");

  let total = new Decimal(0);
  const lines = version.lines.map((line, i) => {
    const ref = line.materialCode ? input.materialRefs[line.materialCode] : undefined;
    if (!ref) issues.push(`Line ${line.lineNumber ?? i + 1} (${line.materialCode ?? line.displayName}) has no active ERP crosswalk; materials are never matched by name.`);
    let percent = "0";
    try {
      const d = new Decimal(line.percent);
      if (d.isNegative()) issues.push(`Line ${line.lineNumber ?? i + 1} has a negative percentage.`);
      total = total.plus(d);
      percent = contractDecimal(line.percent);
    } catch {
      issues.push(`Line ${line.lineNumber ?? i + 1} has no numeric percentage.`);
    }
    return {
      material: ref ?? { id: "", code: "" },
      source_material_id: line.materialId ?? line.materialCode ?? line.id,
      percent,
      ...(line.phase ? { phase: line.phase.slice(0, 40) } : {}),
      sequence: i + 1,
    };
  });
  if (!lines.length) issues.push("The version has no lines.");
  if (!total.equals(100)) issues.push(`The percentages total ${total.toFixed()}, not 100.`);
  if (issues.length) return { ok: false, issues };

  const source = {
    system: "formulab",
    formula_id: input.formulation.id,
    formula_code: input.formulation.code,
    version_id: version.id,
    version_number: version.versionNumber,
    version_content_sha256: versionDigest,
    ...(input.supersedesReleaseId ? { supersedes_release_id: input.supersedesReleaseId } : {}),
  };
  const basis = { value: contractDecimal(version.basisBatchKg), unit: "kg" };
  const releaseDigest = await sha256Hex(canonicalizeForFingerprint({ product: input.product, source, basis, lines }));
  const release = {
    release_id: await releaseIdFor(input.companyId, version.id),
    company_id: input.companyId,
    product: input.product,
    source,
    status: "production_approved",
    basis,
    lines,
    ...(input.shelfLifeDays ? { shelf_life_days: input.shelfLifeDays } : {}),
    ...(input.approvedClaims?.length ? { approved_claims: input.approvedClaims.map((c) => c.slice(0, 300)) } : {}),
    ...(input.artifacts?.length ? { artifacts: input.artifacts } : {}),
    content_sha256: releaseDigest,
    approval: {
      decision: "approved",
      approver: input.approver,
      decided_at: TS(approval.approvedAt),
      content_sha256: releaseDigest,
      reason: approval.justification.slice(0, 2000),
      source_approval_id: approval.id,
    },
    released_at: TS(input.releasedAt),
  };
  return { ok: true, release, releaseDigest, versionDigest };
}

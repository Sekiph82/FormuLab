/**
 * ECO-03.011 — a production-approved version reaches FormuLab Server so it can be released to the ERP.
 *
 * The desktop approves a version locally (readiness gates, password re-entry). Releasing it needs the
 * version and that approval on the server, where `FormulaReleases.prepare` reads them. The person who
 * publishes must hold production-approval authority on the server and is recorded as the approver of
 * record: the server stamps its own user (and so the company IdP subject) and keeps the desktop's
 * approval only as `localApproval` traceability. The version is write-once and its digest must verify;
 * publishing again is a no-op, and a different version under the same id is refused.
 */
import type { Pool } from "pg";
import { APPROVAL_AUTHORITY, type FormulationVersion } from "@formulab/shared";
import type { ServerUser } from "../auth/service";
import { FormulationStore, StoreError } from "../db/stores";

export interface PublishInput {
  formulation?: { id?: unknown; code?: unknown; name?: unknown };
  version?: FormulationVersion;
  approval?: Record<string, unknown>;
}

export async function publishApprovedVersion(pool: Pool, companyId: string, user: ServerUser, input: PublishInput) {
  if (!(APPROVAL_AUTHORITY.production_approved as readonly string[]).includes(user.role)) {
    throw new StoreError("forbidden", "Only a production approver can publish an approved version for release.");
  }
  const { formulation, version, approval } = input ?? {};
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
  const fid = str(formulation?.id);
  if (!fid || !str(formulation?.code)) throw new StoreError("invalid_formulation", "Send the formulation's id and code.");
  if (!version || typeof version !== "object" || version.formulationId !== fid || !str(version.id)) throw new StoreError("invalid_version", "The version does not belong to this formulation.");
  if (!approval || approval.formulationId !== fid || approval.versionId !== version.id || !str(approval.id)) throw new StoreError("invalid_approval", "The approval is not for this version.");
  if (approval.status !== "production_approved" || (approval.decision ?? "approved") !== "approved") throw new StoreError("not_approved", "Only a version approved for production can be published for release.");

  const store = new FormulationStore(pool, companyId);
  await store.putFormulation(fid, { id: fid, code: formulation!.code, name: str(formulation!.name) ?? formulation!.code }, user.id);
  const have = await pool.query("SELECT content_sha256 FROM formulation_versions WHERE company_id=$1 AND id=$2", [companyId, version.id]);
  if (!have.rowCount) await store.addVersion(version, user.id);
  else if (have.rows[0].content_sha256 !== version.contentHash?.digest) throw new StoreError("version_exists", "A different version with this id is already on the server.");

  const existing = await pool.query("SELECT body FROM approval_records WHERE company_id=$1 AND id=$2", [companyId, approval.id]);
  if (existing.rowCount) return { formulationId: fid, versionId: version.id, approval: existing.rows[0].body, published: false };
  const bound = await store.addApproval({
    ...approval,
    id: approval.id as string,
    formulationId: fid,
    versionId: version.id,
    approvedBy: user.id,
    approvedByRole: user.role,
    publishedAt: new Date().toISOString(),
    localApproval: { approvedBy: approval.approvedBy, approvedByRole: approval.approvedByRole, approvedAt: approval.approvedAt },
  });
  await store.appendAudit(fid, { type: "approval_published", versionId: version.id, approvalId: approval.id, actor: user.id, at: new Date().toISOString() });
  return { formulationId: fid, versionId: version.id, approval: bound, published: true };
}

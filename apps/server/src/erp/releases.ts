/**
 * ECO-03.007 — formula release packages to the ERP (`POST /api/v1/ecosystem/formula-releases`).
 *
 * Built by the shared `buildFormulaRelease` from what the server holds: the saved version, its latest
 * approval record (must be a production approval bound to the version's digest), the approver's IdP
 * subject, active crosswalks from the ERP feed (product and every material; never names), the release
 * artifacts already in ERP storage (the approved SDS), and the release this one supersedes (the
 * formulation's previous release, unless the caller names one). The release row is immutable; sending,
 * import, refusal and revocation are events. The ERP imports idempotently by release_id and requires its
 * own independent production approval for the draft recipe it creates.
 */
import type { Pool } from "pg";
import { buildFormulaRelease, type ErpRef, type FormulationVersion, type ApprovalRecord } from "@formulab/shared";
import type { ErpClient } from "./client";
import type { ServerUser } from "../auth/service";
import { StoreError, tx } from "../db/stores";
import { ErpArtifacts } from "./artifacts";

export class ReleaseRefused extends Error {
  constructor(readonly issues: string[]) {
    super("The version cannot be released to the ERP.");
  }
}

const STATE_OF: Record<string, string> = { prepared: "pending", send_failed: "pending", imported: "imported", refused: "refused", revoked: "revoked" };
/** Events that record information without changing what happened to the release itself. */
const NOTE_EVENTS = new Set(["pilot_feedback", "erp_decision"]);
export const PILOT_OUTCOMES = ["passed", "passed_with_deviations", "failed"] as const;
export const ERP_DECISIONS = ["approved", "rejected"] as const;

export class FormulaReleases {
  constructor(private readonly pool: Pool, private readonly companyId: string, private readonly client?: ErpClient) {}

  private async crosswalks(entity: string): Promise<Map<string, ErpRef>> {
    const r = await this.pool.query(
      `SELECT data FROM erp_projections WHERE company_id=$1 AND entity='crosswalk' AND op='upsert'
         AND data->>'entity'=$2 AND data->>'system'='formulab' AND data->>'status'='active'`,
      [this.companyId, entity],
    );
    return new Map(r.rows.map((x) => [x.data.external_id as string, { id: x.data.erp_id as string, code: x.data.erp_code as string }]));
  }

  async prepare(versionId: string, actor: ServerUser, opts: { supersedesReleaseId?: string; shelfLifeDays?: number; approvedClaims?: string[] } = {}) {
    const existing = await this.pool.query("SELECT release_id FROM formula_releases WHERE company_id=$1 AND version_id=$2", [this.companyId, versionId]);
    if (existing.rowCount) return (await this.get(existing.rows[0].release_id))!;
    const v = await this.pool.query("SELECT body FROM formulation_versions WHERE company_id=$1 AND id=$2", [this.companyId, versionId]);
    if (!v.rowCount) throw new StoreError("unknown_version", "No such saved version.");
    const version = v.rows[0].body as FormulationVersion;
    const f = await this.pool.query("SELECT body FROM formulations WHERE company_id=$1 AND id=$2", [this.companyId, version.formulationId]);
    const formulation = { id: version.formulationId, code: (f.rows[0]?.body?.code as string | undefined) ?? "" };
    // The latest decision on the version counts.
    const a = await this.pool.query("SELECT body FROM approval_records WHERE company_id=$1 AND version_id=$2 ORDER BY created_at DESC LIMIT 1", [this.companyId, versionId]);
    if (!a.rowCount) throw new ReleaseRefused(["The version has no approval record."]);
    const approval = a.rows[0].body as ApprovalRecord;
    const u = await this.pool.query("SELECT idp_subject, display_name, role FROM users WHERE id=$1 AND company_id=$2", [approval.approvedBy, this.companyId]);
    const approver = { user_id: (u.rows[0]?.idp_subject as string | undefined) ?? "", display_name: (u.rows[0]?.display_name as string | undefined) ?? approval.approvedBy, role: approval.approvedByRole ?? u.rows[0]?.role };
    const st = await this.pool.query("SELECT erp_company_id FROM erp_sync_state WHERE company_id=$1", [this.companyId]);
    const products = await this.crosswalks("product");
    const product = products.get(formulation.code) ?? products.get(formulation.id) ?? { id: "", code: "" };
    let supersedes = opts.supersedesReleaseId;
    if (!supersedes) {
      const prev = await this.pool.query(
        `SELECT r.release_id FROM formula_releases r WHERE r.company_id=$1 AND r.formulation_id=$2
           AND NOT EXISTS (SELECT 1 FROM formula_release_events e WHERE e.release_id=r.release_id AND e.event IN ('refused','revoked'))
         ORDER BY r.created_at DESC LIMIT 1`,
        [this.companyId, version.formulationId],
      );
      supersedes = prev.rows[0]?.release_id;
    }
    const built = await buildFormulaRelease({
      companyId: (st.rows[0]?.erp_company_id as string | undefined) ?? "",
      product,
      formulation,
      version,
      approval,
      approver,
      materialRefs: Object.fromEntries(await this.crosswalks("material")),
      artifacts: await new ErpArtifacts(this.pool, this.companyId).forVersion(versionId),
      supersedesReleaseId: supersedes,
      shelfLifeDays: opts.shelfLifeDays,
      approvedClaims: opts.approvedClaims,
      releasedAt: new Date().toISOString(),
    });
    if (!built.ok) throw new ReleaseRefused(built.issues);
    const releaseId = built.release.release_id as string;
    await tx(this.pool, async (c) => {
      await c.query(
        "INSERT INTO formula_releases (release_id, company_id, formulation_id, version_id, supersedes, release, release_sha256, version_sha256, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [releaseId, this.companyId, version.formulationId, versionId, supersedes ?? null, JSON.stringify(built.release), built.releaseDigest, built.versionDigest, actor.id],
      );
      await c.query("INSERT INTO formula_release_events (release_id, event, detail, actor) VALUES ($1,'prepared',$2,$3)", [
        releaseId, JSON.stringify({ message: `release digest ${built.releaseDigest} produced from approved version digest ${built.versionDigest}` }), actor.id,
      ]);
    });
    await this.send(releaseId);
    return (await this.get(releaseId))!;
  }

  /** Send (or resend) a pending release; the ERP replays by release_id. */
  async send(releaseId: string) {
    const rel = await this.get(releaseId);
    if (!rel || rel.state !== "pending" || !this.client) return;
    let event = "send_failed";
    let detail: unknown;
    try {
      const res = await this.client.request("POST", "/api/v1/ecosystem/formula-releases", rel.release);
      if (res.status >= 200 && res.status < 300) [event, detail] = ["imported", res.body];
      else if (res.status === 429 || res.status >= 500 || res.status === 401 || res.body?.retryable === true) detail = { status: res.status, code: res.body?.code };
      else [event, detail] = ["refused", res.body ?? { status: res.status }];
    } catch (e) {
      detail = { error: e instanceof Error ? e.message : String(e) };
    }
    await this.pool.query("INSERT INTO formula_release_events (release_id, event, detail, actor) VALUES ($1,$2,$3,'system')", [releaseId, event, JSON.stringify(detail ?? null)]);
  }

  async retryPending() {
    const r = await this.pool.query(
      `SELECT r.release_id FROM formula_releases r WHERE r.company_id=$1 AND
         (SELECT e.event FROM formula_release_events e WHERE e.release_id=r.release_id ORDER BY e.seq DESC LIMIT 1) IN ('prepared','send_failed')`,
      [this.companyId],
    );
    for (const { release_id } of r.rows) await this.send(release_id);
  }

  /** FormuLab stops using a release. Contract v1 has no revocation message: the ERP learns of it from the
   *  release that supersedes it, or from its own staff. */
  async revoke(releaseId: string, actor: ServerUser, reason: string) {
    const rel = await this.get(releaseId);
    if (!rel) throw new StoreError("unknown_release", "No such release.");
    if (rel.state === "revoked") throw new StoreError("already_revoked", "This release is already revoked.");
    if (!reason.trim()) throw new StoreError("reason_required", "Give the reason for revoking the release.");
    await this.pool.query("INSERT INTO formula_release_events (release_id, event, detail, actor) VALUES ($1,'revoked',$2,$3)", [releaseId, JSON.stringify({ reason: reason.slice(0, 2000) }), actor.id]);
    return (await this.get(releaseId))!;
  }

  /** ECO-03.008: pilot feedback, or the ERP staff's decision on the imported draft recipe, recorded by hand
   *  (neither is in contract v1). */
  async note(releaseId: string, actor: ServerUser, kind: "pilot_feedback" | "erp_decision", input: { outcome: string; notes?: string; batchCode?: string; decidedBy?: string; decidedAt?: string }) {
    const rel = await this.get(releaseId);
    if (!rel) throw new StoreError("unknown_release", "No such release.");
    const allowed: readonly string[] = kind === "pilot_feedback" ? PILOT_OUTCOMES : ERP_DECISIONS;
    if (!allowed.includes(input.outcome)) throw new StoreError("invalid_outcome", `outcome must be one of ${allowed.join(", ")}.`);
    if (input.outcome !== "passed" && input.outcome !== "approved" && !input.notes?.trim()) throw new StoreError("reason_required", "Describe the deviation, failure or rejection.");
    const detail = { source: "recorded in FormuLab", outcome: input.outcome, notes: input.notes?.slice(0, 4000), batchCode: input.batchCode?.slice(0, 100), decidedBy: input.decidedBy?.slice(0, 200), decidedAt: input.decidedAt };
    await this.pool.query("INSERT INTO formula_release_events (release_id, event, detail, actor) VALUES ($1,$2,$3,$4)", [releaseId, kind, JSON.stringify(detail), actor.id]);
    return (await this.get(releaseId))!;
  }

  async get(releaseId: string) {
    const r = await this.pool.query("SELECT * FROM formula_releases WHERE company_id=$1 AND release_id=$2", [this.companyId, releaseId]);
    if (!r.rowCount) return undefined;
    const ev = await this.pool.query("SELECT event, detail, actor, at FROM formula_release_events WHERE release_id=$1 ORDER BY seq", [releaseId]);
    const events = ev.rows.map((e) => ({ event: e.event as string, detail: e.detail, actor: e.actor as string, at: (e.at as Date).toISOString() }));
    const superseded = await this.pool.query("SELECT release_id FROM formula_releases WHERE supersedes=$1", [releaseId]);
    const x = r.rows[0];
    const erp = await this.fromErp(releaseId);
    return {
      releaseId: x.release_id as string, formulationId: x.formulation_id as string, versionId: x.version_id as string, supersedes: x.supersedes as string | null,
      supersededBy: (superseded.rows[0]?.release_id as string | undefined) ?? null, release: x.release, releaseSha256: x.release_sha256 as string, versionSha256: x.version_sha256 as string,
      state: STATE_OF[events.filter((e) => !NOTE_EVENTS.has(e.event)).slice(-1)[0]?.event ?? "prepared"], events, erp,
    };
  }

  /**
   * ECO-03.016 (contract 1.7.0): what the ERP published about this release, matched only by the echoed
   * release_id: its approved pilot batch results (immutable, newest first) and its latest decision on the
   * imported draft recipe (with any QA pilot waiver). Read from the projections each time, so a newer ERP
   * version replaces an older one and nothing is copied; history stays in erp_projection_history.
   * A pilot result is production evidence from the ERP, not a FormuLab laboratory result.
   */
  private async fromErp(releaseId: string) {
    const r = await this.pool.query(
      `SELECT entity, record_id, version, committed_at, data FROM erp_projections
        WHERE company_id=$1 AND op='upsert' AND entity IN ('pilot_batch_result','formula_release_decision') AND data->>'release_id'=$2
        ORDER BY committed_at DESC NULLS LAST, sequence DESC`,
      [this.companyId, releaseId],
    );
    const shape = (x: Record<string, any>) => ({ recordId: x.record_id as string, version: x.version as number, committedAt: x.committed_at ? new Date(x.committed_at).toISOString() : null, data: x.data });
    return {
      pilotResults: r.rows.filter((x) => x.entity === "pilot_batch_result").map(shape),
      decision: r.rows.filter((x) => x.entity === "formula_release_decision").map(shape)[0] ?? null,
    };
  }

  /** ECO-03.016: ERP pilot results and decisions whose release_id is not a release of this company. They
   *  are kept as received and never attached to a release by name or product. */
  async unmatchedFromErp() {
    const r = await this.pool.query(
      `SELECT p.entity, p.record_id, p.data->>'release_id' AS release_id FROM erp_projections p
        WHERE p.company_id=$1 AND p.op='upsert' AND p.entity IN ('pilot_batch_result','formula_release_decision')
          AND NOT EXISTS (SELECT 1 FROM formula_releases f WHERE f.company_id=$1 AND f.release_id::text = p.data->>'release_id')
        ORDER BY p.sequence`,
      [this.companyId],
    );
    return r.rows.map((x) => ({ entity: x.entity as string, recordId: x.record_id as string, releaseId: (x.release_id as string | null) ?? null }));
  }

  async list(formulationId?: string) {
    const r = await this.pool.query(`SELECT release_id FROM formula_releases WHERE company_id=$1 ${formulationId ? "AND formulation_id=$2" : ""} ORDER BY created_at DESC`, formulationId ? [this.companyId, formulationId] : [this.companyId]);
    return Promise.all(r.rows.map((x) => this.get(x.release_id)));
  }
}

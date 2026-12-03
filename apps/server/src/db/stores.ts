/**
 * ECO-02.003 — PostgreSQL stores for the FormuLab Server: masterdata records with full revision
 * history, formulations with write-once content-hashed versions, approvals, audit events and jobs.
 * Rules mirror the desktop backend; the database also enforces immutability with triggers.
 */
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { MASTERDATA_COLLECTIONS, verifyVersionContentHash, type FormulationVersion } from "@formulab/shared";
import { assertSameSubmission, type JobStore } from "../jobs/store";
import type { Job, JobResult } from "../jobs/types";
import { sha256Json } from "../jobs/digest";

export class StoreError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

const KNOWN = new Set<string>(MASTERDATA_COLLECTIONS);

export async function tx<T>(pool: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

export interface EditConflict {
  conflictId: string;
  baseRevision: number;
  currentRevision: number;
  current: unknown;
}
export type PutResult = { revision: number } | { conflict: EditConflict };

/** Shared by records and drafts: keep a write made against an older revision as a conflict branch. */
async function keepConflict(c: PoolClient, companyId: string, collection: string, key: string, base: number, current: number, body: unknown, currentBody: unknown, actor: string): Promise<{ conflict: EditConflict }> {
  const id = randomUUID();
  await c.query(
    "INSERT INTO record_conflicts (id, company_id, collection, record_key, base_revision, current_revision, body, written_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [id, companyId, collection, key, base, current, JSON.stringify(body), actor],
  );
  return { conflict: { conflictId: id, baseRevision: base, currentRevision: current, current: currentBody } };
}

export async function nextFreeRevision(c: PoolClient, companyId: string, collection: string, key: string): Promise<number> {
  const r = await c.query("SELECT COALESCE(max(revision), 0) + 1 AS n FROM record_revisions WHERE company_id=$1 AND collection=$2 AND record_key=$3", [companyId, collection, key]);
  return r.rows[0].n as number;
}

export const ABANDONED_JOB_ERROR = "The server stopped while this job was running; submit it again.";

/** Collection name under which draft conflicts are kept; key is `<formulationId>/<ownerId>`. */
export const DRAFTS = "formulation_drafts";

export class RecordStore {
  constructor(private readonly pool: Pool, private readonly companyId: string) {}

  /** Insert or revise one record. With `baseRevision` (0 = new record) a write against an older
   *  revision is not applied: it is kept as a conflict branch and returned. Append-only collections
   *  refuse a second write of the same key. */
  async put(collection: string, key: string, body: unknown, actor: string, baseRevision?: number): Promise<PutResult> {
    if (!KNOWN.has(collection)) throw new StoreError("unknown_collection", `${collection} is not a FormuLab collection`);
    if (!key.trim()) throw new StoreError("missing_key", "record key is required");
    return tx(this.pool, (c) => this.write(c, collection, key, body, actor, baseRevision));
  }

  private async write(c: PoolClient, collection: string, key: string, body: unknown, actor: string, baseRevision?: number): Promise<PutResult> {
    const cur = await c.query("SELECT revision, body FROM records WHERE company_id=$1 AND collection=$2 AND record_key=$3 FOR UPDATE", [this.companyId, collection, key]);
    const current = cur.rowCount ? (cur.rows[0].revision as number) : 0;
    if (cur.rowCount) {
      const appendOnly = await c.query("SELECT 1 FROM append_only_collections WHERE collection=$1", [collection]);
      if (appendOnly.rowCount) throw new StoreError("append_only", `${collection} record ${key} already exists; add a new record instead`);
    }
    if (baseRevision !== undefined && baseRevision !== current) {
      return keepConflict(c, this.companyId, collection, key, baseRevision, current, body, cur.rows[0]?.body ?? null, actor);
    }
    // A record removed by a migration rollback keeps its history; numbering continues after it.
    const revision = cur.rowCount ? current + 1 : (await nextFreeRevision(c, this.companyId, collection, key));
    if (cur.rowCount) {
      await c.query("UPDATE records SET revision=$4, body=$5, updated_by=$6, updated_at=now() WHERE company_id=$1 AND collection=$2 AND record_key=$3", [this.companyId, collection, key, revision, JSON.stringify(body), actor]);
    } else {
      await c.query("INSERT INTO records (company_id, collection, record_key, revision, body, updated_by) VALUES ($1,$2,$3,$4,$5,$6)", [this.companyId, collection, key, revision, JSON.stringify(body), actor]);
    }
    await c.query("INSERT INTO record_revisions (company_id, collection, record_key, revision, body, written_by) VALUES ($1,$2,$3,$4,$5,$6)", [this.companyId, collection, key, revision, JSON.stringify(body), actor]);
    return { revision };
  }

  async get(collection: string, key: string): Promise<{ body: unknown; revision: number } | undefined> {
    const r = await this.pool.query("SELECT body, revision FROM records WHERE company_id=$1 AND collection=$2 AND record_key=$3", [this.companyId, collection, key]);
    return r.rows[0];
  }

  async list(collection: string): Promise<unknown[]> {
    const r = await this.pool.query("SELECT body FROM records WHERE company_id=$1 AND collection=$2 ORDER BY record_key", [this.companyId, collection]);
    return r.rows.map((x) => x.body);
  }

  async history(collection: string, key: string): Promise<Array<{ revision: number; body: unknown; written_by: string }>> {
    const r = await this.pool.query("SELECT revision, body, written_by FROM record_revisions WHERE company_id=$1 AND collection=$2 AND record_key=$3 ORDER BY revision", [this.companyId, collection, key]);
    return r.rows;
  }

  /** Conflict branches of one record (or draft) that nobody has applied or discarded yet. */
  async openConflicts(collection: string, key: string) {
    const r = await this.pool.query(
      `SELECT c.id, c.base_revision, c.current_revision, c.body, c.written_by, c.written_at FROM record_conflicts c
        LEFT JOIN record_conflict_resolutions r ON r.conflict_id = c.id
        WHERE c.company_id=$1 AND c.collection=$2 AND c.record_key=$3 AND r.conflict_id IS NULL ORDER BY c.written_at`,
      [this.companyId, collection, key],
    );
    return r.rows.map((x) => ({ conflictId: x.id, baseRevision: x.base_revision, currentRevision: x.current_revision, body: x.body, writtenBy: x.written_by, writtenAt: (x.written_at as Date).toISOString() }));
  }

  /** Apply a record conflict branch as the next revision (against the revision the resolver has seen)
   *  or discard it. Either way the branch and the decision stay on record. */
  async resolveConflict(collection: string, key: string, conflictId: string, resolution: "applied" | "discarded", actor: string, baseRevision: number): Promise<PutResult | { discarded: true }> {
    return tx(this.pool, async (c) => {
      const row = await c.query(
        "SELECT body FROM record_conflicts WHERE id=$1 AND company_id=$2 AND collection=$3 AND record_key=$4",
        [conflictId, this.companyId, collection, key],
      );
      if (!row.rowCount) throw new StoreError("unknown_conflict", "No such conflict for this record.");
      const done = await c.query("SELECT 1 FROM record_conflict_resolutions WHERE conflict_id=$1 FOR UPDATE", [conflictId]);
      if (done.rowCount) throw new StoreError("already_resolved", "This conflict has already been resolved.");
      if (resolution === "discarded") {
        await c.query("INSERT INTO record_conflict_resolutions (conflict_id, company_id, resolution, resolved_by) VALUES ($1,$2,'discarded',$3)", [conflictId, this.companyId, actor]);
        return { discarded: true as const };
      }
      const written = collection === DRAFTS ? await writeDraft(c, this.companyId, key, row.rows[0].body, actor, baseRevision) : await this.write(c, collection, key, row.rows[0].body, actor, baseRevision);
      if ("conflict" in written) throw new StoreError("stale_base", "The record changed again; read it and resolve against the latest revision.");
      await c.query("INSERT INTO record_conflict_resolutions (conflict_id, company_id, resolution, revision, resolved_by) VALUES ($1,$2,'applied',$3,$4)", [conflictId, this.companyId, written.revision, actor]);
      return written;
    });
  }
}

/** Draft key `<formulationId>/<ownerId>`; only the owner may write it. */
async function writeDraft(c: PoolClient, companyId: string, key: string, body: unknown, actor: string, baseRevision: number, shared?: boolean): Promise<PutResult> {
  const slash = key.lastIndexOf("/");
  const [formulationId, ownerId] = [key.slice(0, slash), key.slice(slash + 1)];
  if (ownerId !== actor) throw new StoreError("not_your_draft", "Only the author of a draft can change it.");
  const cur = await c.query("SELECT revision, shared, body FROM formulation_drafts WHERE company_id=$1 AND formulation_id=$2 AND owner_id=$3 FOR UPDATE", [companyId, formulationId, ownerId]);
  const current = cur.rowCount ? (cur.rows[0].revision as number) : 0;
  if (baseRevision !== current) return keepConflict(c, companyId, DRAFTS, key, baseRevision, current, body, cur.rows[0]?.body ?? null, actor);
  const isShared = shared ?? (cur.rows[0]?.shared as boolean | undefined) ?? false;
  const revision = current + 1;
  await c.query(
    `INSERT INTO formulation_drafts (company_id, formulation_id, owner_id, revision, shared, body) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (company_id, formulation_id, owner_id) DO UPDATE SET revision=EXCLUDED.revision, shared=EXCLUDED.shared, body=EXCLUDED.body, updated_at=clock_timestamp()`,
    [companyId, formulationId, ownerId, revision, isShared, JSON.stringify(body)],
  );
  await c.query("INSERT INTO formulation_draft_revisions (company_id, formulation_id, owner_id, revision, shared, body) VALUES ($1,$2,$3,$4,$5,$6)", [companyId, formulationId, ownerId, revision, isShared, JSON.stringify(body)]);
  return { revision };
}

/** ECO-02.007 — per-person formulation drafts. */
export class DraftStore {
  constructor(private readonly pool: Pool, private readonly companyId: string) {}

  /** The caller's own draft and the drafts others have shared; never another person's private draft. */
  async visible(formulationId: string, userId: string) {
    const r = await this.pool.query(
      "SELECT owner_id, revision, shared, body, updated_at FROM formulation_drafts WHERE company_id=$1 AND formulation_id=$2 AND (owner_id=$3 OR shared) ORDER BY owner_id",
      [this.companyId, formulationId, userId],
    );
    return r.rows.map((x) => ({ ownerId: x.owner_id, revision: x.revision, shared: x.shared, body: x.body, updatedAt: (x.updated_at as Date).toISOString(), mine: x.owner_id === userId }));
  }

  async putMine(formulationId: string, userId: string, body: unknown, baseRevision: number, shared?: boolean): Promise<PutResult> {
    return tx(this.pool, (c) => writeDraft(c, this.companyId, `${formulationId}/${userId}`, body, userId, baseRevision, shared));
  }
}

export class FormulationStore {
  constructor(private readonly pool: Pool, private readonly companyId: string) {}

  async putFormulation(id: string, body: unknown, actor: string) {
    await this.pool.query(
      "INSERT INTO formulations (company_id, id, body, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (company_id, id) DO UPDATE SET body=EXCLUDED.body, updated_by=EXCLUDED.updated_by, updated_at=now()",
      [this.companyId, id, JSON.stringify(body), actor],
    );
  }

  /** Write-once. The stored digest must verify against the version's own content. */
  async addVersion(version: FormulationVersion, actor: string) {
    const check = await verifyVersionContentHash(version);
    if (check !== "valid") throw new StoreError("content_hash_" + check, `version ${version.id} content hash is ${check}`);
    try {
      await this.pool.query(
        "INSERT INTO formulation_versions (company_id, id, formulation_id, version_number, content_sha256, body, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [this.companyId, version.id, version.formulationId, version.versionNumber, version.contentHash!.digest, JSON.stringify(version), actor],
      );
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new StoreError("version_exists", `version ${version.id} or its number already exists`);
      if ((e as { code?: string }).code === "23503") throw new StoreError("unknown_formulation", `formulation ${version.formulationId} does not exist`);
      throw e;
    }
  }

  async versions(formulationId: string): Promise<FormulationVersion[]> {
    const r = await this.pool.query("SELECT body FROM formulation_versions WHERE company_id=$1 AND formulation_id=$2 ORDER BY version_number", [this.companyId, formulationId]);
    return r.rows.map((x) => x.body);
  }

  /** Approvals bind to the version's stored digest (copied by the server, never taken from the caller). */
  async addApproval(record: { id: string; formulationId: string; versionId: string } & Record<string, unknown>) {
    const v = await this.pool.query("SELECT content_sha256 FROM formulation_versions WHERE company_id=$1 AND id=$2", [this.companyId, record.versionId]);
    if (!v.rowCount) throw new StoreError("unknown_version", `version ${record.versionId} does not exist`);
    const digest = v.rows[0].content_sha256 as string;
    const bound = { ...record, versionContentHash: { algorithm: "sha256", canonicalization: "formulab-canonical-json-v1", scope: "formulab.version-content.v1", digest } };
    await this.pool.query(
      "INSERT INTO approval_records (company_id, id, formulation_id, version_id, version_content_sha256, body) VALUES ($1,$2,$3,$4,$5,$6)",
      [this.companyId, record.id, record.formulationId, record.versionId, digest, JSON.stringify(bound)],
    );
    return bound;
  }

  async appendAudit(formulationId: string, event: unknown) {
    await this.pool.query("INSERT INTO audit_events (company_id, formulation_id, body) VALUES ($1,$2,$3)", [this.companyId, formulationId, JSON.stringify(event)]);
  }
}

const rowToJob = (r: Record<string, unknown>): Job => ({
  id: r.id as string,
  kind: r.kind as string,
  input: r.input,
  inputSha256: r.input_sha256 as string,
  submittedBy: r.submitted_by as string,
  state: r.state as Job["state"],
  progress: r.progress as Job["progress"],
  createdAt: (r.created_at as Date).toISOString(),
  startedAt: r.started_at ? (r.started_at as Date).toISOString() : undefined,
  finishedAt: r.finished_at ? (r.finished_at as Date).toISOString() : undefined,
  workerId: (r.worker_id as string) ?? undefined,
  result: (r.result as JobResult) ?? undefined,
  error: (r.error as string) ?? undefined,
});

/** Job queue in PostgreSQL; several server processes can claim safely (FOR UPDATE SKIP LOCKED).
 *  Without a company id the store serves the runner across companies and cannot create jobs. */
export class PgJobStore implements JobStore {
  constructor(private readonly pool: Pool, private readonly companyId?: string) {}

  async create(kind: string, input: unknown, submittedBy: string, idempotencyKey?: string): Promise<Job> {
    if (!this.companyId) throw new StoreError("company_required", "jobs are created within a company");
    const inputSha256 = sha256Json(input);
    const r = await this.pool.query(
      `INSERT INTO jobs (id, company_id, kind, input, input_sha256, submitted_by, state, idempotency_key) VALUES ($1,$2,$3,$4,$5,$6,'queued',$7)
       ON CONFLICT (company_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING RETURNING *`,
      [randomUUID(), this.companyId, kind, JSON.stringify(input), inputSha256, submittedBy, idempotencyKey ?? null],
    );
    if (r.rowCount) return rowToJob(r.rows[0]);
    const existing = await this.pool.query("SELECT * FROM jobs WHERE company_id=$1 AND idempotency_key=$2", [this.companyId, idempotencyKey]);
    const job = rowToJob(existing.rows[0]);
    assertSameSubmission(job, kind, inputSha256, submittedBy);
    return job;
  }

  async get(id: string) {
    const r = this.companyId
      ? await this.pool.query("SELECT * FROM jobs WHERE id=$1 AND company_id=$2", [id, this.companyId])
      : await this.pool.query("SELECT * FROM jobs WHERE id=$1", [id]);
    return r.rowCount ? rowToJob(r.rows[0]) : undefined;
  }

  async claimNext(workerId: string, kinds: string[]) {
    const r = await this.pool.query(
      `UPDATE jobs SET state='running', started_at=now(), heartbeat_at=now(), worker_id=$1
         WHERE id = (SELECT id FROM jobs WHERE state='queued' AND kind = ANY($2) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
       RETURNING *`,
      [workerId, kinds],
    );
    return r.rowCount ? rowToJob(r.rows[0]) : undefined;
  }

  async addProgress(id: string, message: string) {
    await this.pool.query(
      `UPDATE jobs SET progress = (SELECT COALESCE(jsonb_agg(e ORDER BY n), '[]'::jsonb) FROM (
          SELECT e, n FROM jsonb_array_elements(progress || jsonb_build_array(jsonb_build_object('at', clock_timestamp(), 'message', left($2, 500)))) WITH ORDINALITY AS t(e, n)
          ORDER BY n DESC LIMIT 200) s)
       WHERE id=$1`,
      [id, message],
    );
  }

  async requestCancel(id: string) {
    const r = await this.pool.query(
      `UPDATE jobs SET state = CASE WHEN state='queued' THEN 'cancelled' ELSE 'cancelling' END,
                       finished_at = CASE WHEN state='queued' THEN now() ELSE finished_at END
       WHERE id=$1 AND state IN ('queued','running','cancelling')`,
      [id],
    );
    return (r.rowCount ?? 0) > 0;
  }

  async heartbeat(workerId: string, ids: string[]) {
    if (!ids.length) return;
    await this.pool.query("UPDATE jobs SET heartbeat_at=now() WHERE worker_id=$1 AND id = ANY($2::uuid[]) AND state IN ('running','cancelling')", [workerId, ids]);
  }

  async reapAbandoned(olderThanSeconds: number) {
    const r = await this.pool.query(
      `UPDATE jobs SET state = CASE WHEN state='cancelling' THEN 'cancelled' ELSE 'failed' END,
              error = CASE WHEN state='cancelling' THEN NULL ELSE $2 END, finished_at=now()
        WHERE state IN ('running','cancelling') AND COALESCE(heartbeat_at, started_at) < now() - make_interval(secs => $1)`,
      [olderThanSeconds, ABANDONED_JOB_ERROR],
    );
    return r.rowCount ?? 0;
  }

  async finish(id: string, outcome: Parameters<JobStore["finish"]>[1]) {
    await this.pool.query(
      "UPDATE jobs SET state=$2, result=$3, error=$4, finished_at=now() WHERE id=$1 AND state IN ('running','cancelling')",
      [id, outcome.state, "result" in outcome ? JSON.stringify(outcome.result) : null, "error" in outcome ? outcome.error : null],
    );
  }
}

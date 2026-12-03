/**
 * ECO-02.008 — non-destructive migration of a desktop's local records and accounts.
 *
 * - Validation first: a batch with any invalid item is refused as a whole; `dryRun` reports without writing.
 * - Additive only: a record the server already has is left alone — `unchanged` when identical, a
 *   `conflict` (reported, not overwritten) when different. Existing usernames are never touched.
 * - All or nothing: a committed batch is written in one transaction and remembers every item.
 * - Rollback: removes the batch's records from the current state only where nobody changed them since
 *   (their history stays), and deactivates the accounts the batch created.
 */
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { APPROVAL_ROLES, MASTERDATA_COLLECTIONS } from "@formulab/shared";
import { sha256Json } from "../jobs/digest";
import { isArgon2idPhc } from "../auth/passwords";
import { StoreError, nextFreeRevision, tx } from "./stores";

export interface ImportInput {
  sourceDevice?: string;
  records: Array<{ collection: string; body: unknown }>;
  users?: Array<{ username: string; displayName: string; role: string; passwordHash: string; active?: boolean }>;
}

export interface ImportReport {
  create: number;
  unchanged: number;
  conflicts: Array<{ collection: string; key: string }>;
  invalid: Array<{ index: number; kind: "record" | "user"; reason: string }>;
  byCollection: Record<string, number>;
  users: { create: string[]; existing: string[] };
}

const KNOWN = new Set<string>(MASTERDATA_COLLECTIONS);
const ROLES = new Set<string>(APPROVAL_ROLES);

/** Same rule as the desktop's `row_key`: `code`, else `id`, trimmed. */
export function recordKey(body: unknown): string | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return undefined;
  for (const field of ["code", "id"]) {
    const v = (body as Record<string, unknown>)[field];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return undefined;
}

export class Importer {
  constructor(private readonly pool: Pool, private readonly companyId: string) {}

  private async plan(c: PoolClient | Pool, input: ImportInput) {
    const report: ImportReport = { create: 0, unchanged: 0, conflicts: [], invalid: [], byCollection: {}, users: { create: [], existing: [] } };
    const creates: Array<{ collection: string; key: string; body: unknown }> = [];
    const existing = new Map<string, Map<string, string>>();
    const seen = new Set<string>();
    for (const [index, item] of (input.records ?? []).entries()) {
      const bad = (reason: string) => report.invalid.push({ index, kind: "record", reason });
      if (!item || !KNOWN.has(item.collection)) { bad(`unknown collection ${String(item?.collection)}`); continue; }
      const key = recordKey(item.body);
      if (!key) { bad(`a ${item.collection} record has no code or id`); continue; }
      const id = `${item.collection}\u0000${key}`;
      if (seen.has(id)) { bad(`${item.collection} ${key} appears twice in the batch`); continue; }
      seen.add(id);
      if (!existing.has(item.collection)) {
        const r = await c.query("SELECT record_key, body FROM records WHERE company_id=$1 AND collection=$2", [this.companyId, item.collection]);
        existing.set(item.collection, new Map(r.rows.map((x) => [x.record_key as string, sha256Json(x.body)])));
      }
      const have = existing.get(item.collection)!.get(key);
      if (have === undefined) {
        creates.push({ collection: item.collection, key, body: item.body });
        report.create += 1;
        report.byCollection[item.collection] = (report.byCollection[item.collection] ?? 0) + 1;
      } else if (have === sha256Json(item.body)) report.unchanged += 1;
      else report.conflicts.push({ collection: item.collection, key });
    }
    const userCreates: NonNullable<ImportInput["users"]> = [];
    const names = new Set<string>();
    for (const [index, u] of (input.users ?? []).entries()) {
      const bad = (reason: string) => report.invalid.push({ index, kind: "user", reason });
      const username = typeof u?.username === "string" ? u.username.trim().toLowerCase() : "";
      if (!username || typeof u.displayName !== "string" || !u.displayName.trim()) { bad("an account needs a username and a display name"); continue; }
      if (!ROLES.has(u.role)) { bad(`${username}: unknown role ${String(u.role)}`); continue; }
      if (!isArgon2idPhc(u.passwordHash)) { bad(`${username}: the password hash is not an argon2id PHC string`); continue; }
      if (names.has(username)) { bad(`${username} appears twice in the batch`); continue; }
      names.add(username);
      const r = await c.query("SELECT 1 FROM users WHERE username=$1", [username]);
      if (r.rowCount) report.users.existing.push(username);
      else {
        userCreates.push({ ...u, username });
        report.users.create.push(username);
      }
    }
    return { report, creates, userCreates };
  }

  async dryRun(input: ImportInput): Promise<ImportReport> {
    return (await this.plan(this.pool, input)).report;
  }

  async commit(input: ImportInput, actor: string): Promise<{ batchId: string; report: ImportReport }> {
    return tx(this.pool, async (c) => {
      const { report, creates, userCreates } = await this.plan(c, input);
      if (report.invalid.length) throw new StoreError("invalid_batch", `The batch has ${report.invalid.length} invalid item(s); nothing was imported.`);
      const batchId = randomUUID();
      await c.query("INSERT INTO migration_batches (id, company_id, created_by, source_device, report) VALUES ($1,$2,$3,$4,$5)", [
        batchId, this.companyId, actor, input.sourceDevice ?? null, JSON.stringify(report),
      ]);
      let seq = 0;
      for (const r of creates) {
        const revision = await nextFreeRevision(c, this.companyId, r.collection, r.key);
        const body = JSON.stringify(r.body);
        await c.query("INSERT INTO records (company_id, collection, record_key, revision, body, updated_by) VALUES ($1,$2,$3,$4,$5,$6)", [this.companyId, r.collection, r.key, revision, body, actor]);
        await c.query("INSERT INTO record_revisions (company_id, collection, record_key, revision, body, written_by, migration_batch) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
          this.companyId, r.collection, r.key, revision, body, actor, batchId,
        ]);
        await c.query("INSERT INTO migration_batch_items (batch_id, seq, kind, collection, record_key, revision) VALUES ($1,$2,'record',$3,$4,$5)", [batchId, seq++, r.collection, r.key, revision]);
      }
      for (const u of userCreates) {
        const id = `usr_${randomUUID()}`;
        await c.query("INSERT INTO users (id, company_id, username, display_name, role, password_hash, active) VALUES ($1,$2,$3,$4,$5,$6,$7)", [
          id, this.companyId, u.username, u.displayName.trim(), u.role, u.passwordHash, u.active !== false,
        ]);
        await c.query("INSERT INTO migration_batch_items (batch_id, seq, kind, user_id) VALUES ($1,$2,'user',$3)", [batchId, seq++, id]);
      }
      return { batchId, report };
    });
  }

  async batches() {
    const r = await this.pool.query(
      "SELECT id, created_by, source_device, created_at, report, rolled_back_at, rollback_report FROM migration_batches WHERE company_id=$1 ORDER BY created_at DESC",
      [this.companyId],
    );
    return r.rows.map((x) => ({
      batchId: x.id, createdBy: x.created_by, sourceDevice: x.source_device, createdAt: (x.created_at as Date).toISOString(),
      report: x.report, rolledBackAt: x.rolled_back_at ? (x.rolled_back_at as Date).toISOString() : null, rollbackReport: x.rollback_report,
    }));
  }

  async rollback(batchId: string, actor: string) {
    return tx(this.pool, async (c) => {
      const b = await c.query("SELECT rolled_back_at FROM migration_batches WHERE id=$1 AND company_id=$2 FOR UPDATE", [batchId, this.companyId]);
      if (!b.rowCount) throw new StoreError("unknown_batch", "No such migration batch.");
      if (b.rows[0].rolled_back_at) throw new StoreError("already_rolled_back", "This batch has already been rolled back.");
      // Lets the append-only trigger accept removing exactly this batch's untouched records (this transaction only).
      await c.query("SELECT set_config('formulab.rollback_batch', $1, true)", [batchId]);
      const items = await c.query("SELECT kind, collection, record_key, revision, user_id FROM migration_batch_items WHERE batch_id=$1 ORDER BY seq", [batchId]);
      const out = { removed: 0, keptChanged: [] as Array<{ collection: string; key: string }>, deactivatedUsers: 0 };
      for (const i of items.rows) {
        if (i.kind === "record") {
          // Only where nobody has written since the import; a later revision is someone's work.
          const d = await c.query("DELETE FROM records WHERE company_id=$1 AND collection=$2 AND record_key=$3 AND revision=$4", [this.companyId, i.collection, i.record_key, i.revision]);
          if (d.rowCount) out.removed += 1;
          else out.keptChanged.push({ collection: i.collection, key: i.record_key });
        } else {
          await c.query("UPDATE users SET active=false WHERE id=$1 AND company_id=$2", [i.user_id, this.companyId]);
          await c.query("UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL", [i.user_id]);
          out.deactivatedUsers += 1;
        }
      }
      await c.query("UPDATE migration_batches SET rolled_back_at=clock_timestamp(), rolled_back_by=$2, rollback_report=$3 WHERE id=$1", [batchId, actor, JSON.stringify(out)]);
      return out;
    });
  }
}

/**
 * ECO-03.004 — commands to the ERP on behalf of a signed-in person.
 *
 * FormuLab checks the person's role and the command (shared `validateErpCommand`), requires a company
 * account linked to the IdP (the ERP re-authorizes `issued_by.user_id` against its own linked user), stores
 * the command, then sends it with the service account and a fixed idempotency key. The ERP's answer
 * (applied, pending_approval, rejected, or a version/idempotency conflict) is kept. Network failures, 5xx,
 * 429 and retryable errors leave the command queued for the next attempt with the same key.
 */
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { validateErpCommand, type ErpCommandInput } from "@formulab/shared";
import type { ErpClient } from "./client";
import type { ServerUser } from "../auth/service";
import { StoreError } from "../db/stores";
import { sha256Json } from "../jobs/digest";

export class ErpCommandInputError extends Error {
  constructor(message: string, readonly issues: string[] = []) {
    super(message);
  }
}

const rowOut = (r: Record<string, any>) => ({
  id: r.id as string, type: r.type as string, state: r.state as string, result: r.result ?? null, lastError: r.last_error ?? null,
  // ECO-03.015: what was asked, so people can see their lab movements next to the ERP's answer.
  payload: (r.command?.payload as unknown) ?? null,
  attempts: r.attempts as number, createdBy: r.created_by as string, createdAt: (r.created_at as Date).toISOString(), updatedAt: (r.updated_at as Date).toISOString(),
});

export class ErpCommands {
  constructor(private readonly pool: Pool, private readonly companyId: string, private readonly client?: ErpClient) {}

  async submit(user: ServerUser, input: ErpCommandInput, idempotencyKey: string) {
    const check = validateErpCommand(input);
    if (!check.ok) throw new ErpCommandInputError("The command does not meet the ERP contract.", check.issues);
    if (!user.idpSubject) throw new ErpCommandInputError("Sign in with your company account: the ERP accepts commands only from people it knows.");
    const st = await this.pool.query("SELECT erp_company_id FROM erp_sync_state WHERE company_id=$1", [this.companyId]);
    const erpCompany = st.rows[0]?.erp_company_id as string | undefined;
    if (!erpCompany) throw new StoreError("erp_not_connected", "This FormuLab company is not connected to the ERP yet.");
    const id = randomUUID();
    const command = {
      command_id: id,
      idempotency_key: idempotencyKey,
      company_id: erpCompany,
      type: input.type,
      ...(input.target ? { target: input.target } : {}),
      ...(input.expectedVersion !== undefined ? { expected_version: input.expectedVersion } : {}),
      issued_at: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
      issued_by: { user_id: user.idpSubject, display_name: user.displayName, role: user.role },
      source_system: "formulab",
      payload: input.payload,
    };
    // Same key and same request → the stored command; same key, different request → refused.
    const digest = sha256Json({ type: input.type, target: input.target ?? null, expectedVersion: input.expectedVersion ?? null, payload: input.payload, by: user.id });
    const ins = await this.pool.query(
      `INSERT INTO erp_commands (id, company_id, idempotency_key, created_by, type, command, command_sha256, state) VALUES ($1,$2,$3,$4,$5,$6,$7,'queued')
       ON CONFLICT (company_id, idempotency_key) DO NOTHING RETURNING id`,
      [id, this.companyId, idempotencyKey, user.id, input.type, JSON.stringify(command), digest],
    );
    if (!ins.rowCount) {
      const existing = await this.pool.query("SELECT * FROM erp_commands WHERE company_id=$1 AND idempotency_key=$2", [this.companyId, idempotencyKey]);
      if (existing.rows[0].command_sha256 !== digest) throw new StoreError("idempotency_conflict", "This idempotency key was already used for a different command.");
      return rowOut(existing.rows[0]);
    }
    await this.send(id);
    return (await this.get(id))!;
  }

  async get(id: string, userId?: string) {
    const r = await this.pool.query(`SELECT * FROM erp_commands WHERE id=$1 AND company_id=$2 ${userId ? "AND created_by=$3" : ""}`, userId ? [id, this.companyId, userId] : [id, this.companyId]);
    return r.rowCount ? rowOut(r.rows[0]) : undefined;
  }

  async list(userId?: string) {
    const r = await this.pool.query(`SELECT * FROM erp_commands WHERE company_id=$1 ${userId ? "AND created_by=$2" : ""} ORDER BY created_at DESC LIMIT 200`, userId ? [this.companyId, userId] : [this.companyId]);
    return r.rows.map(rowOut);
  }

  /** Send one queued command; keeps the ERP's answer or leaves it queued when the ERP cannot answer now. */
  async send(id: string) {
    if (!this.client) return;
    const row = (await this.pool.query("SELECT command, state FROM erp_commands WHERE id=$1", [id])).rows[0];
    if (!row || row.state !== "queued") return;
    let state = "queued";
    let result: unknown = null;
    let error: string | null = null;
    try {
      const res = await this.client.request("POST", "/api/v1/sync/commands", row.command);
      const body = res.body ?? {};
      if (res.status >= 200 && res.status < 300 && ["applied", "pending_approval", "rejected"].includes(body.status)) {
        state = body.status;
        result = body;
        if (body.status === "rejected") error = body.error?.detail ?? body.error?.code ?? "rejected by the ERP";
      } else if (res.status === 429 || res.status >= 500 || body.retryable === true || res.status === 401) {
        error = `ERP answered ${res.status}${body.code ? ` ${body.code}` : ""}; will retry`;
      } else {
        // version_conflict (with current_version), idempotency_conflict, validation_failed, forbidden …
        state = "rejected";
        result = body;
        error = `${body.code ?? `ERP answered ${res.status}`}${body.detail ? `: ${body.detail}` : ""}`;
      }
    } catch (e) {
      error = `the ERP could not be reached (${e instanceof Error ? e.message : e}); will retry`;
    }
    await this.pool.query("UPDATE erp_commands SET state=$2, result=$3, last_error=$4, attempts=attempts+1, updated_at=clock_timestamp() WHERE id=$1 AND state='queued'", [
      id, state, result === null ? null : JSON.stringify(result), error,
    ]);
  }

  /** ECO-03.011: ERP staff decide `pending_approval` commands later. Contract v1 has no read path; the ERP
   *  answers a replay of the same command (same idempotency key and payload) with the current outcome, so
   *  pending commands are asked again, each at most once per `minAgeMs`. */
  async refreshPending(minAgeMs = 3_600_000, limit = 50) {
    if (!this.client) return 0;
    const r = await this.pool.query(
      "SELECT id, command FROM erp_commands WHERE company_id=$1 AND state='pending_approval' AND updated_at < clock_timestamp() - make_interval(secs => $2) ORDER BY updated_at LIMIT $3",
      [this.companyId, minAgeMs / 1000, limit],
    );
    for (const row of r.rows) {
      let res;
      try {
        res = await this.client.request("POST", "/api/v1/sync/commands", row.command);
      } catch {
        continue; // unreachable: ask again on a later tick
      }
      const body = res.body ?? {};
      const decided = res.status >= 200 && res.status < 300 && ["applied", "pending_approval", "rejected"].includes(body.status);
      if (!decided) continue;
      const error = body.status === "rejected" ? (body.error?.detail ?? body.error?.code ?? "rejected by the ERP") : null;
      await this.pool.query("UPDATE erp_commands SET state=$2, result=$3, last_error=$4, updated_at=clock_timestamp() WHERE id=$1 AND state='pending_approval'", [
        row.id, body.status, JSON.stringify(body), error,
      ]);
    }
    return r.rowCount ?? 0;
  }

  /** Retry queued commands, oldest first (called with the ERP sync). */
  async retryQueued(limit = 50) {
    const r = await this.pool.query("SELECT id FROM erp_commands WHERE company_id=$1 AND state='queued' AND attempts < 1000 ORDER BY created_at LIMIT $2", [this.companyId, limit]);
    for (const { id } of r.rows) await this.send(id);
    return r.rowCount ?? 0;
  }
}

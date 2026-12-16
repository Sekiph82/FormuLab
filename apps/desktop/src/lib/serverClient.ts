/**
 * ECO-02.006 — desktop client mode for FormuLab Server. The token, the cache key and the outbox live
 * behind the native boundary (src-tauri/src/server_client.rs); the renderer sees status only.
 */
import { isTauri, validateJobInputOrThrow } from "./tauri";
import { validateErpCommand, type ErpCommandInput } from "@formulab/shared";
import { currentSessionToken } from "./sessionToken";

export interface ServerUser {
  id: string;
  companyId: string;
  username: string;
  displayName: string;
  role: string;
  /** Company IdP subject when the server account is linked (ECO-03.002). */
  idpSubject?: string;
}

export interface OutboxItem {
  id: number;
  idempotencyKey: string;
  owner: string;
  kind: string;
  state: "pending" | "sent" | "rejected" | "conflict";
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
  response: unknown;
  createdAt: number;
}

export interface ServerClientStatus {
  serverUrl: string | null;
  deviceId: string;
  clientVersion: string;
  user: ServerUser | null;
  signedIn: boolean;
  outbox: OutboxItem[];
  /** ECO-03.010: set by the company's enterprise.json; cannot be changed here. */
  serverUrlLocked?: boolean;
}

export interface FlushReport {
  sent: number;
  rejected: number;
  retrying: number;
  conflicts: number;
  signInRequired: boolean;
}

async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isTauri) throw new Error("not-desktop");
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, { token: currentSessionToken(), ...args });
}

export const serverClientStatus = () => call<ServerClientStatus>("server_client_status");
export const serverClientConfigure = (serverUrl: string | null) => call<ServerClientStatus>("server_client_configure", { serverUrl });
export const serverClientSignIn = (username: string, password: string) => call<ServerClientStatus>("server_client_sign_in", { username, password });
/** ECO-03.002: sign in with the company account in the system browser (authorization code + PKCE). */
export const serverClientSignInCompany = () => call<ServerClientStatus>("server_client_sign_in_company");
export const serverClientSignOut = () => call<ServerClientStatus>("server_client_sign_out");
export const serverClientFlush = () => call<FlushReport>("server_client_flush");
export const serverClientReadCollection = (collection: string) =>
  call<{ records: unknown[]; source: "server" | "cache"; fetchedAt: number }>("server_client_read_collection", { collection });

/** Queue a job for the server (checked against the shared input contract first) and try to send it. */
export function serverClientSubmitJob(kind: string, input: unknown) {
  validateJobInputOrThrow(kind, input);
  return call<ServerClientStatus>("server_client_submit_job", { kind, input });
}

/** Queue a record write against the revision you edited (0 = new). If someone changed the record first,
 *  the server keeps your version as a conflict branch and the item ends as `conflict`. */
export const serverClientQueueRecord = (collection: string, key: string, body: unknown, baseRevision: number) =>
  call<ServerClientStatus>("server_client_queue_record", { collection, key, body, baseRevision });

export interface MigrationReport {
  create: number;
  unchanged: number;
  conflicts: Array<{ collection: string; key: string }>;
  invalid: Array<{ index: number; kind: "record" | "user"; reason: string }>;
  byCollection: Record<string, number>;
  users: { create: string[]; existing: string[] };
}

/** ECO-02.008: report (dryRun) or move this computer's records and accounts to the server. Local data is never changed. */
export const serverClientMigrate = (dryRun: boolean) =>
  call<{ dryRun: boolean; report: MigrationReport; batchId?: string }>("server_client_migrate", { dryRun });
export const serverClientMigrationRollback = (batchId: string) =>
  call<{ removed: number; keptChanged: Array<{ collection: string; key: string }>; deactivatedUsers: number }>("server_client_migration_rollback", { batchId });

export interface ErpSyncStatus {
  configured: boolean;
  state?: { erp_company_id: string | null; last_sequence: string | number; last_success_at: string | null; last_error: string | null; last_error_at: string | null } | null;
  entities?: Array<{ entity: string; active: number; tombstoned: number }>;
}

/** ECO-03.003: ERP master data the server follows from the ERP change feed (read-only), or the offline copy.
 *  `"status"` returns the sync state and counts per entity. */
export const serverClientReadErp = <T = unknown>(entity: string) =>
  call<{ records: T; source: "server" | "cache"; fetchedAt: number }>("server_client_read_erp", { entity });

/** ECO-03.004: queue a command for the ERP (price proposal, draft BOM, stock movement/count/correction,
 *  crosswalk link). Checked against the shared contract rules first; the server re-checks and forwards it
 *  as the signed-in person, and the ERP re-authorizes that person. */
export function serverClientQueueErpCommand(command: ErpCommandInput) {
  const check = validateErpCommand(command);
  if (!check.ok) throw new Error(`The ERP command is not valid: ${check.issues.join("; ")}`);
  return call<ServerClientStatus>("server_client_queue_erp_command", { command });
}

/** ECO-03.015: one ERP command as the server keeps it, with the ERP's answer (contract `command_result`). */
export interface ErpCommandRecord {
  id: string;
  type: string;
  state: "queued" | "applied" | "pending_approval" | "rejected";
  result: { status?: string; approval_request_id?: string; error?: { code?: string; detail?: string } } | null;
  lastError: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

/** ECO-03.015: the signed-in person's ERP commands, newest first (fresh, or the offline copy). */
export const serverClientErpCommands = () => call<{ records: ErpCommandRecord[]; source: "server" | "cache"; fetchedAt: number }>("server_client_erp_commands");

export interface ErpRelease {
  releaseId: string;
  formulationId: string;
  versionId: string;
  supersedes: string | null;
  supersededBy: string | null;
  releaseSha256: string;
  state: "pending" | "imported" | "refused" | "revoked";
  events: Array<{ event: string; detail: unknown; actor: string; at: string }>;
  /** ECO-03.016: what the ERP published about this release (null when this role may not read it). */
  erp?: { pilotResults: ErpFeedRecord<ErpPilotBatchResult>[]; decision: ErpFeedRecord<ErpReleaseDecision> | null } | null;
}

export interface ErpFeedRecord<T> {
  recordId: string;
  version: number;
  committedAt: string | null;
  data: T;
}

/** Contract 1.7.0 `pilot_batch_result` (ERP → FormuLab). A measurement not taken is absent. */
export interface ErpPilotBatchResult {
  release_id: string;
  production_order_no: string;
  batch_no?: string | null;
  planned: { value: string; unit: string };
  actual: { value: string; unit: string };
  yield_pct: string;
  scrap?: { value: string; unit: string } | null;
  scrap_reason?: string | null;
  measurements: Array<{ attribute: string; value: string; unit?: string; method?: string; temperature_c?: string; spec_min?: string; spec_max?: string; in_spec?: boolean }>;
  verdict: "passed" | "passed_with_deviations" | "failed";
  notes?: string | null;
  approver: { subject: string; name: string; role: string };
  approved_at: string;
}

/** Contract 1.7.0 `formula_release_decision` (ERP → FormuLab). */
export interface ErpReleaseDecision {
  release_id: string;
  status: "imported" | "approved" | "rejected";
  decided_by?: string | null;
  decided_at?: string | null;
  reason?: string | null;
  pilot_waiver?: { by: string; name?: string; role?: string; reason: string; at: string } | null;
}

/** ECO-03.011: publish a production-approved version with its approval to the server and release it to
 *  the ERP. The server re-checks the signed-in person's production-approval authority. */
export const serverClientReleaseFormula = (formulation: { id: string; code: string; name: string }, version: unknown, approval: unknown) =>
  call<ErpRelease>("server_client_release_formula", { formulation, version, approval });

/** ECO-03.011: the formulation's ERP releases on the server, or the offline copy. */
export const serverClientReleases = (formulationId: string) =>
  call<{ records: ErpRelease[]; source: "server" | "cache"; fetchedAt: number }>("server_client_releases", { formulationId });

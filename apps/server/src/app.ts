/**
 * FormuLab Server — HTTP entry, using only `node:http`.
 * With `auth` configured (always, in production) every /v1 route except sign-in needs a bearer token;
 * roles come from the shared role matrix, data is scoped to the caller's company, and every /v1
 * request is written to the access log. Without `auth` (development only) the job routes run
 * unauthenticated and the server must stay on the loopback interface.
 * See docs/ecosystem/FORMULAB_SERVER_ARCHITECTURE.md.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { MASTERDATA_COLLECTION_POLICY_AREAS, VERSION_CONTENT_SCOPE, APPROVAL_AUTHORITY, can, ERP_COMMAND_RULES, SPECIALIST_SERVICES, specialistService, ERP_ENTITY_AREAS, isErpCommandType, formulationDraftSchema, isErpFeedEntity, serverGenericWriteAllowed, validateJobInput } from "@formulab/shared";
import { IdempotencyConflict, type JobStore } from "./jobs/store";
import type { JobRunner } from "./jobs/runner";
import { AuthError, type AuthService, type ServerUser } from "./auth/service";
import { DRAFTS, StoreError, type DraftStore, type RecordStore } from "./db/stores";
import type { Importer, ImportInput } from "./db/importer";
import { ErpCommandInputError, type ErpCommands } from "./erp/commands";
import type { ErpArtifacts } from "./erp/artifacts";
import { ReleaseRefused, type FormulaReleases } from "./erp/releases";
import { packagingChanges } from "./erp/packaging";
import { publishApprovedVersion, type PublishInput } from "./erp/publish";
import { desktopReleaseFile, latestDesktopRelease } from "./ops/desktopReleases";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import type { Pool } from "pg";

export const SERVER_VERSION = "0.1.0";
const MAX_BODY_BYTES = 10 * 1024 * 1024;
/** A desktop's whole local store arrives in one migration batch. */
const MAX_IMPORT_BYTES = 512 * 1024 * 1024;

/** Which role-matrix permission each job kind needs. */
export const JOB_PERMISSIONS: Record<string, { area: string; capability: string }> = {
  "optimize.advanced": { area: "optimization", capability: "create" },
  "discover.formulation": { area: "formulation", capability: "create" },
  "check.scale_up": { area: "productionEngineering", capability: "view" },
  "check.ghs": { area: "formulation", capability: "view" },
  "check.compatibility": { area: "formulation", capability: "view" },
  "rank.substitution": { area: "formulation", capability: "view" },
};
const STORE_ERROR_STATUS: Record<string, number> = {
  forbidden: 403, version_exists: 409, not_approved: 409, append_only: 409, already_resolved: 409, invalid_outcome: 400, unknown_version: 404, unknown_release: 404, already_revoked: 409, reason_required: 400, sds_not_releasable: 409, erp_refused: 502, idempotency_conflict: 409, erp_not_connected: 409, already_rolled_back: 409, unknown_batch: 404, stale_base: 409, unknown_conflict: 404, unknown_collection: 404, not_your_draft: 403,
};
/** A registered job kind with no mapped permission is administrator-only, never open. */
const ADMIN_ONLY = { area: "systemAdministration", capability: "administer" };

export interface ServerConfig {
  /** Path of the pinned Python lock the deployment was built from. */
  pythonLockPath?: string;
  auth?: AuthService;
  /** `storeFor(companyId)`; companyId is undefined only without auth (development). */
  jobs?: { storeFor: (companyId?: string) => JobStore; runner: JobRunner };
  records?: (companyId: string) => RecordStore;
  drafts?: (companyId: string) => DraftStore;
  importer?: (companyId: string) => Importer;
  /** ECO-03.003: read side of the ERP master-data projections. */
  erpCommands?: (companyId: string) => ErpCommands;
  erpArtifacts?: (companyId: string) => ErpArtifacts;
  releases?: (companyId: string) => FormulaReleases;
  /** ECO-03.008: the database the packaging-change view reads. */
  pool?: Pool;
  /** ECO-03.010: desktop releases served to workstations (directory with latest.json) and the public URL. */
  desktopReleases?: { dir: string; publicUrl: string };
  erp?: (companyId: string) => { status(): Promise<unknown>; list(entity: string, includeTombstoned: boolean): Promise<unknown[]> };
}

/** SHA-256 of the pinned Python lock, so a running server states exactly which dependency set it uses. */
export function lockDigest(path: string | undefined): string | undefined {
  if (!path) return undefined;
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return undefined;
  }
}

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

async function readJson(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new HttpError(413, "body_too_large", "Request body is too large.");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json", "Request body is not valid JSON.");
  }
}

const bearer = (req: IncomingMessage) => /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
/** A short printable header value, or undefined (never trusted beyond logging and de-duplication). */
const header = (req: IncomingMessage, name: string, pattern = /^[!-~]{1,100}$/) => {
  const v = req.headers[name];
  return typeof v === "string" && pattern.test(v) ? v : undefined;
};
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,100}$/;

export function createApp(config: ServerConfig = {}): Server {
  const pythonLock = lockDigest(config.pythonLockPath);
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    let user: ServerUser | undefined;
    let status = 500;
    const send = (code: number, body: unknown) => {
      status = code;
      res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    const deny = (code: number, err: string, message: string) => send(code, { error: { code: err, message } });
    const allowed = (area: string, capability: string) => !config.auth || (user !== undefined && can(user.role, area, capability));

    try {
      if (req.method === "GET" && url.pathname === "/health") {
        return send(200, {
          status: "ok",
          service: "formulab-server",
          version: SERVER_VERSION,
          engines: { versionContentScope: VERSION_CONTENT_SCOPE },
          // Missing stays missing: an unreadable lock is reported as absent, not guessed.
          pythonLockSha256: pythonLock ?? null,
          jobKinds: config.jobs?.runner.kinds() ?? [],
          authentication: config.auth ? "bearer" : "none (development only)",
        });
      }
      if (!url.pathname.startsWith("/v1/")) return deny(404, "not_found", "No such route.");

      // Public: desktop updates from this server (works where GitHub is blocked).
      if (config.desktopReleases && req.method === "GET" && url.pathname === "/v1/updates/desktop/latest") {
        if (!existsSync(join(config.desktopReleases.dir, "latest.json"))) return deny(404, "not_found", "No desktop release is published on this server.");
        return send(200, latestDesktopRelease(config.desktopReleases.dir, config.desktopReleases.publicUrl));
      }
      const file = url.pathname.match(/^\/v1\/updates\/desktop\/files\/([^/]+)$/);
      if (config.desktopReleases && req.method === "GET" && file) {
        if (!existsSync(join(config.desktopReleases.dir, "latest.json"))) return deny(404, "not_found", "No desktop release is published on this server.");
        const found = desktopReleaseFile(config.desktopReleases.dir, decodeURIComponent(file[1]));
        if (!found) return deny(404, "not_found", "No such installer.");
        status = 200;
        res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(found.size), "x-content-sha256": found.sha256, "cache-control": "no-store" });
        createReadStream(found.path).pipe(res);
        return;
      }

      if (config.auth) {
        if (url.pathname === "/v1/auth/oidc" && req.method === "GET") {
          // Public: what a desktop needs to sign in with the company identity provider (ECO-03.002).
          if (!config.auth.oidc) return deny(404, "not_configured", "This server has no company sign-in configured.");
          return send(200, await config.auth.oidc.publicInfo());
        }
        if (url.pathname === "/v1/auth/login" && req.method === "POST") {
          const body = (await readJson(req)) as { username?: unknown; password?: unknown };
          try {
            const session = await config.auth.login(String(body?.username ?? ""), String(body?.password ?? ""));
            user = session.user;
            return send(200, session);
          } catch (e) {
            if (e instanceof AuthError) return deny(401, "invalid_credentials", e.message);
            throw e;
          }
        }
        user = await config.auth.authenticate(bearer(req));
        if (!user) return deny(401, "unauthenticated", "Sign in first.");
        if (url.pathname === "/v1/auth/logout" && req.method === "POST") {
          await config.auth.logout(bearer(req)!);
          return send(200, { signedOut: true });
        }
        if (url.pathname === "/v1/me" && req.method === "GET") return send(200, user);
        // Service principals reach only the specialist services (ECO-03.006), never people's routes.
        if (user.service && !url.pathname.startsWith("/v1/services")) return deny(403, "forbidden", "Service accounts may call only /v1/services.");
      }

      const jobs = config.jobs;
      if (jobs && url.pathname === "/v1/jobs" && req.method === "POST") {
        const body = (await readJson(req)) as { kind?: unknown; input?: unknown };
        if (typeof body?.kind !== "string" || !jobs.runner.kinds().includes(body.kind)) {
          throw new HttpError(400, "unknown_job_kind", `Job kind must be one of: ${jobs.runner.kinds().join(", ")}.`);
        }
        const perm = JOB_PERMISSIONS[body.kind] ?? ADMIN_ONLY;
        if (!allowed(perm.area, perm.capability)) return deny(403, "forbidden", "Your role cannot run this kind of job.");
        const check = validateJobInput(body.kind, body.input);
        if (!check.ok) return send(400, { error: { code: "invalid_job_input", message: "The job input does not match its contract.", issues: check.issues } });
        const rawKey = req.headers["idempotency-key"];
        const key = header(req, "idempotency-key", IDEMPOTENCY_KEY);
        if (rawKey !== undefined && !key) throw new HttpError(400, "invalid_idempotency_key", "Idempotency-Key must be 8-100 letters, digits, - or _.");
        let job;
        try {
          job = await jobs.storeFor(user?.companyId).create(body.kind, body.input ?? null, user?.id ?? "local", key);
        } catch (e) {
          if (e instanceof IdempotencyConflict) return deny(409, "idempotency_conflict", e.message);
          throw e;
        }
        void jobs.runner.tick();
        return send(202, job);
      }
      const match = url.pathname.match(/^\/v1\/jobs\/([0-9a-f-]{36})(\/cancel)?$/);
      if (jobs && match) {
        const store = jobs.storeFor(user?.companyId);
        const job = await store.get(match[1]);
        if (!job) return deny(404, "not_found", "No such job.");
        const perm = JOB_PERMISSIONS[job.kind] ?? ADMIN_ONLY;
        if (req.method === "GET" && !match[2]) {
          return allowed(perm.area, "view") ? send(200, job) : deny(403, "forbidden", "Your role cannot read this job.");
        }
        if (req.method === "POST" && match[2]) {
          const own = !config.auth || job.submittedBy === user?.id;
          if (!own && !allowed(perm.area, "approve")) return deny(403, "forbidden", "Only the submitter or an approver can cancel this job.");
          const ok = await jobs.runner.cancel(job.id);
          return ok ? send(202, await store.get(job.id)) : deny(409, "not_cancellable", "The job has already finished.");
        }
      }

      const rec = url.pathname.match(/^\/v1\/records\/([a-z0-9_]+)(?:\/([^/]+)(?:\/(history|conflicts)(?:\/([0-9a-f-]{36})\/resolve)?)?)?$/);
      if (config.records && user && rec) {
        const [, collection, rawKey, sub, conflictId] = rec;
        const area = (MASTERDATA_COLLECTION_POLICY_AREAS as Record<string, string>)[collection];
        if (!area) return deny(404, "not_found", "No such collection.");
        const store = config.records(user.companyId);
        const key = rawKey === undefined ? undefined : decodeURIComponent(rawKey);
        if (req.method === "GET") {
          if (!allowed(area, "view")) return deny(403, "forbidden", "Your role cannot read this collection.");
          if (key === undefined) return send(200, await store.list(collection));
          if (sub === "history" && !conflictId) return send(200, await store.history(collection, key));
          if (sub === "conflicts" && !conflictId) return send(200, await store.openConflicts(collection, key));
          if (sub) return deny(404, "not_found", "No such route.");
          const found = await store.get(collection, key);
          return found ? send(200, found) : deny(404, "not_found", "No such record.");
        }
        if (key !== undefined && (req.method === "PUT" && !sub || req.method === "POST" && conflictId)) {
          if (!serverGenericWriteAllowed(collection)) {
            return deny(403, "dedicated_command_required", "This collection is written only through its own validated command.");
          }
          if (!allowed(area, "create") && !allowed(area, "edit")) return deny(403, "forbidden", "Your role cannot change this collection.");
          const body = (await readJson(req)) as { body?: unknown; baseRevision?: unknown; resolution?: unknown };
          if (!Number.isInteger(body?.baseRevision) || (body.baseRevision as number) < 0) {
            throw new HttpError(400, "base_revision_required", "Send baseRevision: the revision you edited (0 for a new record).");
          }
          const base = body.baseRevision as number;
          if (req.method === "PUT") {
            if (body.body === undefined || body.body === null || typeof body.body !== "object") throw new HttpError(400, "invalid_body", "Send the record as body.");
            const out = await store.put(collection, key, body.body, user.id, base);
            return "conflict" in out ? send(409, { error: { code: "edit_conflict", message: "Someone changed this record since you read it; your version was kept as a conflict branch.", ...out.conflict } }) : send(200, out);
          }
          if (body.resolution !== "applied" && body.resolution !== "discarded") throw new HttpError(400, "invalid_resolution", "resolution must be applied or discarded.");
          return send(200, await store.resolveConflict(collection, key, conflictId, body.resolution, user.id, base));
        }
      }

      const draft = url.pathname.match(/^\/v1\/formulations\/([^/]+)\/drafts(\/mine)?(\/conflicts)?(?:\/([0-9a-f-]{36})\/resolve)?$/);
      if (config.drafts && config.records && user && draft && (!draft[3] || draft[2])) {
        const formulationId = decodeURIComponent(draft[1]);
        const drafts = config.drafts(user.companyId);
        if (draft[3]) {
          // Conflict branches of the caller's own draft (e.g. edited on two devices).
          const conflicts = config.records(user.companyId);
          const key = `${formulationId}/${user.id}`;
          if (req.method === "GET" && !draft[4]) return send(200, await conflicts.openConflicts(DRAFTS, key));
          if (req.method === "POST" && draft[4]) {
            const body = (await readJson(req)) as { baseRevision?: unknown; resolution?: unknown };
            if (!Number.isInteger(body?.baseRevision) || (body.baseRevision as number) < 0) throw new HttpError(400, "base_revision_required", "Send baseRevision.");
            if (body.resolution !== "applied" && body.resolution !== "discarded") throw new HttpError(400, "invalid_resolution", "resolution must be applied or discarded.");
            return send(200, await conflicts.resolveConflict(DRAFTS, key, draft[4], body.resolution, user.id, body.baseRevision as number));
          }
          return deny(404, "not_found", "No such route.");
        }
        if (req.method === "GET" && !draft[2]) {
          if (!allowed("formulation", "view")) return deny(403, "forbidden", "Your role cannot read formulations.");
          return send(200, await drafts.visible(formulationId, user.id));
        }
        if (req.method === "PUT" && draft[2]) {
          if (!allowed("formulation", "create") && !allowed("formulation", "edit")) return deny(403, "forbidden", "Your role cannot edit formulation drafts.");
          const body = (await readJson(req)) as { body?: unknown; baseRevision?: unknown; shared?: unknown };
          if (!Number.isInteger(body?.baseRevision) || (body.baseRevision as number) < 0) {
            throw new HttpError(400, "base_revision_required", "Send baseRevision: the revision you edited (0 for a new draft).");
          }
          const parsed = formulationDraftSchema.safeParse(body.body);
          if (!parsed.success || parsed.data.formulationId !== formulationId) {
            throw new HttpError(400, "invalid_draft", "The draft does not match the formulation draft contract for this formulation.");
          }
          if (body.shared !== undefined && typeof body.shared !== "boolean") throw new HttpError(400, "invalid_shared", "shared must be true or false.");
          // The caller's input is stored as sent (validated, not rewritten with defaults).
          const out = await drafts.putMine(formulationId, user.id, body.body, body.baseRevision as number, body.shared as boolean | undefined);
          return "conflict" in out ? send(409, { error: { code: "edit_conflict", message: "This draft changed on another device; your version was kept as a conflict branch.", ...out.conflict } }) : send(200, out);
        }
      }
      if (user?.service && url.pathname.startsWith("/v1/services")) {
        const svc = user.service;
        if (url.pathname === "/v1/services" && req.method === "GET") {
          return send(200, SPECIALIST_SERVICES.map((s) => ({ ...s, granted: svc.scopes.includes(s.scope), path: `/v1/services/${s.name}`, method: s.kind === "job" ? "POST" : "GET" })));
        }
        const job = url.pathname.match(/^\/v1\/services\/jobs\/([0-9a-f-]{36})$/);
        if (job && req.method === "GET" && config.jobs) {
          const found = await config.jobs.storeFor(user.companyId).get(job[1]);
          // A service sees only the jobs it submitted.
          return found && found.submittedBy === user.id ? send(200, found) : deny(404, "not_found", "No such job.");
        }
        const named = url.pathname.match(/^\/v1\/services\/([a-z_]+)$/);
        const s = named ? specialistService(named[1]) : undefined;
        if (!s) return deny(404, "not_found", "No such service.");
        if (!svc.scopes.includes(s.scope)) return deny(403, "forbidden", `This service account lacks the scope ${s.scope}.`);
        if (s.kind === "job" && req.method === "POST" && config.jobs) {
          if (!config.jobs.runner.kinds().includes(s.jobKind)) return deny(503, "unavailable", "This service is not running on this server.");
          const body = (await readJson(req)) as { input?: unknown };
          const check = validateJobInput(s.jobKind, body?.input);
          if (!check.ok) return send(400, { error: { code: "invalid_job_input", message: "The input does not match the service contract.", issues: check.issues } });
          const key = header(req, "idempotency-key", IDEMPOTENCY_KEY);
          try {
            const created = await config.jobs.storeFor(user.companyId).create(s.jobKind, body.input, user.id, key);
            void config.jobs.runner.tick();
            return send(202, created);
          } catch (e) {
            if (e instanceof IdempotencyConflict) return deny(409, "idempotency_conflict", e.message);
            throw e;
          }
        }
        if (s.kind === "read" && req.method === "GET" && config.records) {
          const collection = url.searchParams.get("collection") ?? s.collections[0];
          if (!s.collections.includes(collection)) return deny(400, "invalid_collection", `This service reads ${s.collections.join(", ")}.`);
          const q = (url.searchParams.get("q") ?? "").toLowerCase();
          const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50) || 50, 1), 200);
          // ponytail: in-memory text filter over the collection; a database text index when collections grow large.
          const rows = (await config.records(user.companyId).list(collection)).filter((r) => !q || JSON.stringify(r).toLowerCase().includes(q));
          return send(200, { collection, total: rows.length, records: rows.slice(0, limit) });
        }
        return deny(405, "method_not_allowed", s.kind === "job" ? "Use POST with {input}." : "Use GET.");
      }

      if (config.pool && user && url.pathname === "/v1/erp/packaging-changes" && req.method === "GET") {
        if (!allowed("stability", "view") && !allowed("regulatory", "view")) return deny(403, "forbidden", "Your role cannot read packaging impacts.");
        return send(200, await packagingChanges(config.pool, user.companyId, Number(url.searchParams.get("since") ?? 0) || 0));
      }

      if (config.pool && config.releases && user && url.pathname === "/v1/formulations/publish" && req.method === "POST") {
        // ECO-03.011: a production-approved version and its approval, so it can be released to the ERP.
        return send(200, await publishApprovedVersion(config.pool, user.companyId, user, (await readJson(req, MAX_IMPORT_BYTES)) as PublishInput));
      }

      // ECO-03.016: the ERP's pilot results and decisions are for production engineering, the laboratory and the
      // people who approve formulas for production.
      const seesErpProduction = () =>
        allowed("productionEngineering", "view") || allowed("laboratory", "view") || (!!user && (APPROVAL_AUTHORITY.production_approved as readonly string[]).includes(user.role));
      if (config.releases && user && url.pathname === "/v1/erp/releases/unmatched" && req.method === "GET") {
        // ECO-03.016: ERP pilot results and decisions naming a release_id this company never sent.
        if (!seesErpProduction()) return deny(403, "forbidden", "Your role cannot read ERP production results.");
        return send(200, await config.releases(user.companyId).unmatchedFromErp());
      }

      const rel = url.pathname.match(/^\/v1\/erp\/releases(?:\/([0-9a-f-]{36})(\/revoke|\/pilot-feedback|\/erp-decision)?)?$/);
      if (config.releases && user && rel) {
        const releases = config.releases(user.companyId);
        if (req.method === "POST" && rel[1] && (rel[2] === "/pilot-feedback" || rel[2] === "/erp-decision")) {
          // Pilot results come from production and quality; the ERP decision is copied in by the same people.
          if (!allowed("production", "create") && !allowed("laboratory", "create") && !(APPROVAL_AUTHORITY.production_approved as readonly string[]).includes(user.role)) {
            return deny(403, "forbidden", "Your role cannot record pilot feedback.");
          }
          const body = (await readJson(req)) as { outcome?: unknown; notes?: unknown; batchCode?: unknown; decidedBy?: unknown; decidedAt?: unknown };
          const str = (v: unknown) => (typeof v === "string" ? v : undefined);
          return send(200, await releases.note(rel[1], user, rel[2] === "/pilot-feedback" ? "pilot_feedback" : "erp_decision", { outcome: str(body?.outcome) ?? "", notes: str(body?.notes), batchCode: str(body?.batchCode), decidedBy: str(body?.decidedBy), decidedAt: str(body?.decidedAt) }));
        }
        if (req.method === "GET") {
          if (!allowed("formulation", "view")) return deny(403, "forbidden", "Your role cannot read releases.");
          const shown = <T extends { erp?: unknown } | undefined>(r: T) => (r && !seesErpProduction() ? { ...r, erp: null } : r);
          if (!rel[1]) return send(200, (await releases.list(url.searchParams.get("formulationId") ?? undefined)).map(shown));
          const found = await releases.get(rel[1]);
          return found ? send(200, shown(found)) : deny(404, "not_found", "No such release.");
        }
        // Releasing and revoking belong to the people who may approve for production.
        if (!(APPROVAL_AUTHORITY.production_approved as readonly string[]).includes(user.role)) return deny(403, "forbidden", "Only a production approver can release or revoke a formula.");
        if (req.method === "POST" && !rel[1]) {
          const body = (await readJson(req)) as { versionId?: unknown; supersedesReleaseId?: unknown; shelfLifeDays?: unknown; approvedClaims?: unknown };
          if (typeof body?.versionId !== "string") throw new HttpError(400, "version_required", "Send versionId.");
          try {
            return send(201, await releases.prepare(body.versionId, user, {
              supersedesReleaseId: typeof body.supersedesReleaseId === "string" ? body.supersedesReleaseId : undefined,
              shelfLifeDays: Number.isInteger(body.shelfLifeDays) ? (body.shelfLifeDays as number) : undefined,
              approvedClaims: Array.isArray(body.approvedClaims) ? body.approvedClaims.filter((c): c is string => typeof c === "string") : undefined,
            }));
          } catch (e) {
            if (e instanceof ReleaseRefused) return send(400, { error: { code: "not_releasable", message: e.message, issues: e.issues } });
            throw e;
          }
        }
        if (req.method === "POST" && rel[1] && rel[2] === "/revoke") {
          const body = (await readJson(req)) as { reason?: unknown };
          return send(200, await releases.revoke(rel[1], user, typeof body?.reason === "string" ? body.reason : ""));
        }
      }

      if (config.erpArtifacts && user && url.pathname === "/v1/erp/artifacts/sds" && req.method === "POST") {
        // Placing an approved SDS in ERP storage for a release is regulatory work.
        if (!allowed("regulatory", "create") && !allowed("regulatory", "edit") && !allowed("regulatory", "approve")) {
          return deny(403, "forbidden", "Your role cannot publish an SDS to the ERP.");
        }
        const body = (await readJson(req)) as { versionId?: unknown };
        if (typeof body?.versionId !== "string" || !body.versionId) throw new HttpError(400, "version_required", "Send versionId.");
        return send(200, await config.erpArtifacts(user.companyId).publishSds(body.versionId, user.id));
      }

      const cmd = url.pathname.match(/^\/v1\/erp\/commands(?:\/([0-9a-f-]{36}))?$/);
      if (config.erpCommands && user && cmd) {
        const commands = config.erpCommands(user.companyId);
        // Administrators see every command of the company; others their own.
        const mineOnly = allowed("systemAdministration", "administer") ? undefined : user.id;
        if (req.method === "GET") {
          if (!cmd[1]) return send(200, await commands.list(mineOnly));
          const found = await commands.get(cmd[1], mineOnly);
          return found ? send(200, found) : deny(404, "not_found", "No such command.");
        }
        if (req.method === "POST" && !cmd[1]) {
          const key = header(req, "idempotency-key", /^[A-Za-z0-9_.:-]{16,128}$/);
          if (!key) throw new HttpError(400, "invalid_idempotency_key", "Send an Idempotency-Key of 16-128 characters.");
          const body = (await readJson(req)) as { type?: unknown; target?: unknown; expectedVersion?: unknown; payload?: unknown };
          if (!isErpCommandType(body?.type)) throw new HttpError(400, "unknown_command", "FormuLab does not send this command type to the ERP.");
          const area = ERP_COMMAND_RULES[body.type].area;
          // ECO-03.017: the sender of a stability study attests its review, so that takes a stability approver
          // (quality or research manager), not the people who create studies.
          if (body.type === "formula_release.stability_result") {
            if (!allowed("stability", "approve")) return deny(403, "forbidden", "Only a stability approver can send a reviewed study to the ERP.");
          } else if (!allowed(area, "create") && !allowed(area, "edit")) return deny(403, "forbidden", "Your role cannot send this command to the ERP.");
          try {
            return send(202, await commands.submit(user, body as never, key));
          } catch (e) {
            if (e instanceof ErpCommandInputError) return send(400, { error: { code: "invalid_command", message: e.message, issues: e.issues } });
            throw e;
          }
        }
      }

      const erp = url.pathname.match(/^\/v1\/erp\/([a-z_]+)$/);
      if (config.erp && user && erp && req.method === "GET") {
        const reader = config.erp(user.companyId);
        if (erp[1] === "status") return send(200, await reader.status());
        if (!isErpFeedEntity(erp[1])) return deny(404, "not_found", "No such ERP entity.");
        if (!allowed(ERP_ENTITY_AREAS[erp[1]], "view")) return deny(403, "forbidden", "Your role cannot read this ERP data.");
        return send(200, await reader.list(erp[1], url.searchParams.get("includeTombstoned") === "1"));
      }

      const mig = url.pathname.match(/^\/v1\/migration\/(import|batches)(?:\/([0-9a-f-]{36})\/rollback)?$/);
      if (config.importer && user && mig) {
        // Moving a workstation's data into the central store is an administrator's job.
        if (!allowed("systemAdministration", "administer")) return deny(403, "forbidden", "Only an administrator can migrate data.");
        const importer = config.importer(user.companyId);
        if (mig[1] === "batches" && !mig[2] && req.method === "GET") return send(200, await importer.batches());
        if (mig[1] === "batches" && mig[2] && req.method === "POST") return send(200, await importer.rollback(mig[2], user.id));
        if (mig[1] === "import" && req.method === "POST") {
          const body = (await readJson(req, MAX_IMPORT_BYTES)) as ImportInput & { dryRun?: unknown };
          if (!body || !Array.isArray(body.records) || (body.users !== undefined && !Array.isArray(body.users))) {
            throw new HttpError(400, "invalid_batch", "Send records[] (and optionally users[]).");
          }
          if (body.dryRun !== false) return send(200, { dryRun: true, report: await importer.dryRun(body) });
          return send(200, { dryRun: false, ...(await importer.commit(body, user.id)) });
        }
      }

      deny(404, "not_found", "No such route.");
    } catch (e) {
      if (e instanceof HttpError) return deny(e.status, e.code, e.message);
      if (e instanceof StoreError) return deny(STORE_ERROR_STATUS[e.code] ?? 400, e.code, e.message);
      deny(500, "internal", "Unexpected server error.");
    } finally {
      if (config.auth && url.pathname.startsWith("/v1/")) {
        void config.auth
          .logAccess({ user, method: req.method ?? "?", path: url.pathname, status, remote: req.socket.remoteAddress, deviceId: header(req, "x-device-id"), clientVersion: header(req, "x-client-version") })
          .catch(() => {});
      }
    }
  });
}

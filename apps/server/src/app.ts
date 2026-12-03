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
import { MASTERDATA_COLLECTION_POLICY_AREAS, VERSION_CONTENT_SCOPE, can, validateJobInput } from "@formulab/shared";
import { IdempotencyConflict, type JobStore } from "./jobs/store";
import type { JobRunner } from "./jobs/runner";
import { AuthError, type AuthService, type ServerUser } from "./auth/service";
import type { RecordStore } from "./db/stores";

export const SERVER_VERSION = "0.1.0";
const MAX_BODY_BYTES = 10 * 1024 * 1024;

/** Which role-matrix permission each job kind needs. */
export const JOB_PERMISSIONS: Record<string, { area: string; capability: string }> = {
  "optimize.advanced": { area: "optimization", capability: "create" },
  "discover.formulation": { area: "formulation", capability: "create" },
  "check.scale_up": { area: "productionEngineering", capability: "view" },
  "check.ghs": { area: "formulation", capability: "view" },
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

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "body_too_large", "Request body is too large.");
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

      if (config.auth) {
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

      const rec = url.pathname.match(/^\/v1\/records\/([a-z0-9_]+)(?:\/([^/]+))?$/);
      if (config.records && user && rec && req.method === "GET") {
        const area = (MASTERDATA_COLLECTION_POLICY_AREAS as Record<string, string>)[rec[1]];
        if (!area) return deny(404, "not_found", "No such collection.");
        if (!allowed(area, "view")) return deny(403, "forbidden", "Your role cannot read this collection.");
        const store = config.records(user.companyId);
        if (!rec[2]) return send(200, await store.list(rec[1]));
        const found = await store.get(rec[1], decodeURIComponent(rec[2]));
        return found ? send(200, found) : deny(404, "not_found", "No such record.");
      }
      deny(404, "not_found", "No such route.");
    } catch (e) {
      if (e instanceof HttpError) return deny(e.status, e.code, e.message);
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

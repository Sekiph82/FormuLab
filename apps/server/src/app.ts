/**
 * FormuLab Server — HTTP entry. Uses only `node:http`. Job routes (ECO-02.002) are served on the
 * loopback interface until bearer authentication and server-enforced roles land in ECO-02.004.
 * See docs/ecosystem/FORMULAB_SERVER_ARCHITECTURE.md.
 */
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { VERSION_CONTENT_SCOPE } from "@formulab/shared";
import type { JobStore } from "./jobs/store";
import type { JobRunner } from "./jobs/runner";

export const SERVER_VERSION = "0.1.0";
const MAX_BODY_BYTES = 10 * 1024 * 1024;

export interface ServerConfig {
  /** Path of the pinned Python lock the deployment was built from. */
  pythonLockPath?: string;
  jobs?: { store: JobStore; runner: JobRunner };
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

export function createApp(config: ServerConfig = {}): Server {
  const pythonLock = lockDigest(config.pythonLockPath);
  return createServer(async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/health") {
        return send(200, {
          status: "ok",
          service: "formulab-server",
          version: SERVER_VERSION,
          engines: { versionContentScope: VERSION_CONTENT_SCOPE },
          // Missing stays missing: an unreadable lock is reported as absent, not guessed.
          pythonLockSha256: pythonLock ?? null,
          jobKinds: config.jobs?.runner.kinds() ?? [],
        });
      }
      const jobs = config.jobs;
      if (jobs && url.pathname === "/v1/jobs" && req.method === "POST") {
        const body = (await readJson(req)) as { kind?: unknown; input?: unknown };
        if (typeof body?.kind !== "string" || !jobs.runner.kinds().includes(body.kind)) {
          throw new HttpError(400, "unknown_job_kind", `Job kind must be one of: ${jobs.runner.kinds().join(", ")}.`);
        }
        // ponytail: submitter is "local" until ECO-02.004 authenticates callers.
        const job = await jobs.store.create(body.kind, body.input ?? null, "local");
        void jobs.runner.tick();
        return send(202, job);
      }
      const match = url.pathname.match(/^\/v1\/jobs\/([0-9a-f-]{36})(\/cancel)?$/);
      if (jobs && match) {
        if (req.method === "GET" && !match[2]) {
          const job = await jobs.store.get(match[1]);
          return job ? send(200, job) : send(404, { error: { code: "not_found", message: "No such job." } });
        }
        if (req.method === "POST" && match[2]) {
          const ok = await jobs.runner.cancel(match[1]);
          return ok ? send(202, await jobs.store.get(match[1])) : send(409, { error: { code: "not_cancellable", message: "The job does not exist or has already finished." } });
        }
      }
      send(404, { error: { code: "not_found", message: "No such route." } });
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: { code: e.code, message: e.message } });
      send(500, { error: { code: "internal", message: "Unexpected server error." } });
    }
  });
}

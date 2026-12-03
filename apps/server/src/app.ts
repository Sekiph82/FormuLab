/**
 * FormuLab Server — HTTP entry (ECO-02.001 skeleton). Uses only `node:http`; job, data and auth
 * routes arrive with ECO-02.002–.004. See docs/ecosystem/FORMULAB_SERVER_ARCHITECTURE.md.
 */
import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { VERSION_CONTENT_SCOPE } from "@formulab/shared";

export const SERVER_VERSION = "0.1.0";

export interface ServerConfig {
  /** Path of the pinned Python lock the deployment was built from. */
  pythonLockPath?: string;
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

export function createApp(config: ServerConfig = {}): Server {
  const pythonLock = lockDigest(config.pythonLockPath);
  return createServer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && req.url === "/health") {
      return send(200, {
        status: "ok",
        service: "formulab-server",
        version: SERVER_VERSION,
        engines: { versionContentScope: VERSION_CONTENT_SCOPE },
        // Missing stays missing: an unreadable lock is reported as absent, not guessed.
        pythonLockSha256: pythonLock ?? null,
      });
    }
    send(404, { error: { code: "not_found", message: "No such route." } });
  });
}

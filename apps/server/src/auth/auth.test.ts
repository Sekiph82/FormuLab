import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { hashPassword, verifyPassword } from "./passwords";
import { AuthService, GENERIC_LOGIN_ERROR, LOCKOUT_THRESHOLD } from "./service";
import { startTempPostgres, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { PgJobStore, RecordStore } from "../db/stores";
import { JobRunner } from "../jobs/runner";
import type { Executor } from "../jobs/executors";
import { createApp } from "../app";

// ECO-02.004 — bearer authentication, server-enforced roles, company scope, access log.
const PROBLEM = {
  schemaVersion: "1.0", id: "p1", projectId: "f1", productFamilyId: "liquid_detergent", batch: { sizeKg: "100" },
  materials: [{ id: "a", materialCode: "A", name: "A", price: { value: "1", state: "known" }, activeMatterPercent: { value: "50", state: "known" }, stock: { value: "10", state: "known" }, minUsePercent: "0", maxUsePercent: "100" }],
  objectiveConfig: { type: "weighted", objectives: [{ metric: "raw_material_cost", direction: "minimize", weight: "1" }] },
  createdAt: "2026-12-03T00:00:00Z",
};
const RUST_HASH = "$argon2id$v=19$m=19456,t=2,p=1$lxYDms5xY6ySkkLD2pElQQ$+CTHBxvw07bSrolPnOVVqQ6owYqqQnWYhrwoGSn1r4g";

describe("passwords", () => {
  it("verifies a hash made by the desktop's Rust backend and round-trips its own", () => {
    expect(verifyPassword("server-interop-password", RUST_HASH)).toBe(true);
    expect(verifyPassword("wrong", RUST_HASH)).toBe(false);
    const h = hashPassword("a long enough password");
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(verifyPassword("a long enough password", h)).toBe(true);
    expect(verifyPassword("x", "not-a-hash")).toBe(false);
  });
});

let pg: TempPostgres | undefined;
let server: Server | undefined;
let base = "";
beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  const auth = new AuthService(pg.pool);
  await auth.createUser({ companyId: "co-a", username: "Researcher", displayName: "R", role: "researcher", password: "researcher-password" });
  await auth.createUser({ companyId: "co-a", username: "producer", displayName: "P", role: "production", password: "production-password" });
  await auth.createUser({ companyId: "co-b", username: "other", displayName: "O", role: "researcher", password: "other-company-password" });
  await new RecordStore(pg.pool, "co-a").put("materials", "M-1", { code: "M-1" }, "seed");
  const echo: Executor = { kind: "optimize.advanced", timeoutMs: 5_000, run: async (i) => ({ echo: i }), identity: () => ({ kind: "optimize.advanced", sharedScope: "t" }) };
  const runner = new JobRunner(new PgJobStore(pg.pool), [echo]);
  server = createApp({ auth, jobs: { storeFor: (c) => new PgJobStore(pg!.pool, c), runner }, records: (c) => new RecordStore(pg!.pool, c) });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  server?.close();
  await pg?.stop();
}, 60_000);

const call = (path: string, init: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  fetch(`${base}${path}`, {
    method: init.method ?? "GET",
    headers: { ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
const login = async (username: string, password: string) => (await (await call("/v1/auth/login", { method: "POST", body: { username, password } })).json()) as { token: string };

describe("server API security", () => {
  it("requires a bearer token, signs in case-insensitively and signs out", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    expect((await call("/v1/me")).status).toBe(401);
    const { token } = await login("researcher", "researcher-password");
    expect(await (await call("/v1/me", { token })).json()).toMatchObject({ username: "researcher", role: "researcher", companyId: "co-a" });
    expect((await call("/v1/auth/logout", { method: "POST", token })).status).toBe(200);
    expect((await call("/v1/me", { token })).status).toBe(401);
  });

  it("gives one generic error for unknown users and wrong passwords, and locks after repeated failures", async () => {
    const unknown = await call("/v1/auth/login", { method: "POST", body: { username: "nobody", password: "x" } });
    expect(unknown.status).toBe(401);
    expect(((await unknown.json()) as { error: { message: string } }).error.message).toBe(GENERIC_LOGIN_ERROR);
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) await call("/v1/auth/login", { method: "POST", body: { username: "producer", password: "wrong" } });
    expect((await call("/v1/auth/login", { method: "POST", body: { username: "producer", password: "production-password" } })).status).toBe(401);
  });

  it("enforces roles from the shared matrix and keeps companies apart", async () => {
    const { token } = await login("researcher", "researcher-password");
    const invalid = await call("/v1/jobs", { method: "POST", token, body: { kind: "optimize.advanced", input: { n: 1 } } });
    expect(invalid.status).toBe(400);
    expect(((await invalid.json()) as { error: { code: string; issues: string[] } }).error).toMatchObject({ code: "invalid_job_input", issues: expect.arrayContaining([expect.stringMatching(/^schemaVersion:/)]) });
    const created = await call("/v1/jobs", { method: "POST", token, body: { kind: "optimize.advanced", input: PROBLEM } });
    expect(created.status).toBe(202);
    const job = (await created.json()) as { id: string; submittedBy: string };
    expect(job.submittedBy).toMatch(/^usr_/);
    expect((await call(`/v1/jobs/${job.id}`, { token })).status).toBe(200);

    const other = await login("other", "other-company-password");
    expect((await call(`/v1/jobs/${job.id}`, { token: other.token })).status).toBe(404);
    expect(await (await call("/v1/records/materials", { token })).json()).toEqual([{ code: "M-1" }]);
    expect(await (await call("/v1/records/materials", { token: other.token })).json()).toEqual([]);
    expect((await call("/v1/records/not_a_collection", { token })).status).toBe(404);
  });

  it("replays a queued desktop submission by Idempotency-Key instead of creating a second job (ECO-02.006)", async () => {
    const { token } = await login("researcher", "researcher-password");
    const headers = { "idempotency-key": "outbox-0001-abcdef", "x-device-id": "dev_test-workstation", "x-client-version": "formulab/0.1.0" };
    const first = (await (await call("/v1/jobs", { method: "POST", token, headers, body: { kind: "optimize.advanced", input: PROBLEM } })).json()) as { id: string };
    const again = await call("/v1/jobs", { method: "POST", token, headers, body: { kind: "optimize.advanced", input: PROBLEM } });
    expect(again.status).toBe(202);
    expect(((await again.json()) as { id: string }).id).toBe(first.id);
    const changed = await call("/v1/jobs", { method: "POST", token, headers, body: { kind: "optimize.advanced", input: { ...PROBLEM, id: "p2" } } });
    expect(changed.status).toBe(409);
    expect((await call("/v1/jobs", { method: "POST", token, headers: { "idempotency-key": "short" }, body: { kind: "optimize.advanced", input: PROBLEM } })).status).toBe(400);
    // Another company may use the same key without seeing this company's job.
    const other = await login("other", "other-company-password");
    const theirs = (await (await call("/v1/jobs", { method: "POST", token: other.token, headers, body: { kind: "optimize.advanced", input: PROBLEM } })).json()) as { id: string };
    expect(theirs.id).not.toBe(first.id);
    await new Promise((r) => setTimeout(r, 200));
    const logged = await pg!.pool.query("SELECT device_id, client_version FROM access_log WHERE device_id IS NOT NULL");
    expect(logged.rows[0]).toEqual({ device_id: "dev_test-workstation", client_version: "formulab/0.1.0" });
  });

  it("refuses a role without the permission and writes every /v1 request to the access log", async () => {
    await pg!.pool.query("UPDATE users SET failed_logins=0, locked_until=NULL WHERE username='producer'");
    const { token } = await login("producer", "production-password");
    expect((await call("/v1/jobs", { method: "POST", token, body: { kind: "optimize.advanced", input: {} } })).status).toBe(403);
    await new Promise((r) => setTimeout(r, 200));
    const log = await pg!.pool.query("SELECT method, path, status, user_id FROM access_log ORDER BY seq");
    expect(log.rows.some((r) => r.path === "/v1/jobs" && r.status === 403 && r.user_id)).toBe(true);
    expect(log.rows.some((r) => r.path === "/v1/me" && r.status === 401 && r.user_id === null)).toBe(true);
    await expect(pg!.pool.query("DELETE FROM access_log")).rejects.toThrow(/immutable/);
  });
});

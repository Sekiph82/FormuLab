import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { startTempPostgres, type TempPostgres } from "./db/testPostgres";
import { migrate } from "./db/migrate";
import { AuthService } from "./auth/service";
import { OidcVerifier } from "./auth/oidc";
import { startMockIdp, type MockIdp } from "./auth/mockIdp";
import { RecordStore } from "./db/stores";
import { MemoryJobStore } from "./jobs/store";
import { JobRunner } from "./jobs/runner";
import { defaultExecutors } from "./jobs/executors";
import { createApp } from "./app";

// ECO-03.006 — specialist services for company systems with service tokens (synthetic data).
let pg: TempPostgres | undefined;
let idp: MockIdp;
let app: Server;
let base = "";
beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  idp = await startMockIdp({ audience: "formulab-server" });
  const auth = new AuthService(pg.pool, new OidcVerifier({ issuer: idp.issuer, audience: "formulab-server", clientId: "d", scopes: "openid" }), { "erp-service": "co", "other-service": "co" });
  await new RecordStore(pg.pool, "co").put("materials", "RM-SLES-70", { code: "RM-SLES-70", name: "SLES 70% (synthetic)" }, "seed");
  await new RecordStore(pg.pool, "co").put("materials", "RM-WATER", { code: "RM-WATER", name: "Water" }, "seed");
  const store = new MemoryJobStore();
  const runner = new JobRunner(store, defaultExecutors({ python: "python", repoRoot: ".", pythonLockSha256: "x", dataDirs: {} }));
  app = createApp({ auth, jobs: { storeFor: () => store, runner }, records: (c) => new RecordStore(pg!.pool, c) });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  app?.close();
  idp?.close();
  await pg?.stop();
}, 60_000);

const svcToken = (client: string, scope: string) => idp.token({ sub: client, azp: client, scope });
const call = (token: string, method: string, path: string, body?: unknown) =>
  fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });

describe("specialist services", () => {
  it("lists services with the token's grants and runs a granted calculation as a job", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    const token = svcToken("erp-service", "formulab.substitution formulab.search");
    const list = (await (await call(token, "GET", "/v1/services")).json()) as Array<{ name: string; granted: boolean }>;
    expect(list.filter((s) => s.granted).map((s) => s.name).sort()).toEqual(["search", "substitution"]);
    const input = {
      target: { materialId: "t", materialCode: "RM-SLES-70", linePercent: "12", functions: ["surfactant"] },
      candidates: [{ materialId: "a", materialCode: "RM-B", name: "B", functions: ["thickener"] }, { materialId: "b", materialCode: "RM-A", name: "A", functions: ["surfactant"] }],
    };
    const job = (await (await call(token, "POST", "/v1/services/substitution", { input })).json()) as { id: string };
    let done: { state: string; result?: { output: { candidates: Array<{ materialCode: string }> } } } = { state: "queued" };
    for (let i = 0; i < 50 && done.state !== "succeeded"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      done = (await (await call(token, "GET", `/v1/services/jobs/${job.id}`)).json()) as typeof done;
    }
    expect(done.result!.output.candidates[0].materialCode).toBe("RM-A");
    // Another service account cannot read it.
    expect((await call(svcToken("other-service", "formulab.substitution"), "GET", `/v1/services/jobs/${job.id}`)).status).toBe(404);
  });

  it("reads FormuLab records for a granted read service and refuses everything else", async () => {
    const token = svcToken("erp-service", "formulab.search");
    const found = (await (await call(token, "GET", "/v1/services/search?q=sles")).json()) as { records: Array<{ code: string }> };
    expect(found.records.map((r) => r.code)).toEqual(["RM-SLES-70"]);
    expect((await call(token, "GET", "/v1/services/search?collection=users")).status).toBe(400);
    expect((await call(token, "POST", "/v1/services/optimization", { input: {} })).status).toBe(403);
    expect((await call(token, "GET", "/v1/records/materials")).status).toBe(403);
    expect((await call(svcToken("unknown-client", "formulab.search"), "GET", "/v1/services")).status).toBe(401);
    expect((await call(token, "POST", "/v1/services/substitution", { input: { target: {} } })).status).toBe(403);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { AuthService } from "../auth/service";
import { startTempPostgres, type TempPostgres } from "./testPostgres";
import { migrate } from "./migrate";
import { RecordStore } from "./stores";
import { Importer } from "./importer";
import { createApp } from "../app";

// ECO-02.008 — non-destructive migration of local records and accounts, with validation and rollback.
// A hash written by the desktop's Rust backend (identity.db) for "server-interop-password".
const RUST_HASH = "$argon2id$v=19$m=19456,t=2,p=1$lxYDms5xY6ySkkLD2pElQQ$+CTHBxvw07bSrolPnOVVqQ6owYqqQnWYhrwoGSn1r4g";

let pg: TempPostgres | undefined;
let server: Server | undefined;
let base = "";
const tokens: Record<string, string> = {};

beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  const auth = new AuthService(pg.pool);
  await auth.createUser({ companyId: "co", username: "admin", displayName: "Admin", role: "administrator", password: "admin-password-123" });
  await auth.createUser({ companyId: "co", username: "res", displayName: "Res", role: "researcher", password: "res-password-123" });
  const store = new RecordStore(pg.pool, "co");
  await store.put("materials", "M-1", { code: "M-1", name: "Water" }, "seed");
  await store.put("materials", "M-3", { code: "M-3", name: "Server version" }, "seed");
  server = createApp({ auth, records: (c) => new RecordStore(pg!.pool, c), importer: (c) => new Importer(pg!.pool, c) });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  for (const [u, p] of [["admin", "admin-password-123"], ["res", "res-password-123"]]) tokens[u] = (await login(u, p)).json.token;
}, 120_000);
afterAll(async () => {
  server?.close();
  await pg?.stop();
}, 60_000);

async function login(username: string, password: string) {
  const res = await fetch(`${base}/v1/auth/login`, { method: "POST", body: JSON.stringify({ username, password }) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}
const call = async (who: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
};
const count = async () => (await pg!.pool.query("SELECT count(*)::int AS n FROM records")).rows[0].n as number;

const batch = {
  sourceDevice: "dev_lab-1",
  records: [
    { collection: "materials", body: { code: "M-1", name: "Water" } },
    { collection: "materials", body: { code: "M-2", name: "Glycerin" } },
    { collection: "materials", body: { code: "M-3", name: "Desktop version" } },
    { collection: "suppliers", body: { id: "S-1", name: "Supplier" } },
    { collection: "lab_sample_events", body: { id: "E-1", eventType: "received", recordedBy: "usr_lab" } },
  ],
  users: [
    { username: "Lab1", displayName: "Lab One", role: "quality", passwordHash: RUST_HASH },
    { username: "admin", displayName: "Desktop admin", role: "administrator", passwordHash: RUST_HASH },
  ],
};

describe("migration import", () => {
  it("reports first, refuses invalid batches whole, and only an administrator may import", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    const before = await count();
    const dry = await call("admin", "POST", "/v1/migration/import", { ...batch, dryRun: true });
    expect(dry.json.report).toMatchObject({
      create: 3, unchanged: 1, conflicts: [{ collection: "materials", key: "M-3" }], invalid: [],
      byCollection: { materials: 1, suppliers: 1, lab_sample_events: 1 }, users: { create: ["lab1"], existing: ["admin"] },
    });
    expect(await count()).toBe(before);

    const invalid = await call("admin", "POST", "/v1/migration/import", {
      dryRun: false,
      records: [...batch.records, { collection: "nope", body: { id: "x" } }, { collection: "materials", body: { name: "no key" } }],
      users: [{ username: "x", displayName: "X", role: "researcher", passwordHash: "plain-text" }],
    });
    expect(invalid.status).toBe(400);
    expect(invalid.json.error.code).toBe("invalid_batch");
    expect(await count()).toBe(before);
    const reasons = (await call("admin", "POST", "/v1/migration/import", { records: [{ collection: "nope", body: { id: "x" } }], users: [{ username: "x", displayName: "X", role: "researcher", passwordHash: "plain" }] })).json.report.invalid;
    expect(reasons.map((r: { reason: string }) => r.reason)).toEqual(["unknown collection nope", "x: the password hash is not an argon2id PHC string"]);

    expect((await call("res", "POST", "/v1/migration/import", batch)).status).toBe(403);
  });

  it("adds only what the server lacks, carries desktop password hashes, and rolls back only untouched work", async () => {
    const done = await call("admin", "POST", "/v1/migration/import", { ...batch, dryRun: false });
    expect(done.status).toBe(200);
    const batchId = done.json.batchId as string;
    // Existing server data untouched (M-3 kept its server version; the difference is reported).
    expect((await call("admin", "GET", "/v1/records/materials/M-3")).json.body.name).toBe("Server version");
    expect((await call("admin", "GET", "/v1/records/materials/M-2")).json).toMatchObject({ revision: 1, body: { name: "Glycerin" } });
    const provenance = await pg!.pool.query("SELECT migration_batch FROM record_revisions WHERE record_key='M-2'");
    expect(provenance.rows[0].migration_batch).toBe(batchId);
    // The desktop account signs in on the server with its existing password; the existing admin is unchanged.
    expect((await login("lab1", "server-interop-password")).status).toBe(200);
    expect((await login("admin", "admin-password-123")).status).toBe(200);

    // Someone edits M-2 after the import; rollback must not take that work away.
    await new RecordStore(pg!.pool, "co").put("materials", "M-2", { code: "M-2", name: "Glycerin 99.5%" }, "someone");
    const rb = await call("admin", "POST", `/v1/migration/batches/${batchId}/rollback`);
    expect(rb.json).toEqual({ removed: 2, keptChanged: [{ collection: "materials", key: "M-2" }], deactivatedUsers: 1 });
    expect((await call("admin", "GET", "/v1/records/suppliers/S-1")).status).toBe(404);
    expect((await call("admin", "GET", "/v1/records/materials/M-2")).json.body.name).toBe("Glycerin 99.5%");
    expect((await login("lab1", "server-interop-password")).status).toBe(401);
    expect((await call("admin", "POST", `/v1/migration/batches/${batchId}/rollback`)).status).toBe(409);
    // Outside a rollback the append-only rule still holds for imported records.
    await expect(pg!.pool.query("DELETE FROM records WHERE collection='materials' AND record_key='M-1'")).resolves.toBeDefined();
    await new RecordStore(pg!.pool, "co").put("lab_sample_events", "E-2", { id: "E-2" }, "x");
    await expect(pg!.pool.query("DELETE FROM records WHERE record_key='E-2'")).rejects.toThrow(/append-only/);
    // History is kept, and a later import continues the numbering.
    expect((await pg!.pool.query("SELECT revision FROM record_revisions WHERE record_key='S-1'")).rows).toEqual([{ revision: 1 }]);
    const again = await call("admin", "POST", "/v1/migration/import", { dryRun: false, records: [{ collection: "suppliers", body: { id: "S-1", name: "Supplier" } }] });
    expect(again.status).toBe(200);
    expect((await call("admin", "GET", "/v1/records/suppliers/S-1")).json.revision).toBe(2);
    const listed = (await call("admin", "GET", "/v1/migration/batches")).json as unknown as Array<{ batchId: string; rolledBackAt: string | null }>;
    expect(listed.find((b) => b.batchId === batchId)?.rolledBackAt).not.toBeNull();
    await expect(pg!.pool.query("DELETE FROM migration_batch_items")).rejects.toThrow(/immutable/);
  });
});

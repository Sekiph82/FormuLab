import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { can } from "@formulab/shared";
import { AuthService } from "./auth/service";
import { startTempPostgres, type TempPostgres } from "./db/testPostgres";
import { migrate } from "./db/migrate";
import { DraftStore, RecordStore } from "./db/stores";
import { createApp } from "./app";

// ECO-02.007 — immutable revisions, conflict branches, draft permissions.
let pg: TempPostgres | undefined;
let server: Server | undefined;
let base = "";
const tokens: Record<string, string> = {};

beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  const auth = new AuthService(pg.pool);
  const users: Array<[string, string]> = [["rm1", "raw_material"], ["rm2", "raw_material"], ["res1", "researcher"], ["res2", "researcher"]];
  for (const [u, role] of users) await auth.createUser({ companyId: "co", username: u, displayName: u.toUpperCase(), role, password: `${u}-password-123` });
  server = createApp({ auth, records: (c) => new RecordStore(pg!.pool, c), drafts: (c) => new DraftStore(pg!.pool, c) });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  for (const [u] of users) {
    const res = await fetch(`${base}/v1/auth/login`, { method: "POST", body: JSON.stringify({ username: u, password: `${u}-password-123` }) });
    tokens[u] = ((await res.json()) as { token: string }).token;
  }
}, 120_000);
afterAll(async () => {
  server?.close();
  await pg?.stop();
}, 60_000);

const call = async (who: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
};

describe("records: revisions and conflict branches", () => {
  it("keeps a stale write as a branch instead of overwriting, and resolves it on record", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    expect(can("raw_material", "rawMaterials", "edit")).toBe(true);
    expect(can("researcher", "rawMaterials", "edit")).toBe(false);
    const path = "/v1/records/materials/M-1";
    expect((await call("rm1", "PUT", path, { body: { code: "M-1", name: "Water" }, baseRevision: 0 })).json).toEqual({ revision: 1 });
    expect((await call("rm1", "PUT", path, { body: { code: "M-1", name: "Purified water" }, baseRevision: 1 })).json).toEqual({ revision: 2 });
    // rm2 edited revision 1 meanwhile.
    const stale = await call("rm2", "PUT", path, { body: { code: "M-1", name: "Deionised water" }, baseRevision: 1 });
    expect(stale.status).toBe(409);
    expect(stale.json.error).toMatchObject({ code: "edit_conflict", baseRevision: 1, currentRevision: 2, current: { name: "Purified water" } });
    expect((await call("rm1", "GET", path)).json).toMatchObject({ revision: 2, body: { name: "Purified water" } });

    const open = await call("rm1", "GET", `${path}/conflicts`);
    expect(open.json).toHaveLength(1);
    expect(open.json[0]).toMatchObject({ conflictId: stale.json.error.conflictId, body: { name: "Deionised water" } });

    const conflictId = stale.json.error.conflictId as string;
    expect((await call("rm1", "POST", `${path}/conflicts/${conflictId}/resolve`, { resolution: "applied", baseRevision: 1 })).json.error.code).toBe("stale_base");
    expect((await call("rm1", "POST", `${path}/conflicts/${conflictId}/resolve`, { resolution: "applied", baseRevision: 2 })).json).toEqual({ revision: 3 });
    expect((await call("rm1", "POST", `${path}/conflicts/${conflictId}/resolve`, { resolution: "discarded", baseRevision: 3 })).status).toBe(409);
    expect((await call("rm1", "GET", `${path}/conflicts`)).json).toEqual([]);

    const history = (await call("rm2", "GET", `${path}/history`)).json as unknown as Array<{ revision: number; body: { name: string } }>;
    expect(history.map((h) => [h.revision, h.body.name])).toEqual([[1, "Water"], [2, "Purified water"], [3, "Deionised water"]]);

    // Branches, resolutions and revisions cannot be rewritten.
    await expect(pg.pool.query("UPDATE record_conflicts SET body='{}'::jsonb")).rejects.toThrow(/immutable/);
    await expect(pg.pool.query("DELETE FROM record_conflict_resolutions")).rejects.toThrow(/immutable/);
  });

  it("discards a branch on record, and refuses writes the server cannot validate like the desktop", async () => {
    const path = "/v1/records/suppliers/S-1";
    await call("rm1", "PUT", path, { body: { code: "S-1" }, baseRevision: 0 });
    const stale = await call("rm2", "PUT", path, { body: { code: "S-1", name: "late" }, baseRevision: 0 });
    expect(stale.status).toBe(409);
    expect((await call("rm2", "POST", `${path}/conflicts/${stale.json.error.conflictId}/resolve`, { resolution: "discarded", baseRevision: 1 })).json).toEqual({ discarded: true });
    expect((await call("rm1", "GET", path)).json).toMatchObject({ revision: 1, body: { code: "S-1" } });
    const resolution = await pg!.pool.query("SELECT resolution, revision FROM record_conflict_resolutions WHERE conflict_id=$1", [stale.json.error.conflictId]);
    expect(resolution.rows[0]).toEqual({ resolution: "discarded", revision: null });

    expect((await call("rm1", "PUT", "/v1/records/fragrance_declarations/F-1", { body: { id: "F-1", verifiedBy: "forged" }, baseRevision: 0 })).json.error.code).toBe("dedicated_command_required");
    expect((await call("rm1", "PUT", path, { body: { code: "S-1" } })).json.error.code).toBe("base_revision_required");
    expect((await call("res1", "PUT", "/v1/records/materials/M-2", { body: { code: "M-2" }, baseRevision: 0 })).status).toBe(403);
  });
});

describe("formulation drafts: per-person, shared on purpose", () => {
  const draft = (batch: number) => ({ schemaVersion: "1.0", formulationId: "F-1", lines: [], basisBatchKg: String(batch * 100), updatedAt: "2026-12-03T00:00:00Z" });

  it("hides a private draft, shows a shared one read-only, and never lets another person write it", async () => {
    expect((await call("res1", "PUT", "/v1/formulations/F-1/drafts/mine", { body: draft(1), baseRevision: 0 })).json).toEqual({ revision: 1 });
    expect((await call("res2", "GET", "/v1/formulations/F-1/drafts")).json).toEqual([]);
    expect((await call("res1", "PUT", "/v1/formulations/F-1/drafts/mine", { body: draft(2), baseRevision: 1, shared: true })).json).toEqual({ revision: 2 });
    const seen = (await call("res2", "GET", "/v1/formulations/F-1/drafts")).json as unknown as Array<{ mine: boolean; shared: boolean; revision: number }>;
    expect(seen).toEqual([expect.objectContaining({ mine: false, shared: true, revision: 2 })]);
    // res2's "mine" is res2's own draft; res1's is untouched.
    expect((await call("res2", "PUT", "/v1/formulations/F-1/drafts/mine", { body: draft(3), baseRevision: 0 })).json).toEqual({ revision: 1 });
    const own = (await call("res1", "GET", "/v1/formulations/F-1/drafts")).json as unknown as Array<{ mine: boolean; revision: number }>;
    expect(own.find((d) => d.mine)?.revision).toBe(2);
    // res2's private draft stays hidden from res1.
    expect(own).toHaveLength(1);
    // Shared drafts are never written by anyone but the author, even through conflict resolution.
    const res1Id = (await pg!.pool.query("SELECT id FROM users WHERE username='res1'")).rows[0].id as string;
    const store = new RecordStore(pg!.pool, "co");
    const twoDevices = await call("res1", "PUT", "/v1/formulations/F-1/drafts/mine", { body: draft(4), baseRevision: 1 });
    expect(twoDevices.status).toBe(409);
    await expect(store.resolveConflict("formulation_drafts", `F-1/${res1Id}`, twoDevices.json.error.conflictId, "applied", "someone-else", 2)).rejects.toMatchObject({ code: "not_your_draft" });
    const conflicts = (await call("res1", "GET", "/v1/formulations/F-1/drafts/mine/conflicts")).json as unknown as Array<{ conflictId: string }>;
    expect(conflicts.map((c) => c.conflictId)).toEqual([twoDevices.json.error.conflictId]);
    expect((await call("res1", "POST", `/v1/formulations/F-1/drafts/mine/conflicts/${twoDevices.json.error.conflictId}/resolve`, { resolution: "applied", baseRevision: 2 })).json).toEqual({ revision: 3 });
    expect((await pg!.pool.query("SELECT count(*)::int AS n FROM formulation_draft_revisions WHERE owner_id=$1", [res1Id])).rows[0].n).toBe(3);
  });

  it("validates drafts with the shared contract", async () => {
    expect((await call("res1", "PUT", "/v1/formulations/F-2/drafts/mine", { body: draft(1), baseRevision: 0 })).json.error.code).toBe("invalid_draft");
    expect((await call("res1", "PUT", "/v1/formulations/F-1/drafts/mine", { body: { formulationId: "F-1" }, baseRevision: 3 })).json.error.code).toBe("invalid_draft");
  });
});

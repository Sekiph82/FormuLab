import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeVersionContentHash, type FormulationVersion } from "@formulab/shared";
import { startTempPostgres, type TempPostgres } from "./testPostgres";
import { loadMigrations, migrate } from "./migrate";
import { ABANDONED_JOB_ERROR, FormulationStore, PgJobStore, RecordStore, StoreError } from "./stores";
import { JobRunner } from "../jobs/runner";
import type { Executor } from "../jobs/executors";

// ECO-02.003 — central PostgreSQL store. Runs against a throwaway local cluster.
let pg: TempPostgres | undefined;
beforeAll(async () => {
  pg = await startTempPostgres();
  if (pg) await migrate(pg.pool);
}, 120_000);
afterAll(async () => {
  await pg?.stop();
}, 60_000);

const need = () => {
  if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN); the central store cannot be tested here.");
  return pg;
};

async function version(id: string, n: number): Promise<FormulationVersion> {
  const v = {
    id, formulationId: "f1", versionNumber: n, basisBatchKg: "100", status: "concept", createdAt: "2026-12-03T00:00:00Z",
    lines: [{ id: "l1", lineNumber: 1, phase: "A", displayName: "Water", percent: "100", isQsToHundred: false, functions: [], provenance: { origin: "chemist_override", evidenceClaimIds: [] } }],
  } as unknown as FormulationVersion;
  return { ...v, contentHash: await computeVersionContentHash(v) };
}

describe("migrations", () => {
  it("are idempotent and refuse an applied migration whose file changed", async () => {
    const { pool } = need();
    expect(await migrate(pool)).toEqual([]);
    const changed = loadMigrations().map((m) => ({ ...m, sha256: "0".repeat(64) }));
    await expect(migrate(pool, changed)).rejects.toThrow(/was changed after it was applied/);
    const n = await pool.query("SELECT count(*)::int AS n FROM append_only_collections");
    expect(n.rows[0].n).toBe(61);
  });
});

describe("records", () => {
  it("keeps every revision and refuses rewriting an append-only record, also at the database level", async () => {
    const { pool } = need();
    const store = new RecordStore(pool, "co-1");
    expect(await store.put("materials", "M-1", { code: "M-1", displayName: "Water" }, "u1")).toEqual({ revision: 1 });
    expect(await store.put("materials", "M-1", { code: "M-1", displayName: "Purified water" }, "u2")).toEqual({ revision: 2 });
    expect((await store.history("materials", "M-1")).map((h) => [h.revision, h.written_by])).toEqual([[1, "u1"], [2, "u2"]]);
    await store.put("lab_sample_events", "e1", { id: "e1" }, "u1");
    await expect(store.put("lab_sample_events", "e1", { id: "e1", tampered: true }, "u1")).rejects.toMatchObject({ code: "append_only" });
    await expect(pool.query("UPDATE records SET body='{}' WHERE collection='lab_sample_events'")).rejects.toThrow(/append-only/);
    await expect(pool.query("DELETE FROM record_revisions")).rejects.toThrow(/immutable/);
    await expect(store.put("not_a_collection", "x", {}, "u1")).rejects.toBeInstanceOf(StoreError);
    expect(await new RecordStore(pool, "co-2").get("materials", "M-1")).toBeUndefined();
  });
});

describe("formulations", () => {
  it("stores write-once versions only with a valid content hash and binds approvals to the stored digest", async () => {
    const { pool } = need();
    const store = new FormulationStore(pool, "co-1");
    await store.putFormulation("f1", { id: "f1", name: "Shampoo" }, "u1");
    const v1 = await version("v1", 1);
    await store.addVersion(v1, "u1");
    await expect(store.addVersion(v1, "u1")).rejects.toMatchObject({ code: "version_exists" });
    const tampered = { ...(await version("v2", 2)), basisBatchKg: "200" } as FormulationVersion;
    await expect(store.addVersion(tampered, "u1")).rejects.toMatchObject({ code: "content_hash_mismatch" });
    const { contentHash: _drop, ...noHash } = await version("v3", 3);
    await expect(store.addVersion(noHash as FormulationVersion, "u1")).rejects.toMatchObject({ code: "content_hash_absent" });
    await expect(pool.query("UPDATE formulation_versions SET body='{}'")).rejects.toThrow(/immutable/);

    const approval = await store.addApproval({ id: "a1", formulationId: "f1", versionId: "v1", decision: "approved", versionContentHash: { digest: "f".repeat(64) } });
    expect((approval.versionContentHash as { digest: string }).digest).toBe(v1.contentHash!.digest);
    await expect(store.addApproval({ id: "a2", formulationId: "f1", versionId: "missing" })).rejects.toMatchObject({ code: "unknown_version" });
    await store.appendAudit("f1", { action: "version.saved" });
    await expect(pool.query("DELETE FROM audit_events")).rejects.toThrow(/immutable/);
    expect((await store.versions("f1")).map((v) => v.id)).toEqual(["v1"]);
  });
});

describe("PostgreSQL job queue", () => {
  it("ends jobs whose server process stopped instead of leaving them running forever (ECO-02.010)", async () => {
    const pool = pg!.pool;
    const store = new PgJobStore(pool, "co-live");
    const runnerStore = new PgJobStore(pool);
    const dead = await store.create("echo", { n: 1 }, "u1");
    const cancelling = await store.create("echo", { n: 2 }, "u1");
    const alive = await store.create("echo", { n: 3 }, "u1");
    for (let i = 0; i < 3; i++) await runnerStore.claimNext(i < 2 ? "worker-dead" : "worker-alive", ["echo"]);
    await runnerStore.requestCancel(cancelling.id);
    await pool.query("UPDATE jobs SET heartbeat_at = now() - interval '5 minutes' WHERE worker_id='worker-dead'");
    await runnerStore.heartbeat("worker-alive", [alive.id]);
    expect(await runnerStore.reapAbandoned(120)).toBe(2);
    expect(await store.get(dead.id)).toMatchObject({ state: "failed", error: ABANDONED_JOB_ERROR });
    expect(await store.get(cancelling.id)).toMatchObject({ state: "cancelled" });
    expect((await store.get(alive.id))!.state).toBe("running");
    // A late answer from the stopped worker does not overwrite the recorded outcome.
    await runnerStore.finish(dead.id, { state: "cancelled" });
    expect((await store.get(dead.id))!.state).toBe("failed");
  });

  it("lets two runners share the queue without running a job twice, and keeps progress in order", async () => {
    const { pool } = need();
    const store = new PgJobStore(pool, "co-1");
    const seen: string[] = [];
    const exec: Executor = {
      kind: "count",
      timeoutMs: 10_000,
      run: async (input, ctx) => {
        seen.push((input as { n: number }).n.toString());
        for (let i = 1; i <= 3; i++) ctx.progress(`step ${i}`);
        await new Promise((r) => setTimeout(r, 50));
        return { ok: true };
      },
      identity: () => ({ kind: "count", sharedScope: "test" }),
    };
    const jobs = await Promise.all(Array.from({ length: 6 }, (_, n) => store.create("count", { n }, "u1")));
    const a = new JobRunner(store, [exec], 3);
    const b = new JobRunner(store, [exec], 3);
    await Promise.all([...(await a.tick()), ...(await b.tick())]);
    expect(seen.sort()).toEqual(["0", "1", "2", "3", "4", "5"]);
    for (const j of jobs) {
      const done = (await store.get(j.id))!;
      expect(done.state).toBe("succeeded");
      expect(done.result!.output).toEqual({ ok: true });
    }
    await new Promise((r) => setTimeout(r, 100));
    expect((await store.get(jobs[0].id))!.progress.map((p) => p.message)).toEqual(["step 1", "step 2", "step 3"]);
    const queued = await store.create("count", { n: 9 }, "u1");
    expect(await store.requestCancel(queued.id)).toBe(true);
    expect((await store.get(queued.id))!.state).toBe("cancelled");
    expect(await store.requestCancel(queued.id)).toBe(false);
    expect(await new PgJobStore(pool, "co-2").get(jobs[0].id)).toBeUndefined();
  });
});

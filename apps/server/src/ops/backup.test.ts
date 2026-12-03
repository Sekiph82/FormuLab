import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { startTempPostgres, pgBin, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { RecordStore } from "../db/stores";
import { AuthService } from "../auth/service";
import { backup, restore } from "./backup";

// ECO-02.009 — backup and restore.
let pg: TempPostgres | undefined;
let dir = "";
beforeAll(async () => {
  pg = await startTempPostgres();
  dir = mkdtempSync(join(tmpdir(), "formulab-backup-"));
}, 120_000);
afterAll(async () => {
  await pg?.stop();
  rmSync(dir, { recursive: true, force: true });
}, 60_000);

const otherDb = async (name: string) => {
  const admin = new Pool({ connectionString: pg!.url.replace(/\/formulab_test$/, "/postgres"), max: 1 });
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  return pg!.url.replace(/\/formulab_test$/, `/${name}`);
};

describe("server backup and restore", () => {
  it("restores everything into an empty database, verified, with the immutability rules intact", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    await migrate(pg.pool);
    const store = new RecordStore(pg.pool, "co");
    await store.put("materials", "M-1", { code: "M-1", name: "Water" }, "u1");
    await store.put("materials", "M-1", { code: "M-1", name: "Purified water" }, "u2");
    await new AuthService(pg.pool).createUser({ companyId: "co", username: "ana", displayName: "Ana", role: "researcher", password: "ana-password-123" });

    const file = join(dir, "formulab.dump");
    const manifest = await backup(pg.url, file, { pgBin: pgBin(), serverVersion: "test" });
    expect(manifest.dumpSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.rowCounts).toMatchObject({ records: 1, record_revisions: 2, users: 1 });
    expect(manifest.migrations[0]).toMatch(/^1:001_initial.sql:[0-9a-f]{64}$/);

    const target = await otherDb("restored");
    const restored = await restore(target, file, { pgBin: pgBin() });
    expect(restored.rowCounts).toEqual(manifest.rowCounts);
    const r = new Pool({ connectionString: target, max: 1 });
    expect((await r.query("SELECT body->>'name' AS name FROM records")).rows).toEqual([{ name: "Purified water" }]);
    await expect(r.query("DELETE FROM record_revisions")).rejects.toThrow(/immutable/);
    // The restored database is a working server database: login hash and migrations check out.
    expect(await migrate(r)).toEqual([]);
    expect((await new AuthService(r).login("ana", "ana-password-123")).user.username).toBe("ana");
    await r.end();

    // Never over existing data, never from a damaged file.
    await expect(restore(target, file, { pgBin: pgBin() })).rejects.toThrow(/not empty/);
    const damaged = join(dir, "damaged.dump");
    writeFileSync(damaged, Buffer.concat([readFileSync(file), Buffer.from("x")]));
    writeFileSync(`${damaged}.manifest.json`, readFileSync(`${file}.manifest.json`));
    await expect(restore(await otherDb("second"), damaged, { pgBin: pgBin() })).rejects.toThrow(/does not match its manifest/);
  }, 120_000);
});

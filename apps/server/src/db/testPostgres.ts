/**
 * Test helper: a throwaway PostgreSQL cluster in a temp folder (trust auth on 127.0.0.1, random port),
 * removed afterwards. Uses the PostgreSQL binaries from FORMULAB_PG_BIN or the default Windows install.
 * Returns undefined when no binaries exist, so tests can skip with a stated reason.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";

export interface TempPostgres {
  pool: Pool;
  url: string;
  stop(): Promise<void>;
}

export function pgBin(): string | undefined {
  const candidates = [process.env.FORMULAB_PG_BIN, "C:\\Program Files\\PostgreSQL\\18\\bin", "C:\\Program Files\\PostgreSQL\\17\\bin", "C:\\Program Files\\PostgreSQL\\16\\bin", "/usr/lib/postgresql/16/bin"];
  return candidates.find((d): d is string => Boolean(d && existsSync(join(d, process.platform === "win32" ? "initdb.exe" : "initdb"))));
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });

export async function startTempPostgres(): Promise<TempPostgres | undefined> {
  const bin = pgBin();
  if (!bin) return undefined;
  const dir = mkdtempSync(join(tmpdir(), "formulab-pg-"));
  const data = join(dir, "data");
  execFileSync(join(bin, "initdb"), ["-D", data, "-U", "formulab", "-A", "trust", "-E", "UTF8", "--no-instructions"], { stdio: "ignore" });
  const port = await freePort();
  const pgCtl = join(bin, "pg_ctl");
  execFileSync(pgCtl, ["-D", data, "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off`, "-l", join(dir, "log.txt"), "-w", "start"], { stdio: "ignore" });
  const admin = new Pool({ host: "127.0.0.1", port, user: "formulab", database: "postgres" });
  await admin.query("CREATE DATABASE formulab_test");
  await admin.end();
  const url = `postgres://formulab@127.0.0.1:${port}/formulab_test`;
  const pool = new Pool({ connectionString: url, max: 8 });
  return {
    pool,
    url,
    async stop() {
      await pool.end();
      await new Promise<void>((r) => spawn(pgCtl, ["-D", data, "-m", "immediate", "-w", "stop"], { stdio: "ignore" }).on("close", () => r()));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

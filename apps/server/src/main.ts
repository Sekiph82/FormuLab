import { resolve } from "node:path";
import { Pool } from "pg";
import { createApp, lockDigest } from "./app";
import { MemoryJobStore, type JobStore } from "./jobs/store";
import { JobRunner } from "./jobs/runner";
import { defaultExecutors } from "./jobs/executors";
import { migrate } from "./db/migrate";
import { PgJobStore } from "./db/stores";

const env = process.env;
const port = Number(env.FORMULAB_SERVER_PORT ?? 8787);
// Loopback only until ECO-02.004 adds bearer authentication.
const host = "127.0.0.1";
const repoRoot = resolve(env.FORMULAB_REPO_ROOT ?? process.cwd());
const pythonLockPath = env.FORMULAB_PYTHON_LOCK;
const companyId = env.FORMULAB_COMPANY_ID ?? "default";

async function main() {
  let store: JobStore;
  if (env.DATABASE_URL) {
    const pool = new Pool({ connectionString: env.DATABASE_URL });
    const ran = await migrate(pool);
    if (ran.length) console.log(`applied migrations ${ran.join(", ")}`);
    store = new PgJobStore(pool, companyId);
  } else {
    // Development only: without DATABASE_URL jobs live in memory and are lost on restart.
    console.warn("DATABASE_URL is not set; using an in-memory job store");
    store = new MemoryJobStore();
  }
  const runner = new JobRunner(
    store,
    defaultExecutors({
      python: env.FORMULAB_PYTHON ?? "python",
      repoRoot,
      pythonLockSha256: lockDigest(pythonLockPath),
      dataDirs: Object.fromEntries(
        [["library_dir", env.FORMULAB_LIBRARY_DIR], ["materials_dir", env.FORMULAB_MATERIALS_DIR], ["out_dir", env.FORMULAB_OUT_DIR]]
          .filter((e): e is [string, string] => Boolean(e[1]))
          .map(([k, v]) => [k, resolve(v)]),
      ),
    }),
    Number(env.FORMULAB_JOB_CONCURRENCY ?? 2),
  );
  runner.start();
  createApp({ pythonLockPath, jobs: { store, runner } }).listen(port, host, () => {
    console.log(`formulab-server listening on http://${host}:${port}`);
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

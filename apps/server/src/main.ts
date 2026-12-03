import { resolve } from "node:path";
import { createApp, lockDigest } from "./app";
import { MemoryJobStore } from "./jobs/store";
import { JobRunner } from "./jobs/runner";
import { defaultExecutors } from "./jobs/executors";

const env = process.env;
const port = Number(env.FORMULAB_SERVER_PORT ?? 8787);
// Loopback only until ECO-02.004 adds bearer authentication.
const host = "127.0.0.1";
const repoRoot = resolve(env.FORMULAB_REPO_ROOT ?? process.cwd());
const pythonLockPath = env.FORMULAB_PYTHON_LOCK;

// ponytail: in-memory job store until the PostgreSQL store lands in ECO-02.003.
const store = new MemoryJobStore();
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

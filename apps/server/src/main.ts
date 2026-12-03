import { resolve } from "node:path";
import { Pool } from "pg";
import { APPROVAL_ROLES } from "@formulab/shared";
import { SERVER_VERSION, createApp, lockDigest } from "./app";
import { backup, restore } from "./ops/backup";
import { MemoryJobStore } from "./jobs/store";
import { JobRunner } from "./jobs/runner";
import { defaultExecutors } from "./jobs/executors";
import { migrate } from "./db/migrate";
import { DraftStore, PgJobStore, RecordStore } from "./db/stores";
import { AuthService } from "./auth/service";
import { OidcVerifier } from "./auth/oidc";
import { Importer } from "./db/importer";
import { ErpClient } from "./erp/client";
import { ErpSync, readProjections } from "./erp/sync";
import { ErpCommands } from "./erp/commands";
import { ErpArtifacts } from "./erp/artifacts";
import { FormulaReleases } from "./erp/releases";

const env = process.env;
const repoRoot = resolve(env.FORMULAB_REPO_ROOT ?? process.cwd());
const pythonLockPath = env.FORMULAB_PYTHON_LOCK;

function executors() {
  return defaultExecutors({
    python: env.FORMULAB_PYTHON ?? "python",
    repoRoot,
    pythonLockSha256: lockDigest(pythonLockPath),
    dataDirs: Object.fromEntries(
      [["library_dir", env.FORMULAB_LIBRARY_DIR], ["materials_dir", env.FORMULAB_MATERIALS_DIR], ["out_dir", env.FORMULAB_OUT_DIR]]
        .filter((e): e is [string, string] => Boolean(e[1]))
        .map(([k, v]) => [k, resolve(v)]),
    ),
  });
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

/** `create-user --company C --username U --role R --display "Name"`; the password is read from stdin. */
async function createUser(pool: Pool, args: string[]) {
  const arg = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const [companyId, username, role, displayName] = [arg("company"), arg("username"), arg("role"), arg("display")];
  if (!companyId || !username || !role || !displayName) throw new Error("usage: create-user --company C --username U --role R --display NAME (password on stdin)");
  if (!(APPROVAL_ROLES as readonly string[]).includes(role)) throw new Error(`role must be one of ${APPROVAL_ROLES.join(", ")}`);
  const user = await new AuthService(pool).createUser({ companyId, username, role, displayName, password: await readStdin() });
  console.log(`created ${user.username} (${user.role}) in ${user.companyId}`);
}

async function main() {
  const port = Number(env.FORMULAB_SERVER_PORT ?? 8787);
  const concurrency = Number(env.FORMULAB_JOB_CONCURRENCY ?? 2);
  if (!env.DATABASE_URL) {
    // Development only: no database, no authentication, loopback only, jobs lost on restart.
    console.warn("DATABASE_URL is not set: in-memory jobs, no authentication, listening on 127.0.0.1 only");
    const store = new MemoryJobStore();
    const runner = new JobRunner(store, executors(), concurrency);
    runner.start();
    createApp({ pythonLockPath, jobs: { storeFor: () => store, runner } }).listen(port, "127.0.0.1", () => console.log(`formulab-server listening on http://127.0.0.1:${port}`));
    return;
  }
  const flag = (name: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  if (process.argv[2] === "restore") {
    // Into a new, empty database only; checked against the backup's manifest (ECO-02.009).
    const file = flag("in");
    if (!file) throw new Error("usage: restore --in FILE (FILE.manifest.json beside it)");
    const out = await restore(env.DATABASE_URL, resolve(file), { pgBin: env.FORMULAB_PG_BIN });
    console.log(`restored and verified: ${JSON.stringify(out.rowCounts)}`);
    return;
  }
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  const ran = await migrate(pool);
  if (process.argv[2] === "backup") {
    const file = flag("out");
    if (!file) throw new Error("usage: backup --out FILE");
    await pool.end();
    const m = await backup(env.DATABASE_URL, resolve(file), { pgBin: env.FORMULAB_PG_BIN, serverVersion: SERVER_VERSION });
    console.log(`backup written: ${m.dumpFile} sha256 ${m.dumpSha256} (${m.dumpBytes} bytes)`);
    return;
  }
  if (ran.length) console.log(`applied migrations ${ran.join(", ")}`);
  // ECO-03.002: company identity provider. Without it, only FormuLab accounts with passwords sign in.
  const oidc = env.FORMULAB_IDP_ISSUER
    ? new OidcVerifier({ issuer: env.FORMULAB_IDP_ISSUER, audience: env.FORMULAB_IDP_AUDIENCE ?? "formulab-server", clientId: env.FORMULAB_IDP_DESKTOP_CLIENT_ID ?? "formulab-desktop", scopes: env.FORMULAB_IDP_SCOPES ?? "openid profile offline_access" })
    : undefined;
  // ECO-03.006: company systems allowed to call specialist services, "client-id=company,…".
  const serviceClients = Object.fromEntries((env.FORMULAB_SERVICE_CLIENTS ?? "").split(",").map((p) => p.trim().split("=")).filter((p) => p.length === 2 && p[0] && p[1]));
  if (process.argv[2] === "link-idp") {
    const u = await new AuthService(pool).linkIdpSubject(flag("username") ?? "", flag("subject") ?? "");
    console.log(`linked ${u.username} to IdP subject ${u.idpSubject}`);
    await pool.end();
    return;
  }
  if (process.argv[2] === "create-user") {
    await createUser(pool, process.argv.slice(3));
    await pool.end();
    return;
  }
  // ECO-03.003: one FormuLab company follows the ERP change feed with the server's service account.
  const erpCompany = env.FORMULAB_ERP_COMPANY;
  let erpSync: ErpSync | undefined;
  let erpClient: ErpClient | undefined;
  if (env.FORMULAB_ERP_URL && erpCompany) {
    const need = (k: string) => env[k] ?? (() => { throw new Error(`${k} is required with FORMULAB_ERP_URL`); })();
    erpClient = new ErpClient({
      baseUrl: env.FORMULAB_ERP_URL,
      tokenUrl: need("FORMULAB_ERP_TOKEN_URL"),
      clientId: need("FORMULAB_ERP_CLIENT_ID"),
      clientSecret: need("FORMULAB_ERP_CLIENT_SECRET"),
      scope: env.FORMULAB_ERP_SCOPE ?? "feed.read commands.write artifacts.write formula_release.import",
      audience: env.FORMULAB_ERP_AUDIENCE ?? "povu-erp-api",
      clientVersion: `formulab/${SERVER_VERSION}`,
    });
    erpSync = new ErpSync(pool, erpCompany, erpClient);
    const outgoing = new ErpCommands(pool, erpCompany, erpClient);
    let busy = false;
    const tick = () => {
      if (busy) return;
      busy = true;
      erpSync!.run().then((r) => outgoing.retryQueued().then(() => outgoing.refreshPending(Number(env.FORMULAB_ERP_DECISION_SECONDS ?? 3600) * 1000)).then(() => new FormulaReleases(pool, erpCompany, erpClient).retryPending()).then(() => r)).then((r) => r.applied && console.log(`erp sync: ${JSON.stringify(r)}`), (e) => console.error(`erp sync: ${e instanceof Error ? e.message : e}`)).finally(() => { busy = false; });
    };
    tick();
    setInterval(tick, Number(env.FORMULAB_ERP_SYNC_SECONDS ?? 60) * 1000);
  }
  const runner = new JobRunner(new PgJobStore(pool), executors(), concurrency);
  runner.start();
  // TLS is terminated by the reverse proxy in front of the server (ECO-02.009).
  const host = env.FORMULAB_SERVER_HOST ?? "127.0.0.1";
  createApp({
    pythonLockPath,
    auth: new AuthService(pool, oidc, serviceClients),
    jobs: { storeFor: (companyId) => new PgJobStore(pool, companyId), runner },
    records: (companyId) => new RecordStore(pool, companyId),
    drafts: (companyId) => new DraftStore(pool, companyId),
    importer: (companyId) => new Importer(pool, companyId),
    // Commands go to the ERP only for the company bound to it; other companies' commands stay stored.
    pool,
    desktopReleases: env.FORMULAB_DESKTOP_RELEASES_DIR ? { dir: resolve(env.FORMULAB_DESKTOP_RELEASES_DIR), publicUrl: env.FORMULAB_PUBLIC_URL ?? `http://${host}:${port}` } : undefined,
    releases: (companyId) => new FormulaReleases(pool, companyId, companyId === erpCompany ? erpClient : undefined),
    erpArtifacts: (companyId) => new ErpArtifacts(pool, companyId, companyId === erpCompany ? erpClient : undefined),
    erpCommands: (companyId) => new ErpCommands(pool, companyId, companyId === erpCompany ? erpClient : undefined),
    erp: (companyId) => ({
      status: async () => (erpSync && companyId === erpCompany ? { configured: true, ...(await erpSync.status()) } : { configured: false }),
      list: (entity, includeTombstoned) => readProjections(pool, companyId, entity, includeTombstoned),
    }),
  }).listen(port, host, () => console.log(`formulab-server listening on http://${host}:${port}`));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

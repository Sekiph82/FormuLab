/**
 * ECO-02.009 — server backup and restore.
 *
 * `backup` writes a PostgreSQL custom-format dump plus a manifest (SHA-256 of the dump, applied
 * migrations, row counts of the evidence tables). `restore` checks the dump against its manifest,
 * refuses a target database that already has FormuLab tables (a restore never overwrites data), and
 * after restoring compares every row count with the manifest.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { Pool } from "pg";

const run = promisify(execFile);

/** Tables whose row counts prove a restore is complete. */
export const COUNTED_TABLES = [
  "records", "record_revisions", "formulations", "formulation_versions", "approval_records", "audit_events",
  "jobs", "users", "access_log", "record_conflicts", "record_conflict_resolutions", "formulation_drafts",
  "formulation_draft_revisions", "migration_batches", "migration_batch_items",
] as const;

export interface BackupManifest {
  format: "formulab-server-backup-v1";
  createdAt: string;
  serverVersion: string;
  dumpFile: string;
  dumpSha256: string;
  dumpBytes: number;
  migrations: string[];
  rowCounts: Record<string, number>;
}

const tool = (pgBin: string | undefined, name: string) => (pgBin ? join(pgBin, process.platform === "win32" ? `${name}.exe` : name) : name);

async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function counts(pool: Pool): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of COUNTED_TABLES) out[t] = (await pool.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
  return out;
}

export async function backup(databaseUrl: string, outFile: string, opts: { pgBin?: string; serverVersion: string }): Promise<BackupManifest> {
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const migrations = (await pool.query("SELECT version, name, sha256 FROM schema_migrations ORDER BY version")).rows.map((r) => `${r.version}:${r.name}:${r.sha256}`);
    const before = await counts(pool);
    await run(tool(opts.pgBin, "pg_dump"), ["--format=custom", "--no-owner", "--no-privileges", `--file=${outFile}`, `--dbname=${databaseUrl}`], { maxBuffer: 64 * 1024 * 1024 });
    const manifest: BackupManifest = {
      format: "formulab-server-backup-v1",
      createdAt: new Date().toISOString(),
      serverVersion: opts.serverVersion,
      dumpFile: outFile.split(/[\\/]/).pop()!,
      dumpSha256: await sha256File(outFile),
      dumpBytes: statSync(outFile).size,
      migrations,
      rowCounts: before,
    };
    writeFileSync(`${outFile}.manifest.json`, JSON.stringify(manifest, null, 2));
    return manifest;
  } finally {
    await pool.end();
  }
}

export async function restore(databaseUrl: string, inFile: string, opts: { pgBin?: string }): Promise<{ rowCounts: Record<string, number> }> {
  const manifest = JSON.parse(readFileSync(`${inFile}.manifest.json`, "utf8")) as BackupManifest;
  if (manifest.format !== "formulab-server-backup-v1") throw new Error("not a FormuLab Server backup manifest");
  if ((await sha256File(inFile)) !== manifest.dumpSha256) throw new Error("the backup file does not match its manifest (SHA-256 differs); nothing was restored");
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const existing = await pool.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'");
    if (existing.rows[0].n > 0) throw new Error("the target database is not empty; restore only into a new, empty database");
    await run(tool(opts.pgBin, "pg_restore"), ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", `--dbname=${databaseUrl}`, inFile], { maxBuffer: 64 * 1024 * 1024 });
    const after = await counts(pool);
    for (const t of COUNTED_TABLES) {
      if (after[t] !== manifest.rowCounts[t]) throw new Error(`restore incomplete: ${t} has ${after[t]} rows, the backup had ${manifest.rowCounts[t]}`);
    }
    const migrations = (await pool.query("SELECT version, name, sha256 FROM schema_migrations ORDER BY version")).rows.map((r) => `${r.version}:${r.name}:${r.sha256}`);
    if (JSON.stringify(migrations) !== JSON.stringify(manifest.migrations)) throw new Error("restore incomplete: applied migrations differ from the backup");
    return { rowCounts: after };
  } finally {
    await pool.end();
  }
}

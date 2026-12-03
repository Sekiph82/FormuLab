/**
 * ECO-02.003 — schema migrations. Files `NNN_name.sql` run in order, each in its own transaction, and
 * are recorded with their SHA-256; an already applied migration whose file changed is refused rather
 * than silently re-run. Append-only collection names are synced from the shared list (add-only).
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { MASTERDATA_APPEND_ONLY_COLLECTIONS } from "@formulab/shared";

/** Next to this module in source, next to dist/server.mjs in the bundle (the build copies them). */
export const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations/", import.meta.url));

export interface Migration {
  version: number;
  name: string;
  sql: string;
  sha256: string;
}

export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((f) => {
      const sql = readFileSync(join(dir, f), "utf8");
      return { version: Number(f.slice(0, 3)), name: f, sql, sha256: createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex") };
    });
}

export async function migrate(pool: Pool, migrations = loadMigrations()): Promise<number[]> {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, name text NOT NULL, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
  );
  const applied = new Map((await pool.query("SELECT version, sha256 FROM schema_migrations")).rows.map((r) => [r.version as number, r.sha256 as string]));
  const ran: number[] = [];
  for (const m of migrations) {
    const prior = applied.get(m.version);
    if (prior) {
      if (prior !== m.sha256) throw new Error(`migration ${m.name} was changed after it was applied`);
      continue;
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(m.sql);
      await client.query("INSERT INTO schema_migrations (version, name, sha256) VALUES ($1, $2, $3)", [m.version, m.name, m.sha256]);
      await client.query("COMMIT");
      ran.push(m.version);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  await pool.query(
    "INSERT INTO append_only_collections (collection) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING",
    [[...MASTERDATA_APPEND_ONLY_COLLECTIONS]],
  );
  return ran;
}

/**
 * ECO-03.003 — ERP master data into FormuLab projections, from the ERP change feed.
 *
 * - First load (and after `410 cursor_expired` or a sequence gap): a consistent snapshot, applied in one
 *   transaction; records the snapshot no longer has are marked tombstoned (never deleted).
 * - Then the feed from the snapshot's resume cursor, page by page; each page is applied in one
 *   transaction together with the new cursor, so a crash never skips or double-applies a page.
 * - A record version is applied once: an event whose version is not newer than the stored one is skipped.
 * - Every received version is kept in `erp_projection_history`.
 * - The ERP company of every page must be the one this FormuLab company is bound to.
 */
import type { Pool, PoolClient } from "pg";
import { isErpFeedEntity, verifiedReplacements } from "@formulab/shared";
import type { ErpClient } from "./client";
import { tx } from "../db/stores";

export interface ChangeEvent {
  sequence: number;
  event_id: string;
  company_id: string;
  entity: string;
  record_id: string;
  op: "upsert" | "tombstone";
  version: number;
  committed_at: string;
  data?: Record<string, unknown>;
}

export interface SyncReport {
  snapshot: boolean;
  snapshotReason?: string;
  /** Last applied sequence the ERP accepted as acknowledged (contract 1.7.0). */
  acked?: number;
  ackError?: string;
  applied: number;
  skipped: number;
  ignoredEntities: number;
  tombstonedByAbsence: number;
  lastSequence: number;
}

export class ErpSyncError extends Error {}

const PAGE = 500;

async function apply(c: PoolClient, companyId: string, e: ChangeEvent, report: SyncReport) {
  if (!isErpFeedEntity(e.entity)) {
    report.ignoredEntities += 1;
    return;
  }
  if (e.op === "upsert" && (!e.data || typeof e.data !== "object")) throw new ErpSyncError(`event ${e.event_id}: an upsert without data`);
  const cur = await c.query("SELECT version FROM erp_projections WHERE company_id=$1 AND entity=$2 AND record_id=$3 FOR UPDATE", [companyId, e.entity, e.record_id]);
  if (cur.rowCount && (cur.rows[0].version as number) >= e.version) {
    report.skipped += 1;
    return;
  }
  const data = e.op === "upsert" ? JSON.stringify(e.data) : null;
  await c.query(
    `INSERT INTO erp_projections (company_id, entity, record_id, version, sequence, op, data, committed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (company_id, entity, record_id) DO UPDATE SET version=EXCLUDED.version, sequence=EXCLUDED.sequence, op=EXCLUDED.op,
       data=EXCLUDED.data, committed_at=EXCLUDED.committed_at, received_at=clock_timestamp()`,
    [companyId, e.entity, e.record_id, e.version, e.sequence, e.op, data, e.committed_at],
  );
  await c.query(
    `INSERT INTO erp_projection_history (company_id, entity, record_id, version, sequence, op, data, committed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT DO NOTHING`,
    [companyId, e.entity, e.record_id, e.version, e.sequence, e.op, data, e.committed_at],
  );
  if ((e.entity === "formula_release_decision" || e.entity === "pilot_batch_result") && e.op === "upsert") await recordReleaseEvent(c, companyId, e);
  report.applied += 1;
}

/**
 * ECO-03.016/.018: the ERP's approved pilot result (`pilot_batch_result`) and its decision on an imported
 * release (`formula_release_decision`, contract 1.7.0) become `pilot_feedback` / `erp_decision` release
 * events with source `erp`, once per applied ERP version. They are notes on the release: its own state is
 * unchanged, and a pilot result is production evidence, not a laboratory result. A release_id this company
 * never sent is left to the unmatched list.
 */
async function recordReleaseEvent(c: PoolClient, companyId: string, e: ChangeEvent) {
  const d = e.data as Record<string, unknown>;
  const releaseId = typeof d.release_id === "string" ? d.release_id : "";
  const mine = await c.query("SELECT 1 FROM formula_releases WHERE company_id=$1 AND release_id::text=$2", [companyId, releaseId]);
  if (!mine.rowCount) return;
  const s = (v: unknown, n: number) => (typeof v === "string" && v !== "" ? v.slice(0, n) : undefined);
  const pilot = e.entity === "pilot_batch_result";
  const approver = (d.approver ?? {}) as Record<string, unknown>;
  const detail = pilot
    ? { source: "erp", outcome: s(d.verdict, 40), notes: s(d.notes, 4000), batchCode: s(d.batch_no, 100), productionOrderNo: s(d.production_order_no, 100), decidedBy: s(approver.name, 200), decidedAt: s(d.approved_at, 40), erpRecordId: e.record_id, erpVersion: e.version }
    : { source: "erp", outcome: s(d.status, 40), notes: s(d.reason, 4000), decidedBy: s(d.decided_by, 200), decidedAt: s(d.decided_at, 40), pilotWaiver: d.pilot_waiver ?? undefined, erpRecordId: e.record_id, erpVersion: e.version };
  await c.query("INSERT INTO formula_release_events (release_id, event, detail, actor) VALUES ($1,$2,$3,'erp')", [releaseId, pilot ? "pilot_feedback" : "erp_decision", JSON.stringify(detail)]);
}

export class ErpSync {
  constructor(private readonly pool: Pool, private readonly companyId: string, private readonly client: ErpClient) {}

  private async state(c: PoolClient | Pool) {
    await c.query("INSERT INTO erp_sync_state (company_id) VALUES ($1) ON CONFLICT DO NOTHING", [this.companyId]);
    const r = await c.query("SELECT erp_company_id, cursor, last_sequence FROM erp_sync_state WHERE company_id=$1", [this.companyId]);
    return r.rows[0] as { erp_company_id: string | null; cursor: string | null; last_sequence: string | number };
  }

  private checkCompany(bound: string | null, seen: string) {
    if (bound && bound !== seen) throw new ErpSyncError(`the ERP answered for company ${seen}, but this FormuLab company is bound to ${bound}`);
  }

  private fail(status: number, body: any, what: string): never {
    throw new ErpSyncError(`${what}: ERP answered ${status}${body?.code ? ` ${body.code}` : body?.error?.code ? ` ${body.error.code}` : ""}`);
  }

  /** Sync until the feed is drained. Errors are recorded on the sync state and rethrown. */
  async run(): Promise<SyncReport> {
    const report: SyncReport = { snapshot: false, applied: 0, skipped: 0, ignoredEntities: 0, tombstonedByAbsence: 0, lastSequence: 0 };
    try {
      let st = await this.state(this.pool);
      if (!st.cursor) await this.snapshot(report, "first load");
      for (let pages = 0; pages < 10_000; pages++) {
        st = await this.state(this.pool);
        const res = await this.client.request("GET", `/api/v1/sync/feed?cursor=${encodeURIComponent(st.cursor!)}&limit=${PAGE}`);
        if (res.status === 410) {
          await this.snapshot(report, "cursor expired");
          continue;
        }
        if (res.status !== 200) this.fail(res.status, res.body, "change feed");
        const page = res.body as { company_id: string; events: ChangeEvent[]; next_cursor: string; has_more: boolean; high_watermark: number };
        this.checkCompany(st.erp_company_id, page.company_id);
        let last = Number(st.last_sequence);
        const gap = page.events.find((e, i) => e.sequence !== last + 1 + i);
        if (gap) {
          await this.snapshot(report, `sequence gap at ${gap.sequence} (expected ${last + 1 + page.events.indexOf(gap)})`);
          continue;
        }
        await tx(this.pool, async (c) => {
          for (const e of page.events) {
            this.checkCompany(page.company_id, e.company_id);
            await apply(c, this.companyId, e, report);
          }
          last += page.events.length;
          await c.query(
            "UPDATE erp_sync_state SET erp_company_id=$2, cursor=$3, last_sequence=$4, last_success_at=clock_timestamp(), last_error=NULL WHERE company_id=$1",
            [this.companyId, page.company_id, page.next_cursor, last],
          );
        });
        report.lastSequence = last;
        if (!page.has_more) break;
      }
      await this.ack(report);
      return report;
    } catch (e) {
      await this.pool.query("UPDATE erp_sync_state SET last_error=$2, last_error_at=clock_timestamp() WHERE company_id=$1", [this.companyId, String(e instanceof Error ? e.message : e)]);
      throw e;
    }
  }

  /**
   * Contract 1.7.0 (`POST /api/v1/sync/feed/ack`): tell the ERP every change up to the last sequence is
   * applied (committed above), so its sync health measures FormuLab's real lag. Best effort: the data is
   * already applied, and an ERP before 1.7.0 has no such endpoint, so a refusal is reported, not thrown.
   */
  private async ack(report: SyncReport) {
    const st = await this.state(this.pool);
    const sequence = Number(st.last_sequence);
    if (!(sequence > 0)) return;
    try {
      const res = await this.client.request("POST", "/api/v1/sync/feed/ack", { sequence });
      if (res.status === 200) report.acked = sequence;
      else report.ackError = `ERP answered ${res.status}`;
    } catch (e) {
      report.ackError = String(e instanceof Error ? e.message : e);
    }
  }

  private async snapshot(report: SyncReport, reason: string) {
    report.snapshot = true;
    report.snapshotReason = reason;
    const st = await this.state(this.pool);
    const res = await this.client.request("POST", "/api/v1/sync/snapshots", {});
    if (res.status !== 200 && res.status !== 201) this.fail(res.status, res.body, "snapshot");
    const m = res.body as { company_id: string; snapshot_id: string; as_of_sequence: number; entities: Array<{ entity: string; pages: number }>; resume_cursor: string };
    this.checkCompany(st.erp_company_id, m.company_id);
    const events: ChangeEvent[] = [];
    for (const { entity, pages } of m.entities) {
      for (let p = 1; p <= pages; p++) {
        const r = await this.client.request("GET", `/api/v1/sync/snapshots/${m.snapshot_id}/${encodeURIComponent(entity)}?page=${p}`);
        if (r.status !== 200) this.fail(r.status, r.body, `snapshot ${entity} page ${p}`);
        events.push(...((r.body as { events: ChangeEvent[] }).events ?? []));
      }
    }
    await tx(this.pool, async (c) => {
      const seen = new Set<string>();
      for (const e of events) {
        this.checkCompany(m.company_id, e.company_id);
        seen.add(`${e.entity}/${e.record_id}`);
        await apply(c, this.companyId, e, report);
      }
      // A record the consistent snapshot no longer contains was deleted or deactivated meanwhile.
      const live = await c.query("SELECT entity, record_id FROM erp_projections WHERE company_id=$1 AND op='upsert' AND sequence <= $2", [this.companyId, m.as_of_sequence]);
      for (const r of live.rows) {
        if (seen.has(`${r.entity}/${r.record_id}`)) continue;
        await c.query("UPDATE erp_projections SET op='tombstone', data=NULL, sequence=$4, received_at=clock_timestamp() WHERE company_id=$1 AND entity=$2 AND record_id=$3", [this.companyId, r.entity, r.record_id, m.as_of_sequence]);
        report.tombstonedByAbsence += 1;
      }
      await c.query(
        "UPDATE erp_sync_state SET erp_company_id=$2, cursor=$3, last_sequence=$4, last_snapshot=$5, last_success_at=clock_timestamp(), last_error=NULL WHERE company_id=$1",
        [this.companyId, m.company_id, m.resume_cursor, m.as_of_sequence, m.snapshot_id],
      );
    });
    report.lastSequence = m.as_of_sequence;
  }

  async status() {
    const st = await this.pool.query("SELECT erp_company_id, last_sequence, last_snapshot, last_success_at, last_error, last_error_at FROM erp_sync_state WHERE company_id=$1", [this.companyId]);
    const counts = await this.pool.query("SELECT entity, count(*) FILTER (WHERE op='upsert')::int AS active, count(*) FILTER (WHERE op='tombstone')::int AS tombstoned FROM erp_projections WHERE company_id=$1 GROUP BY entity ORDER BY entity", [this.companyId]);
    const state = st.rows[0] ?? null;
    const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
    // ECO-03.009: which duplicate local collections the ERP now replaces (verified, fresh, error-free).
    const replaced = verifiedReplacements({ state: state && { last_success_at: iso(state.last_success_at), last_error_at: iso(state.last_error_at) }, entities: counts.rows });
    return { state, entities: counts.rows, verifiedReplacements: replaced };
  }
}

/** Read side for the API: projections of one entity, active ones unless asked otherwise. */
export async function readProjections(pool: Pool, companyId: string, entity: string, includeTombstoned: boolean) {
  const r = await pool.query(
    `SELECT record_id, version, sequence, op, data, committed_at FROM erp_projections WHERE company_id=$1 AND entity=$2 ${includeTombstoned ? "" : "AND op='upsert'"} ORDER BY record_id`,
    [companyId, entity],
  );
  return r.rows.map((x) => ({ recordId: x.record_id, version: x.version, sequence: Number(x.sequence), op: x.op, data: x.data, committedAt: (x.committed_at as Date).toISOString() }));
}

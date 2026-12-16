import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { startTempPostgres, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { AuthService } from "../auth/service";
import { createApp } from "../app";
import { ErpClient } from "./client";
import { ErpSync, readProjections, type ChangeEvent } from "./sync";

// ECO-03.003 — ERP change feed and snapshot into FormuLab projections (mock ERP shaped like contract v1).
const ERP_CO = "0b5c2f4e-7a1d-4e6b-9c3a-2f8e1d4c6a01";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A small ERP: an event log, snapshots of the latest upserts, cursor expiry and request capture on demand. */
class MockErp {
  events: ChangeEvent[] = [];
  expireCursorOnce = false;
  acks: number[] = [];
  ackStatus = 200;
  rejectTokenOnce = false;
  company = ERP_CO;
  seen: Array<{ path: string; auth?: string; version?: string }> = [];
  tokens = 0;
  tokenForms: string[] = [];
  server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    this.seen.push({ path: url.pathname + url.search, auth: req.headers.authorization, version: req.headers["x-client-version"] as string });
    const send = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (url.pathname === "/token") {
      let form = "";
      for await (const c of req) form += c;
      this.tokenForms.push(form);
      this.tokens += 1;
      return send(200, { access_token: `tok-${this.tokens}`, expires_in: 3600 });
    }
    if (req.headers.authorization !== `Bearer tok-${this.tokens}`) return send(401, { code: "unauthorized" });
    if (this.rejectTokenOnce) {
      this.rejectTokenOnce = false;
      return send(401, { code: "token_expired" });
    }
    if (url.pathname === "/api/v1/sync/feed/ack" && req.method === "POST") {
      let raw = "";
      for await (const c of req) raw += c;
      const { sequence } = JSON.parse(raw) as { sequence: number };
      if (this.ackStatus !== 200) return send(this.ackStatus, { code: "not_found" });
      if (sequence > this.high()) return send(422, { code: "validation_failed" });
      this.acks.push(sequence);
      return send(200, { acked_sequence: sequence, high_watermark: this.high() });
    }
    if (url.pathname === "/api/v1/sync/feed") {
      if (this.expireCursorOnce) {
        this.expireCursorOnce = false;
        return send(410, { code: "cursor_expired" });
      }
      const after = Number((url.searchParams.get("cursor") ?? "c1.0").split(".")[1]);
      const limit = Number(url.searchParams.get("limit"));
      const page = this.events.filter((e) => e.sequence > after).slice(0, limit);
      const last = page.length ? page[page.length - 1].sequence : after;
      return send(200, { company_id: this.company, events: page, next_cursor: `c1.${last}`, has_more: this.events.some((e) => e.sequence > last), high_watermark: this.high() });
    }
    if (url.pathname === "/api/v1/sync/snapshots" && req.method === "POST") {
      const latest = this.latest();
      const entities = [...new Set(latest.map((e) => e.entity))].map((entity) => ({ entity, count: latest.filter((e) => e.entity === entity).length, pages: 1 }));
      return send(201, { company_id: this.company, snapshot_id: id(801), as_of_sequence: this.high(), entities, resume_cursor: `c1.${this.high()}`, expires_at: "2099-01-01T00:00:00Z" });
    }
    const snap = url.pathname.match(/^\/api\/v1\/sync\/snapshots\/[^/]+\/([a-z_]+)$/);
    if (snap) return send(200, { snapshot_id: id(801), as_of_sequence: this.high(), entity: snap[1], page: 1, events: this.latest().filter((e) => e.entity === snap[1]) });
    send(404, { code: "not_found" });
  });
  high() {
    return this.events.length ? this.events[this.events.length - 1].sequence : 0;
  }
  latest() {
    const byRecord = new Map<string, ChangeEvent>();
    for (const e of this.events) byRecord.set(e.record_id, e);
    return [...byRecord.values()].filter((e) => e.op === "upsert");
  }
  push(entity: string, record: number, op: "upsert" | "tombstone", version: number, data?: Record<string, unknown>) {
    const sequence = this.high() + 1;
    this.events.push({ sequence, event_id: id(9000 + sequence), company_id: ERP_CO, entity, record_id: id(record), op, version, committed_at: "2026-12-03T09:00:00Z", ...(data ? { data } : {}) });
  }
}

let pg: TempPostgres | undefined;
const erp = new MockErp();
let erpUrl = "";
let sync: ErpSync;

beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  await new Promise<void>((r) => erp.server.listen(0, "127.0.0.1", r));
  erpUrl = `http://127.0.0.1:${(erp.server.address() as AddressInfo).port}`;
  sync = new ErpSync(pg.pool, "co", new ErpClient({ baseUrl: erpUrl, tokenUrl: `${erpUrl}/token`, clientId: "formulab-server", clientSecret: "s3cret", scope: "feed.read", audience: "povu-erp-api", clientVersion: "formulab/0.1.0" }));
}, 120_000);
afterAll(async () => {
  erp.server.close();
  await pg?.stop();
}, 60_000);

const material = (n: number) => readProjections(pg!.pool, "co", "material", true).then((rows) => rows.find((r) => r.recordId === id(n)));

describe("ERP change feed into projections", () => {
  it("loads from a snapshot first, then follows the feed with the service account", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    erp.push("material", 1, "upsert", 1, { id: id(1), code: "RM-SLES-70", name: "SLES 70%", uom: "kg", is_active: true });
    erp.push("material", 2, "upsert", 1, { id: id(2), code: "RM-WATER", name: "Water", uom: "kg", is_active: true });
    erp.push("supplier_price", 3, "upsert", 1, { id: id(3), material_id: id(1), unit_price: "185.50", currency: "KES", valid_from: "2026-12-01" });
    const first = await sync.run();
    expect(first).toMatchObject({ snapshot: true, snapshotReason: "first load", applied: 3, lastSequence: 3 });
    expect(erp.tokenForms[0]).toContain("grant_type=client_credentials");
    expect(erp.tokenForms[0]).toContain("scope=feed.read");
    expect(erp.tokenForms[0]).toContain("audience=povu-erp-api");
    expect(erp.seen.every((s) => s.version === "formulab/0.1.0")).toBe(true);

    // Feed: a new version, a tombstone, a price change as a new effective-dated record.
    erp.push("material", 1, "upsert", 2, { id: id(1), code: "RM-SLES-70", name: "SLES 70% (Galaxy)", uom: "kg", is_active: true });
    erp.push("material", 2, "tombstone", 2);
    erp.push("supplier_price", 4, "upsert", 1, { id: id(4), material_id: id(1), unit_price: "190.00", currency: "KES", valid_from: "2027-01-01" });
    erp.push("hr_employee", 5, "upsert", 1, { id: id(5) });
    const second = await sync.run();
    expect(second).toMatchObject({ snapshot: false, applied: 3, ignoredEntities: 1, lastSequence: 7 });
    expect((await material(1))!.data).toMatchObject({ name: "SLES 70% (Galaxy)" });
    expect(await material(2)).toMatchObject({ op: "tombstone", data: null });
    expect((await readProjections(pg.pool, "co", "supplier_price", false)).map((p) => (p.data as { unit_price: string }).unit_price)).toEqual(["185.50", "190.00"]);
    const history = await pg.pool.query("SELECT version, data->>'name' AS name FROM erp_projection_history WHERE record_id=$1 ORDER BY version", [id(1)]);
    expect(history.rows).toEqual([{ version: 1, name: "SLES 70%" }, { version: 2, name: "SLES 70% (Galaxy)" }]);
    await expect(pg.pool.query("UPDATE erp_projection_history SET data=NULL")).rejects.toThrow(/immutable/);
    // Nothing new: nothing applied.
    expect(await sync.run()).toMatchObject({ applied: 0, snapshot: false });
  });

  it("re-snapshots after cursor expiry, marks records the ERP no longer has, and refreshes the token once on 401", async () => {
    // While FormuLab's cursor is expired, the price record 3 was deleted and its events pruned.
    erp.events = erp.events.filter((e) => e.record_id !== id(3));
    erp.push("material", 1, "upsert", 3, { id: id(1), code: "RM-SLES-70", name: "SLES 70% v3", uom: "kg", is_active: true });
    erp.expireCursorOnce = true;
    erp.rejectTokenOnce = true;
    const tokensBefore = erp.tokens;
    const r = await sync.run();
    expect(r).toMatchObject({ snapshot: true, snapshotReason: "cursor expired", tombstonedByAbsence: 1 });
    expect(erp.tokens).toBe(tokensBefore + 1);
    expect((await readProjections(pg!.pool, "co", "supplier_price", true)).find((p) => p.recordId === id(3))).toMatchObject({ op: "tombstone", data: null });
    expect((await material(1))!.data).toMatchObject({ name: "SLES 70% v3" });
  });

  it("refuses data for another ERP company and records the error", async () => {
    erp.company = "11111111-1111-4111-8111-111111111111";
    erp.push("material", 6, "upsert", 1, { id: id(6), code: "X" });
    await expect(sync.run()).rejects.toThrow(/bound to 0b5c2f4e/);
    expect(await material(6)).toBeUndefined();
    const st = await pg!.pool.query("SELECT last_error FROM erp_sync_state WHERE company_id='co'");
    expect(st.rows[0].last_error).toMatch(/another|bound to/);
    erp.company = ERP_CO;
    await sync.run();
    expect(await material(6)).toBeDefined();
  });

  it("serves projections to signed-in users by the entity's policy area", async () => {
    const auth = new AuthService(pg!.pool);
    await auth.createUser({ companyId: "co", username: "res", displayName: "Res", role: "researcher", password: "res-password-123" });
    const app = createApp({ auth, erp: (c) => ({ status: async () => ({ configured: true, ...(await sync.status()) }), list: (e, t) => readProjections(pg!.pool, c, e, t) }) });
    await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
    const { token } = (await (await fetch(`${base}/v1/auth/login`, { method: "POST", body: JSON.stringify({ username: "res", password: "res-password-123" }) })).json()) as { token: string };
    const get = (p: string) => fetch(`${base}${p}`, { headers: { authorization: `Bearer ${token}` } });
    const materials = (await (await get("/v1/erp/material")).json()) as Array<{ data: { code: string } }>;
    expect(materials.map((m) => m.data.code).sort()).toEqual(["RM-SLES-70", "X"]);
    expect(((await (await get("/v1/erp/material?includeTombstoned=1")).json()) as unknown[]).length).toBe(3);
    expect((await get("/v1/erp/hr_employee")).status).toBe(404);
    const status = (await (await get("/v1/erp/status")).json()) as { entities: Array<{ entity: string; active: number }> };
    expect(status.entities.find((e) => e.entity === "material")).toMatchObject({ active: 2 });
    (app as Server).close();
  });

  it("keeps contract 1.6.0 BOM, lot, stock and fill projections and ignores PackLab-only entities", async () => {
    erp.push("bom", 20, "upsert", 1, { bom_code: "BOM-DISH-01", bom_type: "FORMULA", product_id: id(1), base_qty: "1000", base_uom: "kg" });
    erp.push("bom_line", 21, "upsert", 1, { bom_id: id(20), line_no: 1, component_type: "RAW", item_id: id(1), required_qty: "120", required_uom: "kg" });
    erp.push("lot", 22, "upsert", 1, { lot_number: "L-0001", expiry_date: "2027-12-01", is_quarantine: false, material_id: id(1) });
    erp.push("stock_balance", 23, "upsert", 1, { stock_type: "MATERIAL", material_id: id(1), lot_id: id(22), quantity_on_hand: "500", quantity_available: "450", is_blocked: false });
    erp.push("filling_target", 24, "upsert", 1, { profile_code: "FT-1", linked_packaging_bom_id: id(20) });
    erp.push("product_barcode", 25, "upsert", 1, { gtin: "06001234567890" });
    expect(await sync.run()).toMatchObject({ applied: 5, ignoredEntities: 1 });
    expect((await readProjections(pg!.pool, "co", "bom_line", false))[0]!.data).toMatchObject({ bom_id: id(20), required_qty: "120" });
    expect((await readProjections(pg!.pool, "co", "stock_balance", false))[0]!.data).toMatchObject({ quantity_available: "450" });
    expect(await readProjections(pg!.pool, "co", "product_barcode", true)).toEqual([]);
  });

  it("keeps the contract 1.7.0 entities and acknowledges what it applied", async () => {
    const release = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    erp.push("pilot_batch_result", 30, "upsert", 1, { release_id: release, production_order_no: "PIL-2026-0007", verdict: "passed", yield_pct: "95.00" });
    erp.push("formula_release_decision", 31, "upsert", 1, { release_id: release, status: "approved" });
    erp.push("coa_result", 32, "upsert", 1, { lot_id: id(22), coa_number: "SUP-COA-1", retest_date: "2027-11-02", results: [] });
    erp.push("product_release_spec", 33, "upsert", 1, { product_id: id(1), attribute: "pH", parameter_type: "NUMERIC", min: "6", max: "7.5" });
    const report = await sync.run();
    expect(report).toMatchObject({ applied: 4, ignoredEntities: 0, acked: erp.high() });
    expect(erp.acks[erp.acks.length - 1]).toBe(erp.high());
    expect((await readProjections(pg!.pool, "co", "pilot_batch_result", false))[0]!.data).toMatchObject({ release_id: release, verdict: "passed" });
    expect((await readProjections(pg!.pool, "co", "product_release_spec", false))[0]!.data).toMatchObject({ attribute: "pH", min: "6" });
    // An ERP without the acknowledgement endpoint does not fail the synchronization.
    erp.ackStatus = 404;
    erp.push("coa_result", 34, "upsert", 1, { lot_id: id(22), results: null });
    expect(await sync.run()).toMatchObject({ applied: 1, ackError: "ERP answered 404" });
    erp.ackStatus = 200;
  });

  it("records the ERP's pilot results and decisions on this company's releases as release events, once per version (ECO-03.016/.018)", async () => {
    const release = "3d6f0a6e-2c1b-4c8e-9a51-0e7b2f4d9c11";
    const other = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";
    await pg!.pool.query(
      "INSERT INTO formula_releases (release_id, company_id, formulation_id, version_id, release, release_sha256, version_sha256, created_by) VALUES ($1,'co','f1','v-decision','{}',$2,$2,'u1')",
      [release, "a".repeat(64)],
    );
    erp.push("formula_release_decision", 40, "upsert", 1, { release_id: release, status: "imported" });
    erp.push("formula_release_decision", 41, "upsert", 1, { release_id: other, status: "approved" });
    erp.push("pilot_batch_result", 42, "upsert", 1, { release_id: release, production_order_no: "PIL-2026-0009", batch_no: "PB-9", verdict: "passed_with_deviations", notes: "viscosity low", approver: { subject: id(703), name: "QA", role: "QA manager" }, approved_at: "2026-12-16T10:00:00.000Z" });
    await sync.run();
    erp.push("formula_release_decision", 40, "upsert", 2, { release_id: release, status: "approved", decided_by: id(702), decided_at: "2026-12-16T12:00:00.000Z", reason: null, pilot_waiver: { by: id(703), name: "QA", reason: "same composition", at: "2026-12-16T11:00:00.000Z" } });
    await sync.run();
    await sync.run(); // nothing new: no second event
    const ev = await pg!.pool.query("SELECT event, detail, actor FROM formula_release_events WHERE release_id=$1 ORDER BY seq", [release]);
    expect(ev.rows.map((r) => [r.event, r.detail.outcome, r.detail.source, r.actor])).toEqual([
      ["erp_decision", "imported", "erp", "erp"],
      ["pilot_feedback", "passed_with_deviations", "erp", "erp"],
      ["erp_decision", "approved", "erp", "erp"],
    ]);
    expect(ev.rows[1].detail).toMatchObject({ batchCode: "PB-9", productionOrderNo: "PIL-2026-0009", decidedBy: "QA", erpRecordId: id(42) });
    expect(ev.rows[2].detail).toMatchObject({ decidedBy: id(702), erpVersion: 2, pilotWaiver: { reason: "same composition" } });
    // A decision on a release this company never sent records nothing.
    expect((await pg!.pool.query("SELECT 1 FROM formula_release_events WHERE release_id::text=$1", [other])).rowCount).toBe(0);
  });
});

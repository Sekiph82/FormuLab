import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { can } from "@formulab/shared";
import { startTempPostgres, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { AuthService } from "../auth/service";
import { createApp } from "../app";
import { ErpClient } from "./client";
import { ErpCommands } from "./commands";

// ECO-03.004 — commands to the ERP on behalf of a signed-in person (mock ERP answering like contract v1).
const ERP_CO = "0b5c2f4e-7a1d-4e6b-9c3a-2f8e1d4c6a01";
const SUBJECT = "6f1c2d3e-4b5a-4c6d-8e7f-0123456789ab";
const ref = (n: number, code: string) => ({ id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, code });

let pg: TempPostgres | undefined;
let app: Server;
let base = "";
const received: Array<{ body: any; version?: string }> = [];
const answers: Array<[number, unknown]> = [];
const erp = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const send = (s: number, b: unknown) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(b));
  if (req.url === "/token") return send(200, { access_token: "svc", expires_in: 3600 });
  received.push({ body: JSON.parse(raw), version: req.headers["x-client-version"] as string });
  const [status, body] = answers.shift() ?? [500, { code: "internal_error", retryable: true }];
  send(status, body);
});
let commands: ErpCommands;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  await new Promise<void>((r) => erp.listen(0, "127.0.0.1", r));
  const erpUrl = `http://127.0.0.1:${(erp.address() as AddressInfo).port}`;
  await pg.pool.query("INSERT INTO erp_sync_state (company_id, erp_company_id) VALUES ('co', $1)", [ERP_CO]);
  const auth = new AuthService(pg.pool);
  for (const [u, role] of [["buyer", "procurement"], ["store", "production"], ["unlinked", "procurement"], ["res", "researcher"], ["other", "procurement"], ["qa", "quality_manager"]] as const) {
    await auth.createUser({ companyId: u === "other" ? "co-2" : "co", username: u, displayName: u.toUpperCase(), role, password: `${u}-password-123` });
  }
  await auth.linkIdpSubject("buyer", SUBJECT);
  await auth.linkIdpSubject("store", "8f1c2d3e-4b5a-4c6d-8e7f-0123456789ab");
  await auth.linkIdpSubject("other", "7f1c2d3e-4b5a-4c6d-8e7f-0123456789ab");
  await auth.linkIdpSubject("qa", "4a7e9b21-3c5d-4e6f-9a8b-1c2d3e4f5a6b");
  const client = new ErpClient({ baseUrl: erpUrl, tokenUrl: `${erpUrl}/token`, clientId: "fl", clientSecret: "s", scope: "feed.read commands.write", clientVersion: "formulab/0.1.0" });
  commands = new ErpCommands(pg.pool, "co", client);
  app = createApp({ auth, erpCommands: (c) => new ErpCommands(pg!.pool, c, c === "co" ? client : undefined) });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  for (const u of ["buyer", "store", "unlinked", "res", "other", "qa"]) {
    tokens[u] = ((await (await fetch(`${base}/v1/auth/login`, { method: "POST", body: JSON.stringify({ username: u, password: `${u}-password-123` }) })).json()) as { token: string }).token;
  }
}, 120_000);
afterAll(async () => {
  app?.close();
  erp.close();
  await pg?.stop();
}, 60_000);

const post = async (who: string, key: string, body: unknown) => {
  const res = await fetch(`${base}/v1/erp/commands`, { method: "POST", headers: { authorization: `Bearer ${tokens[who]}`, "idempotency-key": key }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
};
const price = (amount: string) => ({
  type: "supplier_price.propose", target: { entity: "supplier_price", id: ref(401, "x").id }, expectedVersion: 2,
  payload: { price: { amount, currency: "KES" }, per: { value: "1", unit: "kg" }, effective_from: "2027-01-01" },
});

describe("commands to the ERP", () => {
  it("forwards a price proposal as the signed-in person and keeps the ERP's answer", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    expect(can("procurement", "rawMaterials", "create")).toBe(true);
    answers.push([200, { command_id: "x", status: "pending_approval", entity: "supplier_price", record_id: ref(401, "x").id, approval_request_id: ref(601, "a").id }]);
    const r = await post("buyer", "formulab-price-0000000001", price("190.00"));
    expect(r.status).toBe(202);
    expect(r.json).toMatchObject({ type: "supplier_price.propose", state: "pending_approval", result: { approval_request_id: ref(601, "a").id } });
    const sent = received[0];
    expect(sent.version).toBe("formulab/0.1.0");
    expect(sent.body).toMatchObject({
      command_id: r.json.id, idempotency_key: "formulab-price-0000000001", company_id: ERP_CO, type: "supplier_price.propose", expected_version: 2,
      issued_by: { user_id: SUBJECT, display_name: "BUYER", role: "procurement" }, source_system: "formulab",
    });
    expect(sent.body.issued_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    // A replay with the same key returns the stored command without a second send; a different request is refused.
    const again = await post("buyer", "formulab-price-0000000001", price("190.00"));
    expect(again.json.id).toBe(r.json.id);
    expect(received).toHaveLength(1);
    expect((await post("buyer", "formulab-price-0000000001", price("195.00"))).status).toBe(409);
  });

  it("keeps a command queued while the ERP cannot answer and sends it again with the same key", async () => {
    expect(can("production", "production", "create")).toBe(true);
    answers.push([503, { code: "unavailable", retryable: true }]);
    const r = await post("store", "formulab-stock-0000000001", { type: "stock.movement", payload: { item: ref(2, "RM-SLES-70"), warehouse: ref(7, "WH-MAIN"), quantity: { value: "25", unit: "kg" }, direction: "out", reason: "Trial batch T-12" } });
    expect(r.json).toMatchObject({ state: "queued", attempts: 1 });
    expect(r.json.lastError).toMatch(/503 unavailable; will retry/);
    answers.push([200, { command_id: r.json.id, status: "applied", entity: "stock_balance", new_version: 9 }]);
    expect(await commands.retryQueued()).toBe(1);
    expect(await commands.get(r.json.id)).toMatchObject({ state: "applied", attempts: 2 });
    const keys = received.slice(-2).map((x) => x.body.idempotency_key);
    expect(keys).toEqual(["formulab-stock-0000000001", "formulab-stock-0000000001"]);
  });

  it("records a version conflict as refused, with the ERP's current version", async () => {
    answers.push([409, { error: "conflict", code: "version_conflict", detail: "The record changed.", retryable: false, correlation_id: "c1", current_version: 3 }]);
    const r = await post("buyer", "formulab-price-0000000002", price("200.00"));
    expect(r.json).toMatchObject({ state: "rejected", result: { code: "version_conflict", current_version: 3 } });
    expect(r.json.lastError).toBe("version_conflict: The record changed.");
  });

  it("refuses commands the ERP could not accept, before sending anything", async () => {
    const before = received.length;
    const unlinked = await post("unlinked", "formulab-price-0000000003", price("190.00"));
    expect(unlinked.status).toBe(400);
    expect(unlinked.json.error.message).toMatch(/company account/);
    const balance = await post("store", "formulab-stock-0000000002", { type: "stock.movement", payload: { item: ref(2, "RM"), warehouse: ref(7, "WH"), quantity: { value: "25", unit: "kg" }, direction: "in", reason: "x", balance: "100" } });
    expect(balance.status).toBe(400);
    expect((await post("res", "formulab-price-0000000004", price("190.00"))).status).toBe(403);
    expect((await post("buyer", "short", price("190.00"))).status).toBe(400);
    const notConnected = await post("other", "formulab-price-0000000005", price("190.00"));
    expect(notConnected.json.error.code).toBe("erp_not_connected");
    expect(received.length).toBe(before);
    // People see their own commands.
    const mine = (await (await fetch(`${base}/v1/erp/commands`, { headers: { authorization: `Bearer ${tokens.buyer}` } })).json()) as unknown[];
    expect(mine).toHaveLength(2);
    expect(((await (await fetch(`${base}/v1/erp/commands`, { headers: { authorization: `Bearer ${tokens.unlinked}` } })).json()) as unknown[])).toHaveLength(0);
  });

  it("learns the ERP staff decision on pending commands by replaying them, at most once per interval (ECO-03.011)", async () => {
    for (let i = 0; i < 2; i++) answers.push([200, { command_id: "x", status: "pending_approval", entity: "supplier_price", record_id: ref(401, "x").id }]);
    const approved = await post("buyer", "formulab-price-decide-0001", price("170.00"));
    const rejected = await post("buyer", "formulab-price-decide-0002", price("171.00"));
    for (const r of [approved, rejected]) expect(r.json.state).toBe("pending_approval");
    // Asked too early: nothing is re-sent.
    const before = received.length;
    expect(await commands.refreshPending(3_600_000)).toBe(0);
    expect(received).toHaveLength(before);
    // The first test's proposal (oldest) is still undecided; it stays pending.
    answers.push([200, { command_id: "x", status: "pending_approval", entity: "supplier_price", record_id: ref(401, "x").id }]);
    answers.push([200, { command_id: approved.json.id, status: "applied", entity: "supplier_price", record_id: ref(401, "x").id }]);
    answers.push([200, { command_id: rejected.json.id, status: "rejected", error: { error: "rejected", code: "forbidden", retryable: false, detail: "Rejected by an ERP reviewer. Not sourced here.", correlation_id: rejected.json.id } }]);
    expect(await commands.refreshPending(0)).toBe(3);
    expect(received.slice(-2).map((x) => x.body.idempotency_key)).toEqual(["formulab-price-decide-0001", "formulab-price-decide-0002"]);
    expect(await commands.get(approved.json.id)).toMatchObject({ state: "applied", lastError: null });
    expect(await commands.get(rejected.json.id)).toMatchObject({ state: "rejected", lastError: "Rejected by an ERP reviewer. Not sourced here." });
    // Decided commands are not asked again; the undecided one is.
    answers.push([200, { command_id: "x", status: "pending_approval", entity: "supplier_price", record_id: ref(401, "x").id }]);
    expect(await commands.refreshPending(0)).toBe(1);
  });

  it("keeps the ERP's pending approval of a lab movement and only lets stability approvers send studies (contract 1.7.0/1.8.0)", async () => {
    answers.push([200, { command_id: ref(1, "x").id, status: "pending_approval", approval_request_id: ref(601, "x").id }]);
    const lab = { item: ref(2, "RM-SLES-70"), warehouse: ref(7, "WH-MAIN"), lot_no: "LOT-2611-07", quantity: { value: "0.25", unit: "kg" }, direction: "out", reason: "Stability samples", reason_code: "STABILITY", reference: "stab-1" };
    const sent = await post("store", "formulab-lab-00000000001", { type: "stock.movement", payload: lab });
    expect(sent.status).toBe(202);
    expect(sent.json).toMatchObject({ state: "pending_approval", result: { approval_request_id: ref(601, "x").id }, payload: { reason_code: "STABILITY", lot_no: "LOT-2611-07" } });
    expect(received[received.length - 1]!.body.payload).toMatchObject({ reason_code: "STABILITY", reference: "stab-1" });
    // A unit the ERP cannot convert comes back refused with its code.
    answers.push([200, { command_id: ref(1, "x").id, status: "rejected", error: { error: "unit", code: "unit_mismatch", detail: "mL is not convertible to KG", retryable: false, correlation_id: "c" } }]);
    const mismatch = await post("store", "formulab-lab-00000000002", { type: "stock.movement", payload: { ...lab, quantity: { value: "250", unit: "mL" } } });
    expect(mismatch.json).toMatchObject({ state: "rejected", lastError: "mL is not convertible to KG" });
    const study = { release_id: "7c9e6679-7425-40de-944b-e07fc1f90ae7", study_id: "stab-1", status: "completed", has_open_critical_failure: false, reviewer: { user_id: SUBJECT, display_name: "X" }, reviewed_at: "2026-12-15T09:00:00Z",
      conditions: [{ code: "25C", label: "25C" }], time_points: [{ code: "INITIAL", days_from_start: 0 }], results: [{ condition_code: "25C", time_point_code: "INITIAL", test_code: "PH", pass_fail: "pass" }] };
    expect((await post("res", "formulab-stab-00000000001", { type: "formula_release.stability_result", payload: study })).status).toBe(403);
    // Contract 1.8.0: a correction names the study it supersedes; the ERP's refusals are kept as sent.
    answers.push([409, { error: "conflict", code: "study_already_superseded", detail: "stab-1 is already superseded by stab-1.r2; supersede the newest study", retryable: false, correlation_id: "c" }]);
    const again = await post("qa", "formulab-stab-00000000002", { type: "formula_release.stability_result", payload: { ...study, study_id: "stab-1.r3", supersedes_study_id: "stab-1" } });
    expect(again.json).toMatchObject({ state: "rejected", lastError: "study_already_superseded: stab-1 is already superseded by stab-1.r2; supersede the newest study" });
    expect(received[received.length - 1]!.body.payload).toMatchObject({ study_id: "stab-1.r3", supersedes_study_id: "stab-1" });
    answers.push([422, { error: "unprocessable", code: "unknown_study", detail: "stab-0 was never recorded for this release", retryable: false, correlation_id: "c" }]);
    const unknown = await post("qa", "formulab-stab-00000000003", { type: "formula_release.stability_result", payload: { ...study, study_id: "stab-1.r4", supersedes_study_id: "stab-0" } });
    expect(unknown.json).toMatchObject({ state: "rejected", lastError: "unknown_study: stab-0 was never recorded for this release" });
  });
});

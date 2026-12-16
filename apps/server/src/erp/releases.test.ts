import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { canonicalizeForFingerprint, computeVersionContentHash, sha256Hex } from "@formulab/shared";
import { startTempPostgres, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { FormulationStore } from "../db/stores";
import { AuthService } from "../auth/service";
import { createApp } from "../app";
import { ErpClient } from "./client";
import { FormulaReleases } from "./releases";

// ECO-03.007 — formula release packages to the ERP (synthetic POVU data, mock ERP).
const ERP_CO = "0b5c2f4e-7a1d-4e6b-9c3a-2f8e1d4c6a01";
const SUBJECT = "6f1c2d3e-4b5a-4c6d-8e7f-0123456789ab";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (n: number, code: string, percent: string) => ({ id: `l${n}`, lineNumber: n, phase: "A", materialCode: code, displayName: code, percent, isQsToHundred: false, functions: [], provenance: {} });

let pg: TempPostgres | undefined;
let app: Server;
let base = "";
let erpBase = "";
const received: any[] = [];
const answers: number[] = [];
const erp = createServer(async (req, res) => {
  let raw = "";
  for await (const c of req) raw += c;
  const send = (s: number, b: unknown) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(b));
  if (req.url === "/token") return send(200, { access_token: "svc", expires_in: 3600 });
  const body = JSON.parse(raw);
  received.push(body);
  const status = answers.shift() ?? 201;
  if (status >= 500) return send(status, { code: "unavailable", retryable: true });
  send(status, { release_id: body.release_id, recipe_code: `FL${body.source.version_number}`, status: "draft" });
});
const tokens: Record<string, string> = {};
let releases: FormulaReleases;
let approverId = "";

async function saveVersion(store: FormulationStore, n: number, lines: ReturnType<typeof line>[]) {
  const version = { schemaVersion: "1.0", id: `ver-${n}`, formulationId: "form-1", versionNumber: n, basisBatchKg: "1000", lines, createdAt: "2026-12-01T00:00:00Z" } as Record<string, unknown>;
  version.contentHash = await computeVersionContentHash(version as never);
  await store.addVersion(version as never, "seed");
  await store.addApproval({ id: `appr-${n}`, formulationId: "form-1", versionId: `ver-${n}`, status: "production_approved", decision: "approved", approvedBy: approverId, approvedByRole: "quality_manager", approvedAt: "2026-12-02T10:00:00Z", justification: "Pilot and stability passed (synthetic)." });
}

beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  await new Promise<void>((r) => erp.listen(0, "127.0.0.1", r));
  erpBase = `http://127.0.0.1:${(erp.address() as AddressInfo).port}`;
  const auth = new AuthService(pg.pool);
  approverId = (await auth.createUser({ companyId: "co", username: "qm", displayName: "Quality Manager", role: "quality_manager", password: "qm-password-1234" })).id;
  await auth.linkIdpSubject("qm", SUBJECT);
  await auth.createUser({ companyId: "co", username: "res", displayName: "Res", role: "researcher", password: "res-password-1234" });
  await pg.pool.query("INSERT INTO erp_sync_state (company_id, erp_company_id) VALUES ('co', $1)", [ERP_CO]);
  const xw = async (n: number, entity: string, external: string, code: string) =>
    pg!.pool.query("INSERT INTO erp_projections (company_id, entity, record_id, version, sequence, op, data, committed_at) VALUES ('co','crosswalk',$1,1,$2,'upsert',$3,now())", [
      uuid(900 + n), n, JSON.stringify({ id: uuid(900 + n), entity, erp_id: uuid(n), erp_code: code, system: "formulab", external_id: external, status: "active" }),
    ]);
  await xw(1, "product", "FL-DISH-01", "SKU-POVU-DISH-500");
  await xw(2, "material", "MAT-SLES", "RM-SLES-70");
  await xw(4, "material", "MAT-WATER", "RM-WATER");
  await pg.pool.query("INSERT INTO erp_artifacts (company_id, content_sha256, kind, version_id, artifact, uploaded_by) VALUES ('co',$1,'sds','ver-1',$2,'seed')", [
    "c".repeat(64), JSON.stringify({ artifact_id: uuid(77), media_type: "application/pdf", byte_size: 1234, content_sha256: "c".repeat(64), file_name: "SDS-form-1-ver-1.pdf", kind: "sds" }),
  ]);
  const store = new FormulationStore(pg.pool, "co");
  await store.putFormulation("form-1", { id: "form-1", code: "FL-DISH-01", name: "POVU Dish Liquid (synthetic)" }, "seed");
  await saveVersion(store, 1, [line(1, "MAT-SLES", "12.5"), line(2, "MAT-WATER", "87.5")]);
  await saveVersion(store, 2, [line(1, "MAT-SLES", "13"), line(2, "MAT-WATER", "87")]);
  await saveVersion(store, 3, [line(1, "MAT-SLES", "12"), line(2, "MAT-NACL", "1"), line(3, "MAT-WATER", "87")]);
  const client = new ErpClient({ baseUrl: erpBase, tokenUrl: `${erpBase}/token`, clientId: "fl", clientSecret: "s", scope: "formula_release.import", clientVersion: "formulab/0.1.0" });
  releases = new FormulaReleases(pg.pool, "co", client);
  app = createApp({ auth, pool: pg.pool, releases: (c) => new FormulaReleases(pg!.pool, c, client) });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  for (const u of ["qm", "res"]) tokens[u] = ((await (await fetch(`${base}/v1/auth/login`, { method: "POST", body: JSON.stringify({ username: u, password: `${u}-password-1234` }) })).json()) as { token: string }).token;
}, 120_000);
afterAll(async () => {
  app?.close();
  erp.close();
  await pg?.stop();
}, 60_000);

const call = async (who: string, method: string, path: string, body?: unknown) => {
  const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${tokens[who]}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
};

describe("formula release packages", () => {
  it("releases a production-approved version with the named approver, crosswalked lines and the SDS artifact", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    const r = await call("qm", "POST", "/v1/erp/releases", { versionId: "ver-1", shelfLifeDays: 730 });
    expect(r.status).toBe(201);
    expect(r.json.state).toBe("imported");
    const sent = received[0];
    expect(sent).toMatchObject({
      release_id: r.json.releaseId, company_id: ERP_CO, status: "production_approved", product: { id: uuid(1), code: "SKU-POVU-DISH-500" },
      source: { system: "formulab", formula_code: "FL-DISH-01", version_id: "ver-1", version_number: 1 }, shelf_life_days: 730,
      lines: [{ material: { id: uuid(2), code: "RM-SLES-70" }, percent: "12.5" }, { material: { id: uuid(4), code: "RM-WATER" }, percent: "87.5" }],
      approval: { decision: "approved", approver: { user_id: SUBJECT, display_name: "Quality Manager", role: "quality_manager" }, source_approval_id: "appr-1" },
      artifacts: [{ artifact_id: uuid(77), kind: "sds" }],
    });
    expect(sent.content_sha256).toBe(await sha256Hex(canonicalizeForFingerprint({ product: sent.product, source: sent.source, basis: sent.basis, lines: sent.lines })));
    expect(sent.approval.content_sha256).toBe(sent.content_sha256);
    expect(r.json.events[0].detail.message).toBe(`release digest ${sent.content_sha256} produced from approved version digest ${sent.source.version_content_sha256}`);
    // The same version again: the same release, not a second import.
    expect((await call("qm", "POST", "/v1/erp/releases", { versionId: "ver-1" })).json.releaseId).toBe(r.json.releaseId);
    expect(received).toHaveLength(1);
  });

  it("supersedes the formulation's previous release and keeps a release pending while the ERP is down", async () => {
    answers.push(503);
    const first = (await call("qm", "GET", "/v1/erp/releases?formulationId=form-1")).json as unknown as Array<{ releaseId: string }>;
    const r = await call("qm", "POST", "/v1/erp/releases", { versionId: "ver-2" });
    expect(r.json).toMatchObject({ state: "pending", supersedes: first[0].releaseId });
    expect(received[1].source.supersedes_release_id).toBe(first[0].releaseId);
    await releases.retryPending();
    expect(await releases.get(r.json.releaseId)).toMatchObject({ state: "imported" });
    expect(received[2].release_id).toBe(r.json.releaseId);
    expect((await releases.get(first[0].releaseId))!.supersededBy).toBe(r.json.releaseId);
  });

  it("refuses a version the ERP must not receive, and people who may not approve for production", async () => {
    const refused = await call("qm", "POST", "/v1/erp/releases", { versionId: "ver-3" });
    expect(refused.status).toBe(400);
    expect(refused.json.error.issues).toContain("Line 2 (MAT-NACL) has no active ERP crosswalk; materials are never matched by name.");
    expect((await call("res", "POST", "/v1/erp/releases", { versionId: "ver-1" })).status).toBe(403);
    expect((await call("res", "GET", "/v1/erp/releases")).status).toBe(200);
  });

  it("revokes a release on record and keeps the release itself unchanged", async () => {
    const list = (await call("qm", "GET", "/v1/erp/releases")).json as unknown as Array<{ releaseId: string; versionId: string }>;
    const id = list.find((x) => x.versionId === "ver-2")!.releaseId;
    expect((await call("qm", "POST", `/v1/erp/releases/${id}/revoke`, { reason: "" })).status).toBe(400);
    const revoked = await call("qm", "POST", `/v1/erp/releases/${id}/revoke`, { reason: "Supplier withdrew RM-SLES-70 (synthetic)." });
    expect(revoked.json.state).toBe("revoked");
    expect((await call("qm", "POST", `/v1/erp/releases/${id}/revoke`, { reason: "again" })).status).toBe(409);
    await expect(pg!.pool.query("UPDATE formula_releases SET release='{}'::jsonb")).rejects.toThrow(/immutable/);
    await expect(pg!.pool.query("DELETE FROM formula_release_events")).rejects.toThrow(/immutable/);
  });

  it("records pilot feedback and the ERP's decision by hand without changing the release state (ECO-03.008)", async () => {
    const list = (await call("qm", "GET", "/v1/erp/releases")).json as unknown as Array<{ releaseId: string; versionId: string }>;
    const id = list.find((x) => x.versionId === "ver-1")!.releaseId;
    expect((await call("qm", "POST", `/v1/erp/releases/${id}/pilot-feedback`, { outcome: "failed" })).status).toBe(400);
    const fb = await call("qm", "POST", `/v1/erp/releases/${id}/pilot-feedback`, { outcome: "passed_with_deviations", batchCode: "PB-001", notes: "Viscosity 10% below target at 30 °C (synthetic)." });
    expect(fb.json.state).toBe("imported");
    const dec = await call("qm", "POST", `/v1/erp/releases/${id}/erp-decision`, { outcome: "approved", decidedBy: "ERP QA (synthetic)" });
    expect(dec.json.events.slice(-2).map((e: { event: string; detail: { outcome: string } }) => [e.event, e.detail.outcome])).toEqual([["pilot_feedback", "passed_with_deviations"], ["erp_decision", "approved"]]);
    expect((await call("qm", "POST", `/v1/erp/releases/${id}/erp-decision`, { outcome: "maybe" })).status).toBe(400);
    // Laboratory people (who can create laboratory records) may record pilot results too.
    expect((await call("res", "POST", `/v1/erp/releases/${id}/pilot-feedback`, { outcome: "passed" })).status).toBe(200);
  });

  it("shows the ERP's pilot results and decision matched by release_id, and lists unmatched ones (ECO-03.016)", async () => {
    const list = (await call("qm", "GET", "/v1/erp/releases")).json as unknown as Array<{ releaseId: string; versionId: string }>;
    const id = list.find((x) => x.versionId === "ver-1")!.releaseId;
    const put = (n: number, entity: string, version: number, data: Record<string, unknown>, at: string) =>
      pg!.pool.query(
        `INSERT INTO erp_projections (company_id, entity, record_id, version, sequence, op, data, committed_at) VALUES ('co',$1,$2,$3,$4,'upsert',$5,$6)
         ON CONFLICT (company_id, entity, record_id) DO UPDATE SET version=EXCLUDED.version, sequence=EXCLUDED.sequence, data=EXCLUDED.data, committed_at=EXCLUDED.committed_at`,
        [entity, uuid(n), version, 5000 + n * 10 + version, JSON.stringify(data), at],
      );
    // Contract 1.7.0 fixture shapes (fmcg-erp-system 4ce46fc7), with this release's id echoed.
    const pilot = { release_id: id, production_order_id: uuid(701), production_order_no: "PIL-2026-0007", batch_no: "PB-20261216-1", planned: { value: "10", unit: "KG" }, actual: { value: "9.500", unit: "KG" }, yield_pct: "95.00", scrap: { value: "0.300", unit: "KG" }, scrap_reason: "line flush",
      measurements: [{ attribute: "ph", value: "6.8", unit: "pH", method: "meter", spec_min: "6.0", spec_max: "7.5", in_spec: true }, { attribute: "appearance", value: "clear green liquid", in_spec: true }],
      verdict: "passed", notes: null, approver: { subject: uuid(702), name: "POVU QA Manager", role: "QA manager" }, approved_at: "2026-12-16T10:11:12.123Z" };
    await put(710, "pilot_batch_result", 1, pilot, "2026-12-16T10:11:12Z");
    await put(711, "formula_release_decision", 1, { release_id: id, status: "imported", decided_by: null, decided_at: null, reason: null, pilot_waiver: null }, "2026-12-16T09:00:00Z");
    await put(711, "formula_release_decision", 2, { release_id: id, status: "approved", decided_by: uuid(702), decided_at: "2026-12-16T12:00:00.000Z", reason: null, pilot_waiver: null }, "2026-12-16T12:00:00Z");
    await put(712, "pilot_batch_result", 1, { ...pilot, release_id: uuid(799) }, "2026-12-16T10:00:00Z");
    const got = (await call("qm", "GET", `/v1/erp/releases/${id}`)).json;
    expect(got.erp.pilotResults).toHaveLength(1);
    expect(got.erp.pilotResults[0].data).toMatchObject({ verdict: "passed", production_order_no: "PIL-2026-0007", yield_pct: "95.00" });
    expect(got.erp.decision).toMatchObject({ version: 2, data: { status: "approved" } });
    // The release itself and its own events are unchanged; the ERP records are shown next to them.
    expect(got.state).toBe("imported");
    expect(got.events.some((e: { event: string; detail?: { source?: string } }) => e.detail?.source === "erp")).toBe(false);
    expect((await call("qm", "GET", "/v1/erp/releases/unmatched")).json).toEqual([{ entity: "pilot_batch_result", recordId: uuid(712), releaseId: uuid(799) }]);
    // Laboratory people see the pilot of the formula they developed.
    expect((await call("res", "GET", `/v1/erp/releases/${id}`)).json.erp.pilotResults).toHaveLength(1);
  });

  it("publishes a desktop-approved version with the server approver of record, then releases it (ECO-03.011)", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    const version = { schemaVersion: "1.0", id: "ver-pub", formulationId: "form-pub", versionNumber: 1, basisBatchKg: "1000", lines: [line(1, "MAT-SLES", "14"), line(2, "MAT-WATER", "86")], createdAt: "2026-12-03T00:00:00Z" } as Record<string, any>;
    version.contentHash = await computeVersionContentHash(version as never);
    const approval = { schemaVersion: "1.0", id: "appr-pub", formulationId: "form-pub", versionId: "ver-pub", status: "production_approved", decision: "approved", approvedBy: "Local QM", approvedByRole: "quality_manager", approvedAt: "2026-12-03T09:00:00Z", justification: "Pilot passed (synthetic)." };
    const body = { formulation: { id: "form-pub", code: "FL-DISH-01", name: "POVU Dish Liquid (synthetic)" }, version, approval };
    expect((await call("res", "POST", "/v1/formulations/publish", body)).status).toBe(403);
    expect((await call("qm", "POST", "/v1/formulations/publish", { ...body, approval: { ...approval, status: "pilot_approved" } })).status).toBe(409);
    const first = await call("qm", "POST", "/v1/formulations/publish", body);
    expect(first.status).toBe(200);
    expect(first.json.published).toBe(true);
    expect(first.json.approval).toMatchObject({ approvedBy: approverId, approvedByRole: "quality_manager", localApproval: { approvedBy: "Local QM" }, versionContentHash: { digest: version.contentHash.digest } });
    expect((await call("qm", "POST", "/v1/formulations/publish", body)).json.published).toBe(false);
    const changed: Record<string, any> = { ...version, lines: [line(1, "MAT-SLES", "15"), line(2, "MAT-WATER", "85")] };
    changed.contentHash = await computeVersionContentHash(changed as never);
    expect((await call("qm", "POST", "/v1/formulations/publish", { ...body, version: changed })).status).toBe(409);
    const r = await call("qm", "POST", "/v1/erp/releases", { versionId: "ver-pub" });
    expect(r.status).toBe(201);
    expect(r.json.release.approval.approver.user_id).toBe(SUBJECT);
  });
});

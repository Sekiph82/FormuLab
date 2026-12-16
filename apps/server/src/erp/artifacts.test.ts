import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { startTempPostgres, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { RecordStore } from "../db/stores";
import { AuthService } from "../auth/service";
import { createApp } from "../app";
import { ErpClient } from "./client";
import { ErpArtifacts, renderSdsPdf } from "./artifacts";

// ECO-03.005 — the approved SDS goes to ERP storage as a release artifact (synthetic POVU data).
const section = (number: number, title: string, text: string) => ({ number, title, generated: "", guidance: "", text });
const sds = (versionId: string, decision: "approved" | "rejected" = "approved") => ({
  schemaVersion: "1.0", id: `sds-${versionId}`, formulationId: "F-1", versionId, ghsReviewId: `ghs-${versionId}`, decision, justification: "Checked.",
  reviewerName: "Reg Reviewer", reviewerRole: "regulatory", reviewedAt: "2026-12-02T09:00:00Z", documentDigest: "b".repeat(64),
  document: { productName: "POVU Dish Liquid (synthetic)", sections: [section(1, "Identification", "POVU Dish Liquid. Supplier: POVU Ltd (synthetic)."), section(2, "Hazard(s) identification", "Warning. H319. P280, P305+P351+P338. Concentration ≥ 10 %. 中文"), section(14, "Transport information", "Not regulated for transport.")] },
});
const ghs = (versionId: string) => ({
  schemaVersion: "1.0", id: `ghs-${versionId}`, formulationId: "F-1", versionId, decision: "approved", justification: "Calculated and checked.",
  classification: { pictograms: ["GHS07_exclamation"], signalWord: "Warning", classifications: [{ hCode: "H319" }] }, classificationDigest: "a".repeat(64), reviewedAt: "2026-12-01T09:00:00Z",
});

let pg: TempPostgres | undefined;
let app: Server;
let base = "";
const stored = new Map<string, Buffer>();
const requests: Array<Record<string, unknown>> = [];
let erpBase = "";
let unreachableStorage = false;
const erp = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  const send = (s: number, b: unknown) => res.writeHead(s, { "content-type": "application/json" }).end(JSON.stringify(b));
  if (req.url === "/token") return send(200, { access_token: "svc", expires_in: 3600 });
  if (req.url === "/api/v1/ecosystem/artifacts/upload-requests") {
    const r = JSON.parse(body.toString()) as { content_sha256: string };
    requests.push(r);
    const id = `00000000-0000-4000-8000-${String(requests.length).padStart(12, "0")}`;
    if (stored.has(r.content_sha256)) return send(200, { artifact_id: id, upload_url: `${erpBase}/never`, expires_at: "2099-01-01T00:00:00Z", already_stored: true });
    // ECO-03.011: the rehearsal ERP handed out a storage link on a host this server cannot reach.
    const host = unreachableStorage ? "http://127.0.0.1:9" : erpBase;
    return send(201, { artifact_id: id, upload_url: `${host}/upload/${r.content_sha256}`, expires_at: "2099-01-01T00:00:00Z" });
  }
  const up = req.url?.match(/^\/upload\/([0-9a-f]{64})$/);
  if (up && req.method === "PUT") {
    // ERP storage verifies the digest after upload.
    if (createHash("sha256").update(body).digest("hex") !== up[1]) return send(422, { code: "validation_failed" });
    stored.set(up[1], body);
    return res.writeHead(201).end();
  }
  send(404, {});
});
const tokens: Record<string, string> = {};

beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  await new Promise<void>((r) => erp.listen(0, "127.0.0.1", r));
  erpBase = `http://127.0.0.1:${(erp.address() as AddressInfo).port}`;
  const records = new RecordStore(pg.pool, "co");
  for (const v of ["v3", "v4", "v5"]) await records.put("ghs_classification_reviews", `ghs-${v}`, ghs(v), "seed");
  await records.put("sds_reviews", "sds-v3", sds("v3"), "seed");
  await records.put("sds_reviews", "sds-v4", sds("v4", "rejected"), "seed");
  await records.put("sds_reviews", "sds-v5", { ...sds("v5"), justification: "Checked again." }, "seed");
  const auth = new AuthService(pg.pool);
  await auth.createUser({ companyId: "co", username: "reg", displayName: "Reg", role: "regulatory", password: "reg-password-1234" });
  await auth.createUser({ companyId: "co", username: "res", displayName: "Res", role: "researcher", password: "res-password-1234" });
  const client = new ErpClient({ baseUrl: erpBase, tokenUrl: `${erpBase}/token`, clientId: "fl", clientSecret: "s", scope: "artifacts.write", clientVersion: "formulab/0.1.0" });
  app = createApp({ auth, erpArtifacts: (c) => new ErpArtifacts(pg!.pool, c, client) });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
  for (const u of ["reg", "res"]) tokens[u] = ((await (await fetch(`${base}/v1/auth/login`, { method: "POST", body: JSON.stringify({ username: u, password: `${u}-password-1234` }) })).json()) as { token: string }).token;
}, 120_000);
afterAll(async () => {
  app?.close();
  erp.close();
  await pg?.stop();
}, 60_000);

const publish = async (who: string, versionId: string) => {
  const res = await fetch(`${base}/v1/erp/artifacts/sds`, { method: "POST", headers: { authorization: `Bearer ${tokens[who]}` }, body: JSON.stringify({ versionId }) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
};

describe("SDS as a release artifact", () => {
  it("renders the same PDF from the same approved review", async () => {
    const a = await renderSdsPdf(sds("v3") as never);
    const b = await renderSdsPdf(sds("v3") as never);
    expect(Buffer.from(a).subarray(0, 5).toString()).toBe("%PDF-");
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it("uploads the approved SDS once, content-addressed, and returns the artifact and hazard summary", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    const first = await publish("reg", "v3");
    expect(first.status).toBe(200);
    const art = first.json.artifact;
    expect(art).toMatchObject({ media_type: "application/pdf", kind: "sds", file_name: "SDS-F-1-v3.pdf" });
    expect(stored.get(art.content_sha256)?.byteLength).toBe(art.byte_size);
    expect(requests[0]).toEqual({ content_sha256: art.content_sha256, byte_size: art.byte_size, media_type: "application/pdf", file_name: "SDS-F-1-v3.pdf", kind: "sds" });
    // Contract 1.7.0: language and revision date travel with the SDS artifact.
    expect(art).toMatchObject({ kind: "sds", language: "en", revision_date: "2026-12-02" });
    expect(first.json.hazardSummary).toMatchObject({ pictograms: ["GHS07"], h_statements: ["H319"], signal_word: "Warning", sds_revision_date: "2026-12-02" });
    expect(first.json.hazardSummary).not.toHaveProperty("un_number");
    // Again: remembered, nothing uploaded or announced a second time.
    const again = await publish("reg", "v3");
    expect(again.json).toMatchObject({ uploaded: false, artifact: { content_sha256: art.content_sha256 } });
    expect(requests).toHaveLength(1);
    expect(await new ErpArtifacts(pg.pool, "co").forVersion("v3")).toEqual([art]);
  });

  it("refuses an SDS that is not approved for the version, and people without regulatory rights", async () => {
    expect((await publish("reg", "v4")).json.error).toMatchObject({ code: "sds_not_releasable" });
    expect((await publish("reg", "v9")).json.error.message).toBe("This version has no reviewed SDS.");
    expect((await publish("res", "v3")).status).toBe(403);
  });

  it("answers 502 with the storage host when ERP storage cannot be reached (ECO-03.011)", async () => {
    unreachableStorage = true;
    try {
      const r = await publish("reg", "v5");
      expect(r.status).toBe(502);
      expect(r.json.error).toMatchObject({ code: "erp_refused", message: "ERP storage at 127.0.0.1:9 could not be reached for the SDS upload." });
      expect(await new ErpArtifacts(pg!.pool, "co").forVersion("v5")).toEqual([]);
    } finally {
      unreachableStorage = false;
    }
  });
});

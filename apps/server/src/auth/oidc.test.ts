import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { startTempPostgres, type TempPostgres } from "../db/testPostgres";
import { migrate } from "../db/migrate";
import { AuthService } from "./service";
import { OidcVerifier } from "./oidc";
import { startMockIdp, type MockIdp } from "./mockIdp";
import { createApp } from "../app";

// ECO-03.002 — company IdP tokens on FormuLab Server (mock IdP; the real one is the owner's).
const SUBJECT = "6f1c2d3e-4b5a-4c6d-8e7f-0123456789ab";
let pg: TempPostgres | undefined;
let idp: MockIdp;
let server: Server;
let base = "";
let auth: AuthService;

beforeAll(async () => {
  pg = await startTempPostgres();
  if (!pg) return;
  await migrate(pg.pool);
  idp = await startMockIdp({ audience: "formulab-server" });
  auth = new AuthService(pg.pool, new OidcVerifier({ issuer: idp.issuer, audience: "formulab-server", clientId: "formulab-desktop", scopes: "openid offline_access" }));
  await auth.createUser({ companyId: "co", username: "ana", displayName: "Ana", role: "research_manager", password: "ana-password-1234" });
  await auth.linkIdpSubject("ana", SUBJECT);
  server = createApp({ auth });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 120_000);
afterAll(async () => {
  server?.close();
  idp?.close();
  await pg?.stop();
}, 60_000);

const me = (token: string) => fetch(`${base}/v1/me`, { headers: { authorization: `Bearer ${token}` } });

describe("company identity provider", () => {
  it("signs in a linked person with an IdP token and exposes the subject as their identity", async () => {
    if (!pg) throw new Error("PostgreSQL binaries not found (set FORMULAB_PG_BIN).");
    const res = await me(idp.token({ sub: SUBJECT }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ username: "ana", role: "research_manager", idpSubject: SUBJECT });
    // The FormuLab password still works alongside.
    const login = await fetch(`${base}/v1/auth/login`, { method: "POST", body: JSON.stringify({ username: "ana", password: "ana-password-1234" }) });
    expect(login.status).toBe(200);
  });

  it("refuses tokens that are not valid for this server", async () => {
    const good = idp.token({ sub: SUBJECT });
    const [h, p] = good.split(".");
    const forged = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), sub: "someone-else" })).toString("base64url")}.${good.split(".")[2]}`;
    const none = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${p}.`;
    for (const [why, token] of [
      ["unlinked subject", idp.token({ sub: "not-linked" })],
      ["wrong audience", idp.token({ sub: SUBJECT, aud: "povu-erp-api" })],
      ["wrong issuer", idp.token({ sub: SUBJECT, iss: "https://evil.example" })],
      ["expired", idp.token({ sub: SUBJECT }, { expiresIn: -600 })],
      ["altered payload", forged],
      ["unsigned", none],
    ] as const) {
      expect((await me(token)).status, why).toBe(401);
    }
    const other = await startMockIdp({ audience: "formulab-server" });
    expect((await me(other.token({ sub: SUBJECT, iss: idp.issuer }))).status, "signed by another key").toBe(401);
    other.close();
    await pg!.pool.query("UPDATE users SET active=false WHERE username='ana'");
    expect((await me(idp.token({ sub: SUBJECT }))).status, "deactivated account").toBe(401);
    await pg!.pool.query("UPDATE users SET active=true WHERE username='ana'");
  });

  it("publishes what a desktop needs and completes authorization code + PKCE end to end", async () => {
    const info = (await (await fetch(`${base}/v1/auth/oidc`)).json()) as { issuer: string; clientId: string; authorizationEndpoint: string; tokenEndpoint: string };
    expect(info).toMatchObject({ issuer: idp.issuer, clientId: "formulab-desktop" });
    idp.setPerson(SUBJECT);
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const redirect = "http://127.0.0.1:53682/callback";
    const authorize = new URL(info.authorizationEndpoint);
    for (const [k, v] of Object.entries({ response_type: "code", client_id: info.clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state: "st-1", scope: "openid offline_access" })) authorize.searchParams.set(k, v);
    const back = new URL((await fetch(authorize, { redirect: "manual" })).headers.get("location")!);
    expect(back.searchParams.get("state")).toBe("st-1");
    const exchange = (code_verifier: string, code: string) =>
      fetch(info.tokenEndpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect, client_id: info.clientId, code_verifier }) });
    expect((await exchange("wrong-verifier-wrong-verifier-wrong-verifier", back.searchParams.get("code")!)).status).toBe(400);
    // A code is single-use; ask for a new one and exchange it properly.
    const again = new URL((await fetch(authorize, { redirect: "manual" })).headers.get("location")!);
    const tokens = (await (await exchange(verifier, again.searchParams.get("code")!)).json()) as { access_token: string; refresh_token: string };
    expect((await me(tokens.access_token)).status).toBe(200);
    // Someone else at the browser gets a token the server does not accept (not linked).
    idp.setPerson("not-linked");
    const stranger = new URL((await fetch(authorize, { redirect: "manual" })).headers.get("location")!);
    const theirs = (await (await exchange(verifier, stranger.searchParams.get("code")!)).json()) as { access_token: string };
    expect((await me(theirs.access_token)).status).toBe(401);
  });

  it("accepts ES256 keys too", async () => {
    const ec = await startMockIdp({ audience: "formulab-server", alg: "ES256" });
    const ecAuth = new AuthService(pg!.pool, new OidcVerifier({ issuer: ec.issuer, audience: "formulab-server", clientId: "d", scopes: "openid" }));
    expect((await ecAuth.authenticate(ec.token({ sub: SUBJECT })))?.username).toBe("ana");
    expect(await ecAuth.authenticate(idp.token({ sub: SUBJECT }))).toBeUndefined();
    ec.close();
  });
});

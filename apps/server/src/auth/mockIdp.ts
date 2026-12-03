/**
 * ECO-03.002 — a mock company identity provider for development and tests only. It is never wired into
 * the server's start-up. It issues RS256 JWTs like a real IdP: authorization code + PKCE (S256) with an
 * automatic consent for one configured person, refresh tokens, and client credentials for service accounts.
 */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface MockIdp {
  issuer: string;
  /** Who signs in at the authorize step (the "person at the browser"). */
  setPerson(sub: string): void;
  /** Mint an access token directly (tests). */
  token(claims: Record<string, unknown>, opts?: { expiresIn?: number }): string;
  close(): void;
}

export async function startMockIdp(opts: { audience: string; clients?: Record<string, string>; alg?: "RS256" | "ES256" }): Promise<MockIdp> {
  const alg = opts.alg ?? "RS256";
  const { privateKey, publicKey } = alg === "ES256" ? generateKeyPairSync("ec", { namedCurve: "P-256" }) : generateKeyPairSync("rsa", { modulusLength: 2048 });
  const kid = randomBytes(6).toString("hex");
  const jwk = { ...publicKey.export({ format: "jwk" }), kid, alg, use: "sig" };
  const codes = new Map<string, { sub: string; challenge: string; clientId: string; redirect: string; nonce?: string }>();
  const refresh = new Map<string, { sub: string; clientId: string }>();
  let person = "00000000-0000-4000-8000-0000000000aa";
  let issuer = "";
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const token = (claims: Record<string, unknown>, o: { expiresIn?: number } = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const body = `${b64({ alg, typ: "JWT", kid })}.${b64({ iss: issuer, aud: opts.audience, iat: now, exp: now + (o.expiresIn ?? 600), ...claims })}`;
    const signature = sign("sha256", Buffer.from(body), alg === "ES256" ? { key: privateKey, dsaEncoding: "ieee-p1363" } : privateKey);
    return `${body}.${signature.toString("base64url")}`;
  };
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", issuer);
    const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (url.pathname === "/.well-known/openid-configuration") {
      return json(200, { issuer, jwks_uri: `${issuer}/jwks`, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, code_challenge_methods_supported: ["S256"] });
    }
    if (url.pathname === "/jwks") return json(200, { keys: [jwk] });
    if (url.pathname === "/authorize") {
      const q = url.searchParams;
      if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !q.get("code_challenge")) return json(400, { error: "invalid_request" });
      const code = randomBytes(16).toString("base64url");
      codes.set(code, { sub: person, challenge: q.get("code_challenge")!, clientId: q.get("client_id")!, redirect: q.get("redirect_uri")!, nonce: q.get("nonce") ?? undefined });
      const back = new URL(q.get("redirect_uri")!);
      back.searchParams.set("code", code);
      back.searchParams.set("state", q.get("state") ?? "");
      return res.writeHead(302, { location: back.toString() }).end();
    }
    if (url.pathname === "/token" && req.method === "POST") {
      let raw = "";
      for await (const c of req) raw += c;
      const f = new URLSearchParams(raw);
      const issue = (sub: string, clientId: string, extra: Record<string, unknown> = {}) => {
        const rt = randomBytes(16).toString("base64url");
        refresh.set(rt, { sub, clientId });
        return json(200, { access_token: token({ sub, azp: clientId, ...extra }), token_type: "Bearer", expires_in: 600, refresh_token: rt, id_token: token({ sub, aud: clientId, ...extra }) });
      };
      if (f.get("grant_type") === "authorization_code") {
        const c = codes.get(f.get("code") ?? "");
        codes.delete(f.get("code") ?? "");
        const challenge = createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url");
        if (!c || c.challenge !== challenge || c.clientId !== f.get("client_id") || c.redirect !== f.get("redirect_uri")) return json(400, { error: "invalid_grant" });
        return issue(c.sub, c.clientId, c.nonce ? { nonce: c.nonce } : {});
      }
      if (f.get("grant_type") === "refresh_token") {
        const r = refresh.get(f.get("refresh_token") ?? "");
        refresh.delete(f.get("refresh_token") ?? "");
        if (!r || r.clientId !== f.get("client_id")) return json(400, { error: "invalid_grant" });
        return issue(r.sub, r.clientId);
      }
      if (f.get("grant_type") === "client_credentials") {
        const id = f.get("client_id") ?? "";
        if (!opts.clients || opts.clients[id] !== f.get("client_secret")) return json(401, { error: "invalid_client" });
        return json(200, { access_token: token({ sub: id, azp: id, scope: f.get("scope") ?? "" }), token_type: "Bearer", expires_in: 600 });
      }
      return json(400, { error: "unsupported_grant_type" });
    }
    json(404, { error: "not_found" });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { issuer, setPerson: (s) => { person = s; }, token, close: () => server.close() };
}

/**
 * ECO-03.002 — company identity provider (OIDC). Desktops sign in with authorization code + PKCE and call
 * the server with the IdP's access token; the server verifies it against the IdP's published keys
 * (RS256 or ES256), checks issuer, audience and time, and maps the token's subject to a FormuLab user
 * linked to that subject. Approvers then carry the IdP subject the ERP requires on a formula release.
 */
import { createPublicKey, verify as verifySignature, type KeyObject, type webcrypto } from "node:crypto";

type JsonWebKey = webcrypto.JsonWebKey;

export interface OidcConfig {
  issuer: string;
  /** Audience FormuLab Server accepts (the API the desktop asks a token for). */
  audience: string;
  /** Public client id the desktops use for authorization code + PKCE. */
  clientId: string;
  scopes: string;
}

export interface VerifiedToken {
  sub: string;
  claims: Record<string, unknown>;
}

const b64 = (s: string) => Buffer.from(s, "base64url");
const SKEW_SECONDS = 60;

export class OidcVerifier {
  private discoveryDoc?: { jwks_uri: string; authorization_endpoint: string; token_endpoint: string };
  private keys = new Map<string, KeyObject>();
  private keysAt = 0;

  constructor(readonly cfg: OidcConfig) {}

  async discovery() {
    if (!this.discoveryDoc) {
      const res = await fetch(`${this.cfg.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`identity provider discovery failed (${res.status})`);
      const doc = (await res.json()) as { issuer: string; jwks_uri: string; authorization_endpoint: string; token_endpoint: string };
      if (doc.issuer !== this.cfg.issuer) throw new Error("identity provider discovery names a different issuer");
      this.discoveryDoc = doc;
    }
    return this.discoveryDoc;
  }

  private async key(kid: string | undefined): Promise<KeyObject | undefined> {
    const fresh = Date.now() - this.keysAt < 10 * 60_000;
    if (kid && this.keys.has(kid) && fresh) return this.keys.get(kid);
    // Unknown key id: the IdP may have rotated keys; fetch the set again (at most every 10 s).
    if (Date.now() - this.keysAt > 10_000) {
      const res = await fetch((await this.discovery()).jwks_uri, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`identity provider keys unavailable (${res.status})`);
      const set = (await res.json()) as { keys: Array<JsonWebKey & { kid?: string; use?: string }> };
      this.keys = new Map(set.keys.filter((k) => k.kid && (!k.use || k.use === "sig")).map((k) => [k.kid!, createPublicKey({ key: k, format: "jwk" })]));
      this.keysAt = Date.now();
    }
    return kid ? this.keys.get(kid) : undefined;
  }

  /** The verified subject, or undefined for anything that is not a valid token for this server. */
  async verify(token: string): Promise<VerifiedToken | undefined> {
    const parts = token.split(".");
    if (parts.length !== 3) return undefined;
    let header: { alg?: string; kid?: string };
    let claims: Record<string, unknown>;
    try {
      header = JSON.parse(b64(parts[0]).toString("utf8"));
      claims = JSON.parse(b64(parts[1]).toString("utf8"));
    } catch {
      return undefined;
    }
    if (header.alg !== "RS256" && header.alg !== "ES256") return undefined;
    const key = await this.key(header.kid);
    if (!key) return undefined;
    const data = Buffer.from(`${parts[0]}.${parts[1]}`);
    const ok = verifySignature("sha256", data, header.alg === "ES256" ? { key, dsaEncoding: "ieee-p1363" } : key, b64(parts[2]));
    if (!ok) return undefined;
    const now = Math.floor(Date.now() / 1000);
    const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== this.cfg.issuer || !aud.includes(this.cfg.audience)) return undefined;
    if (typeof claims.exp !== "number" || claims.exp < now - SKEW_SECONDS) return undefined;
    if (typeof claims.nbf === "number" && claims.nbf > now + SKEW_SECONDS) return undefined;
    if (typeof claims.sub !== "string" || !claims.sub) return undefined;
    return { sub: claims.sub, claims };
  }

  /** What a desktop needs to start authorization code + PKCE. */
  async publicInfo() {
    const d = await this.discovery();
    return { issuer: this.cfg.issuer, clientId: this.cfg.clientId, audience: this.cfg.audience, scopes: this.cfg.scopes, authorizationEndpoint: d.authorization_endpoint, tokenEndpoint: d.token_endpoint };
  }
}

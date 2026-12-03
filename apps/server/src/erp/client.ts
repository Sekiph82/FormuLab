/**
 * ECO-03.003 — the server's ERP client: OAuth2 client credentials against the company identity provider
 * (audience `povu-erp-api`), `X-Client-Version` on every call, one token refresh on 401.
 */
export interface ErpClientConfig {
  baseUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  /** Space-separated scopes the token asks for (the ERP grants only what is asked for). */
  scope: string;
  audience?: string;
  clientVersion: string;
  timeoutMs?: number;
}

export interface ErpResponse {
  status: number;
  body: any;
}

export class ErpClient {
  private token?: { value: string; expiresAt: number };

  constructor(private readonly cfg: ErpClientConfig) {}

  private async accessToken(force = false): Promise<string> {
    if (!force && this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const form = new URLSearchParams({ grant_type: "client_credentials", client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret, scope: this.cfg.scope });
    if (this.cfg.audience) form.set("audience", this.cfg.audience);
    const res = await fetch(this.cfg.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-client-version": this.cfg.clientVersion },
      body: form,
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 30_000),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
    if (!res.ok || !body.access_token) throw new Error(`the identity provider refused the service account (${res.status})`);
    this.token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 300) * 1000 };
    return this.token.value;
  }

  async request(method: string, path: string, body?: unknown): Promise<ErpResponse> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${await this.accessToken(attempt > 0)}`,
          "x-client-version": this.cfg.clientVersion,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 30_000),
      });
      if (res.status === 401 && attempt === 0) continue;
      return { status: res.status, body: await res.json().catch(() => null) };
    }
    throw new Error("unreachable");
  }
}

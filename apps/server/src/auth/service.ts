/**
 * ECO-02.004 — server sign-in, bearer sessions and access log. Same lockout rule as the desktop
 * (5 failed attempts → 15 minutes) and the same generic error for wrong user or wrong password.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { hashPassword, verifyPassword } from "./passwords";
import type { OidcVerifier } from "./oidc";

export const LOCKOUT_THRESHOLD = 5;
export const LOCKOUT_MINUTES = 15;
export const SESSION_HOURS = 8;
export const GENERIC_LOGIN_ERROR = "Invalid username or password.";

export interface ServerUser {
  id: string;
  companyId: string;
  username: string;
  displayName: string;
  role: string;
  /** Company IdP subject when the account is linked (ECO-03.002). */
  idpSubject?: string;
}

export class AuthError extends Error {}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const toUser = (r: Record<string, unknown>): ServerUser => ({
  id: r.id as string,
  companyId: r.company_id as string,
  username: r.username as string,
  displayName: r.display_name as string,
  role: r.role as string,
  ...(r.idp_subject ? { idpSubject: r.idp_subject as string } : {}),
});

export class AuthService {
  constructor(private readonly pool: Pool, readonly oidc?: OidcVerifier) {}

  /** Link an account to the person's company IdP subject (administrator action). */
  async linkIdpSubject(username: string, subject: string): Promise<ServerUser> {
    if (!subject.trim()) throw new Error("an IdP subject is required");
    const r = await this.pool.query("UPDATE users SET idp_subject=$2 WHERE username=$1 RETURNING *", [username.trim().toLowerCase(), subject.trim()]);
    if (!r.rowCount) throw new Error(`no account ${username}`);
    return toUser(r.rows[0]);
  }

  async createUser(input: { companyId: string; username: string; displayName: string; role: string; password?: string; passwordHash?: string }): Promise<ServerUser> {
    if (!input.password && !input.passwordHash) throw new Error("a password or an existing hash is required");
    if (input.password !== undefined && input.password.length < 12) throw new Error("passwords must have at least 12 characters");
    const r = await this.pool.query(
      "INSERT INTO users (id, company_id, username, display_name, role, password_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
      [`usr_${randomUUID()}`, input.companyId, input.username.trim().toLowerCase(), input.displayName, input.role, input.passwordHash ?? hashPassword(input.password!)],
    );
    return toUser(r.rows[0]);
  }

  async login(username: string, password: string): Promise<{ token: string; user: ServerUser; expiresAt: string }> {
    const r = await this.pool.query("SELECT * FROM users WHERE username=$1", [String(username).trim().toLowerCase()]);
    const row = r.rows[0];
    if (!row || !row.active) {
      verifyPassword(password, "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"); // equal timing
      throw new AuthError(GENERIC_LOGIN_ERROR);
    }
    if (row.locked_until && new Date(row.locked_until) > new Date()) throw new AuthError(GENERIC_LOGIN_ERROR);
    if (!verifyPassword(String(password), row.password_hash)) {
      await this.pool.query(
        `UPDATE users SET failed_logins = failed_logins + 1,
           locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END
         WHERE id=$1`,
        [row.id, LOCKOUT_THRESHOLD, LOCKOUT_MINUTES],
      );
      throw new AuthError(GENERIC_LOGIN_ERROR);
    }
    await this.pool.query("UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1", [row.id]);
    const token = randomBytes(32).toString("base64url");
    const s = await this.pool.query(
      "INSERT INTO sessions (token_sha256, user_id, expires_at) VALUES ($1,$2, now() + make_interval(hours => $3)) RETURNING expires_at",
      [sha256(token), row.id, SESSION_HOURS],
    );
    return { token, user: toUser(row), expiresAt: (s.rows[0].expires_at as Date).toISOString() };
  }

  async authenticate(token: string | undefined): Promise<ServerUser | undefined> {
    if (!token) return undefined;
    // A company IdP access token (JWT) when the server is configured for one.
    if (this.oidc && token.split(".").length === 3 && token.length <= 8192) {
      const verified = await this.oidc.verify(token).catch(() => undefined);
      if (!verified) return undefined;
      const u = await this.pool.query("SELECT * FROM users WHERE idp_subject=$1 AND active", [verified.sub]);
      return u.rowCount === 1 ? toUser(u.rows[0]) : undefined;
    }
    if (token.length > 200) return undefined;
    const r = await this.pool.query(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_sha256=$1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.active`,
      [sha256(token)],
    );
    return r.rowCount ? toUser(r.rows[0]) : undefined;
  }

  async logout(token: string) {
    await this.pool.query("UPDATE sessions SET revoked_at=now() WHERE token_sha256=$1 AND revoked_at IS NULL", [sha256(token)]);
  }

  async logAccess(entry: { user?: ServerUser; method: string; path: string; status: number; remote?: string; deviceId?: string; clientVersion?: string }) {
    await this.pool.query(
      "INSERT INTO access_log (company_id, user_id, method, path, status, remote, device_id, client_version) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [entry.user?.companyId ?? null, entry.user?.id ?? null, entry.method, entry.path.slice(0, 500), entry.status, entry.remote ?? null, entry.deviceId ?? null, entry.clientVersion ?? null],
    );
  }
}

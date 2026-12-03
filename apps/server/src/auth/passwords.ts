/**
 * ECO-02.004 — argon2id password hashes in PHC format, interoperable with the desktop backend
 * (`identity.rs`, RustCrypto `Argon2::default()`: argon2id, v=19, m=19456, t=2, p=1, 32-byte tag).
 * Uses Node's built-in `crypto.argon2Sync`; no extra dependency.
 */
import { argon2Sync, randomBytes, timingSafeEqual } from "node:crypto";

const b64 = (b: Buffer) => b.toString("base64").replace(/=+$/, "");
const unb64 = (s: string) => Buffer.from(s, "base64");

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const tag = argon2Sync("argon2id", { message: password, nonce: salt, parallelism: 1, tagLength: 32, memory: 19456, passes: 2 });
  return `$argon2id$v=19$m=19456,t=2,p=1$${b64(salt)}$${b64(tag)}`;
}

/** False for a wrong password and for a malformed hash alike; never says which. */
/** An argon2id PHC string as both the desktop (Rust) and this server write it. */
export const isArgon2idPhc = (s: unknown): s is string => typeof s === "string" && /^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.test(s);

export function verifyPassword(password: string, phc: string): boolean {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(phc);
  if (!m) return false;
  const [memory, passes, parallelism] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (memory > 1 << 20 || passes > 10 || parallelism > 16) return false;
  const expected = unb64(m[5]);
  try {
    const tag = argon2Sync("argon2id", { message: password, nonce: unb64(m[4]), parallelism, tagLength: expected.length, memory, passes });
    return tag.length === expected.length && timingSafeEqual(tag, expected);
  } catch {
    return false;
  }
}

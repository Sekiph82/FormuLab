//! ECO-01.007 — optional TOTP two-step verification (RFC 6238) and approval re-authentication.
//!
//! The one-time-password math is pure and tested against the RFC test vectors. Seeds live in
//! the OS credential store behind opaque references (`credential_store`); `identity.db` keeps
//! only the reference, the enabled flag and the last accepted time step (replay protection).
//!
//! An approval re-authentication record is **internal approval evidence**: proof that the
//! signed-in person re-entered their password (and code) at the moment of approving. It is not a
//! legally recognized electronic signature, and nothing here claims to be one.

use hmac::{Hmac, Mac};
use rusqlite::{params, Connection, OptionalExtension};
use sha1::Sha1;
use tauri::AppHandle;

pub(crate) const STEP_SECONDS: u64 = 30;
const DIGITS: u32 = 6;
const SECRET_BYTES: usize = 20;
const ISSUER: &str = "FormuLab";
const BASE32: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// ------------------------------------------------------------------ math ---

pub(crate) fn base32_encode(bytes: &[u8]) -> String {
    let mut out = String::new();
    let (mut buffer, mut bits) = (0u32, 0u32);
    for &byte in bytes {
        buffer = (buffer << 8) | byte as u32;
        bits += 8;
        while bits >= 5 {
            out.push(BASE32[((buffer >> (bits - 5)) & 31) as usize] as char);
            bits -= 5;
        }
    }
    if bits > 0 {
        out.push(BASE32[((buffer << (5 - bits)) & 31) as usize] as char);
    }
    out
}

pub(crate) fn base32_decode(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let (mut buffer, mut bits) = (0u32, 0u32);
    for c in text.chars().filter(|c| !c.is_whitespace() && *c != '=') {
        let value = BASE32.iter().position(|&b| b as char == c.to_ascii_uppercase())? as u32;
        buffer = (buffer << 5) | value;
        bits += 5;
        if bits >= 8 {
            out.push(((buffer >> (bits - 8)) & 0xff) as u8);
            bits -= 8;
        }
    }
    Some(out)
}

/// The code for one time step (RFC 4226 dynamic truncation over HMAC-SHA1).
pub(crate) fn code_at_step(secret: &[u8], step: u64) -> String {
    let mut mac = <Hmac<Sha1> as Mac>::new_from_slice(secret).expect("HMAC accepts any key length");
    mac.update(&step.to_be_bytes());
    let digest = mac.finalize().into_bytes();
    let offset = (digest[19] & 0x0f) as usize;
    let binary = ((digest[offset] as u32 & 0x7f) << 24)
        | ((digest[offset + 1] as u32) << 16)
        | ((digest[offset + 2] as u32) << 8)
        | digest[offset + 3] as u32;
    format!("{:0width$}", binary % 10u32.pow(DIGITS), width = DIGITS as usize)
}

/// The accepted time step for `code` at `unix_seconds` (current step ±1 for clock drift), or None.
/// A step at or before `last_used_step` is refused, so an observed code cannot be replayed.
pub(crate) fn verify_code(secret: &[u8], code: &str, unix_seconds: u64, last_used_step: Option<i64>) -> Option<i64> {
    let code = code.trim();
    if code.len() != DIGITS as usize || !code.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let current = unix_seconds / STEP_SECONDS;
    for step in [current.saturating_sub(1), current, current + 1] {
        if last_used_step.map(|last| step as i64 <= last).unwrap_or(false) {
            continue;
        }
        if constant_time_eq(code_at_step(secret, step).as_bytes(), code.as_bytes()) {
            return Some(step as i64);
        }
    }
    None
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub(crate) fn otpauth_uri(account: &str, secret_base32: &str) -> String {
    let encode = |s: &str| s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>();
    format!(
        "otpauth://totp/{issuer}:{account}?secret={secret_base32}&issuer={issuer}&algorithm=SHA1&digits={DIGITS}&period={STEP_SECONDS}",
        issuer = ISSUER,
        account = encode(account),
    )
}

pub(crate) fn now_unix() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// ------------------------------------------------------------- storage ---

/// Where seeds are kept. The OS store in the app; an in-memory map in tests.
pub(crate) trait SeedVault {
    fn store(&self, seed_base32: &str) -> Result<String, String>;
    fn read(&self, reference: &str) -> Result<String, String>;
    fn delete(&self, reference: &str) -> Result<(), String>;
}

pub(crate) struct OsSeedVault;

impl SeedVault for OsSeedVault {
    fn store(&self, seed_base32: &str) -> Result<String, String> {
        crate::credential_store::store_internal_secret(seed_base32)
    }
    fn read(&self, reference: &str) -> Result<String, String> {
        crate::credential_store::read_internal_secret(reference).map(|s| s.to_string())
    }
    fn delete(&self, reference: &str) -> Result<(), String> {
        crate::credential_store::delete_internal_secret(reference)
    }
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MfaStatus {
    pub enabled: bool,
    pub enrollment_pending: bool,
}

struct MfaRow {
    secret_ref: Option<String>,
    pending_ref: Option<String>,
    enabled: bool,
    last_step: Option<i64>,
}

fn row(conn: &Connection, user_id: &str) -> Result<Option<MfaRow>, String> {
    conn.query_row(
        "SELECT secret_ref, pending_ref, enabled, last_step FROM user_mfa WHERE user_id = ?1",
        params![user_id],
        |r| Ok(MfaRow { secret_ref: r.get(0)?, pending_ref: r.get(1)?, enabled: r.get::<_, i64>(2)? != 0, last_step: r.get(3)? }),
    )
    .optional()
    .map_err(|e| e.to_string())
}

pub(crate) fn status(conn: &Connection, user_id: &str) -> Result<MfaStatus, String> {
    let r = row(conn, user_id)?;
    Ok(MfaStatus {
        enabled: r.as_ref().map(|r| r.enabled).unwrap_or(false),
        enrollment_pending: r.as_ref().and_then(|r| r.pending_ref.as_ref()).is_some(),
    })
}

/// Start enrollment: a new seed is stored as pending; the caller shows it once.
pub(crate) fn begin_enrollment(conn: &Connection, vault: &dyn SeedVault, user_id: &str) -> Result<String, String> {
    let mut seed = [0u8; SECRET_BYTES];
    getrandom::fill(&mut seed).map_err(|_| "random number generator unavailable".to_string())?;
    let seed_base32 = base32_encode(&seed);
    let reference = vault.store(&seed_base32)?;
    if let Some(old) = row(conn, user_id)?.and_then(|r| r.pending_ref) {
        let _ = vault.delete(&old);
    }
    conn.execute(
        "INSERT INTO user_mfa (user_id, pending_ref, enabled) VALUES (?1, ?2, 0)
         ON CONFLICT(user_id) DO UPDATE SET pending_ref = excluded.pending_ref",
        params![user_id, reference],
    )
    .map_err(|e| e.to_string())?;
    Ok(seed_base32)
}

/// Finish enrollment once the person proves their app shows the right code.
pub(crate) fn confirm_enrollment(conn: &Connection, vault: &dyn SeedVault, user_id: &str, code: &str, now: u64) -> Result<(), String> {
    let r = row(conn, user_id)?.ok_or("no enrollment in progress")?;
    let pending = r.pending_ref.ok_or("no enrollment in progress")?;
    let seed = base32_decode(&vault.read(&pending)?).ok_or("stored seed is unreadable")?;
    let step = verify_code(&seed, code, now, None).ok_or("That code is not correct. Check the time on the device and try again.")?;
    if let Some(old) = r.secret_ref {
        let _ = vault.delete(&old);
    }
    conn.execute(
        "UPDATE user_mfa SET secret_ref = ?2, pending_ref = NULL, enabled = 1, last_step = ?3, enrolled_at = ?4 WHERE user_id = ?1",
        params![user_id, pending, step, crate::masterdata::now_rfc3339_utc()],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn disable(conn: &Connection, vault: &dyn SeedVault, user_id: &str) -> Result<(), String> {
    if let Some(r) = row(conn, user_id)? {
        for reference in [r.secret_ref, r.pending_ref].into_iter().flatten() {
            let _ = vault.delete(&reference);
        }
    }
    conn.execute("DELETE FROM user_mfa WHERE user_id = ?1", params![user_id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// The second factor: Ok(false) when the user has none, Ok(true) when a valid fresh code was
/// given (its step is recorded so it cannot be reused), Err when a code is required or wrong.
pub(crate) fn check_second_factor(conn: &Connection, vault: &dyn SeedVault, user_id: &str, code: Option<&str>, now: u64) -> Result<bool, String> {
    let Some(r) = row(conn, user_id)?.filter(|r| r.enabled) else { return Ok(false) };
    let code = code.map(str::trim).filter(|c| !c.is_empty()).ok_or(MFA_REQUIRED)?;
    let seed = base32_decode(&vault.read(r.secret_ref.as_deref().ok_or("stored seed is missing")?)?).ok_or("stored seed is unreadable")?;
    let step = verify_code(&seed, code, now, r.last_step).ok_or(MFA_INVALID)?;
    conn.execute("UPDATE user_mfa SET last_step = ?2 WHERE user_id = ?1", params![user_id, step]).map_err(|e| e.to_string())?;
    Ok(true)
}

/// Error strings the renderer recognises to show the code field.
pub(crate) const MFA_REQUIRED: &str = "MFA_REQUIRED";
pub(crate) const MFA_INVALID: &str = "MFA_INVALID";

// ------------------------------------------------------------- commands ---

#[tauri::command(async)]
pub async fn mfa_status(app: AppHandle, token: String) -> Result<MfaStatus, String> {
    let actor = crate::authz::current_actor_app(&app, &token)?;
    let conn = crate::identity::open_identity_db(&app)?;
    status(&conn, &actor.user_id)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MfaEnrollment {
    pub secret: String,
    pub otpauth_uri: String,
}

#[tauri::command(async)]
pub async fn mfa_begin_enrollment(app: AppHandle, token: String) -> Result<MfaEnrollment, String> {
    let actor = crate::authz::current_actor_app(&app, &token)?;
    let conn = crate::identity::open_identity_db(&app)?;
    let secret = begin_enrollment(&conn, &OsSeedVault, &actor.user_id)?;
    let _ = crate::identity::record_security_audit_event(&conn, Some(&actor.user_id), Some(&actor.user_id), "mfa_enrollment_started", "success", None);
    Ok(MfaEnrollment { otpauth_uri: otpauth_uri(&actor.display_name, &secret), secret })
}

#[tauri::command(async)]
pub async fn mfa_confirm_enrollment(app: AppHandle, token: String, code: String) -> Result<MfaStatus, String> {
    let actor = crate::authz::current_actor_app(&app, &token)?;
    let conn = crate::identity::open_identity_db(&app)?;
    let result = confirm_enrollment(&conn, &OsSeedVault, &actor.user_id, &code, now_unix());
    let _ = crate::identity::record_security_audit_event(&conn, Some(&actor.user_id), Some(&actor.user_id), "mfa_enabled", if result.is_ok() { "success" } else { "failure" }, None);
    result?;
    status(&conn, &actor.user_id)
}

/// Turning the second factor off needs the password and a current code.
#[tauri::command(async)]
pub async fn mfa_disable(app: AppHandle, token: String, password: String, code: String) -> Result<MfaStatus, String> {
    let actor = crate::authz::current_actor_app(&app, &token)?;
    let conn = crate::identity::open_identity_db(&app)?;
    crate::auth::reauthenticate(&conn, &OsSeedVault, &actor.user_id, &password, Some(&code))?;
    disable(&conn, &OsSeedVault, &actor.user_id)?;
    let _ = crate::identity::record_security_audit_event(&conn, Some(&actor.user_id), Some(&actor.user_id), "mfa_disabled", "success", None);
    status(&conn, &actor.user_id)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;

    pub(crate) struct MemoryVault(pub RefCell<HashMap<String, String>>);
    impl MemoryVault {
        pub(crate) fn new() -> Self {
            Self(RefCell::new(HashMap::new()))
        }
    }
    impl SeedVault for MemoryVault {
        fn store(&self, seed: &str) -> Result<String, String> {
            let reference = format!("ref-{}", self.0.borrow().len() + 1);
            self.0.borrow_mut().insert(reference.clone(), seed.to_string());
            Ok(reference)
        }
        fn read(&self, reference: &str) -> Result<String, String> {
            self.0.borrow().get(reference).cloned().ok_or_else(|| "missing".into())
        }
        fn delete(&self, reference: &str) -> Result<(), String> {
            self.0.borrow_mut().remove(reference);
            Ok(())
        }
    }

    #[test]
    fn matches_the_rfc_6238_sha1_test_vectors() {
        // RFC 6238 appendix B, SHA-1 seed "12345678901234567890"; last six of the 8-digit values.
        let seed = b"12345678901234567890";
        for (time, expected) in [(59u64, "287082"), (1_111_111_109, "081804"), (1_234_567_890, "005924"), (2_000_000_000, "279037")] {
            assert_eq!(code_at_step(seed, time / STEP_SECONDS), expected, "t={time}");
        }
    }

    #[test]
    fn base32_round_trips() {
        let bytes = [0u8, 1, 2, 250, 255, 7, 99, 128, 64, 33];
        assert_eq!(base32_decode(&base32_encode(&bytes)).unwrap(), bytes);
        assert_eq!(base32_encode(b"12345678901234567890"), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    }

    #[test]
    fn a_code_is_accepted_once_within_drift_and_never_replayed() {
        let seed = b"12345678901234567890";
        let now = 1_234_567_890;
        let code = code_at_step(seed, now / STEP_SECONDS);
        let step = verify_code(seed, &code, now, None).expect("current code");
        assert!(verify_code(seed, &code, now + STEP_SECONDS, None).is_some(), "one step of drift");
        assert!(verify_code(seed, &code, now, Some(step)).is_none(), "replay refused");
        assert!(verify_code(seed, "12345", now, None).is_none());
        assert!(verify_code(seed, &code, now + 5 * STEP_SECONDS, None).is_none(), "stale code refused");
    }

    pub(crate) fn temp_identity_db(tag: &str) -> (std::path::PathBuf, Connection) {
        let dir = std::env::temp_dir().join(format!("formulab-mfa-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let conn = crate::identity::open_at(&dir.join("identity.db")).unwrap();
        (dir, conn)
    }

    #[test]
    fn enrollment_needs_a_correct_code_and_then_login_needs_one() {
        let (dir, conn) = temp_identity_db("enroll");
        conn.execute(
            "INSERT INTO users (id, username, normalized_username, display_name, password_hash, role, created_at, updated_at)
             VALUES ('u1', 'u1', 'u1', 'U One', 'x', 'administrator', 't', 't')",
            [],
        ).unwrap();
        let vault = MemoryVault::new();
        let now = 1_700_000_000;
        assert_eq!(check_second_factor(&conn, &vault, "u1", None, now), Ok(false), "no second factor yet");
        let secret = begin_enrollment(&conn, &vault, "u1").unwrap();
        let seed = base32_decode(&secret).unwrap();
        assert!(confirm_enrollment(&conn, &vault, "u1", "000000", now).is_err());
        confirm_enrollment(&conn, &vault, "u1", &code_at_step(&seed, now / STEP_SECONDS), now).unwrap();
        assert!(status(&conn, "u1").unwrap().enabled);
        assert_eq!(check_second_factor(&conn, &vault, "u1", None, now + 60), Err(MFA_REQUIRED.to_string()));
        assert_eq!(check_second_factor(&conn, &vault, "u1", Some("000000"), now + 60), Err(MFA_INVALID.to_string()));
        let later = now + 120;
        assert_eq!(check_second_factor(&conn, &vault, "u1", Some(&code_at_step(&seed, later / STEP_SECONDS)), later), Ok(true));
        disable(&conn, &vault, "u1").unwrap();
        assert!(!status(&conn, "u1").unwrap().enabled);
        assert!(vault.0.borrow().is_empty(), "seeds removed from the vault");
        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

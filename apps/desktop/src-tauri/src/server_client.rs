//! ECO-02.006 — desktop client mode for FormuLab Server.
//!
//! The desktop keeps working when the network does not:
//! - a stable device identity (`X-Device-Id`) and the client version (`X-Client-Version`) go with every call;
//! - the server tokens are kept in client.db only sealed (ChaCha20-Poly1305) with a key held in the OS
//!   credential store, and never reach the renderer (IdP tokens outgrow a Windows credential entry);
//! - server records are cached locally, encrypted (ChaCha20-Poly1305) with a key held in the OS
//!   credential store, readable only while a server sign-in is held and dropped when another
//!   server/company/user signs in;
//! - submissions go into a durable outbox first and are sent with a fixed `Idempotency-Key`, so a
//!   replay after a lost answer never creates a second job;
//! - reconnection is safe: items are sent in order, a network/5xx failure stops the round and backs
//!   off (5 s doubling to 15 min), a 401 keeps everything queued until the user signs in again, and
//!   a refused item is kept as `rejected` with the server's reason rather than dropped;
//! - items queued by one server user are never sent under another user's sign-in.
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Key, Nonce};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

const MAX_BACKOFF_SECS: i64 = 15 * 60;
const HTTP_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;

fn now_secs() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

fn random_hex(bytes: usize) -> Result<String, String> {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).map_err(|_| "no secure random source".to_string())?;
    Ok(buf.iter().map(|b| format!("{b:02x}")).collect())
}

// ------------------------------------------------------------------ store ---

pub(crate) fn open_client_db(path: &Path) -> Result<Connection, String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let conn = Connection::open(path).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "PRAGMA journal_mode=WAL;
         CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS outbox (
           id INTEGER PRIMARY KEY AUTOINCREMENT,
           idempotency_key TEXT NOT NULL UNIQUE,
           owner TEXT NOT NULL,
           kind TEXT NOT NULL,
           method TEXT NOT NULL CHECK (method IN ('POST', 'PUT')),
           path TEXT NOT NULL,
           body TEXT NOT NULL,
           state TEXT NOT NULL CHECK (state IN ('pending', 'sent', 'rejected', 'conflict')),
           attempts INTEGER NOT NULL DEFAULT 0,
           next_attempt_at INTEGER NOT NULL,
           last_error TEXT,
           response TEXT,
           created_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS cache (
           collection TEXT PRIMARY KEY,
           nonce BLOB NOT NULL,
           ciphertext BLOB NOT NULL,
           fetched_at INTEGER NOT NULL
         );",
    )
    .map_err(|e| e.to_string())?;
    Ok(conn)
}

fn get_cfg(conn: &Connection, k: &str) -> Result<Option<String>, String> {
    conn.query_row("SELECT v FROM config WHERE k=?1", [k], |r| r.get(0)).optional().map_err(|e| e.to_string())
}

fn set_cfg(conn: &Connection, k: &str, v: Option<&str>) -> Result<(), String> {
    match v {
        Some(v) => conn.execute("INSERT INTO config (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v=excluded.v", params![k, v]),
        None => conn.execute("DELETE FROM config WHERE k=?1", [k]),
    }
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// Created once per installation; identifies the workstation, not the person.
pub(crate) fn device_id(conn: &Connection) -> Result<String, String> {
    if let Some(id) = get_cfg(conn, "device_id")? {
        return Ok(id);
    }
    let id = format!("dev_{}", random_hex(16)?);
    set_cfg(conn, "device_id", Some(&id))?;
    Ok(id)
}

/// Only https, except on this computer (development and the local test server).
pub(crate) fn normalize_server_url(raw: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(raw.trim()).map_err(|_| "Enter the server address, e.g. https://formulab.example.com".to_string())?;
    let host = url.host_str().unwrap_or_default().to_string();
    let loopback = host == "localhost" || host == "127.0.0.1" || host == "[::1]";
    match url.scheme() {
        "https" => {}
        "http" if loopback => {}
        _ => return Err("The server address must use https (http is allowed only for this computer).".into()),
    }
    if !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() {
        return Err("The server address cannot contain credentials, a query or a fragment.".into());
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

// ------------------------------------------------------------ cache crypto ---

pub(crate) fn seal(key: &[u8; 32], plaintext: &[u8]) -> Result<(Vec<u8>, Vec<u8>), String> {
    let mut nonce = [0u8; 12];
    getrandom::fill(&mut nonce).map_err(|_| "no secure random source".to_string())?;
    let ct = ChaCha20Poly1305::new(Key::from_slice(key))
        .encrypt(Nonce::from_slice(&nonce), plaintext)
        .map_err(|_| "cache encryption failed".to_string())?;
    Ok((nonce.to_vec(), ct))
}

pub(crate) fn open_sealed(key: &[u8; 32], nonce: &[u8], ct: &[u8]) -> Result<Vec<u8>, String> {
    if nonce.len() != 12 {
        return Err("cache entry is damaged".into());
    }
    ChaCha20Poly1305::new(Key::from_slice(key))
        .decrypt(Nonce::from_slice(nonce), ct)
        .map_err(|_| "cache entry could not be decrypted".to_string())
}

pub(crate) fn cache_put(conn: &Connection, key: &[u8; 32], collection: &str, records: &Value, at: i64) -> Result<(), String> {
    let (nonce, ct) = seal(key, serde_json::to_vec(records).map_err(|e| e.to_string())?.as_slice())?;
    conn.execute(
        "INSERT INTO cache (collection, nonce, ciphertext, fetched_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(collection) DO UPDATE SET nonce=excluded.nonce, ciphertext=excluded.ciphertext, fetched_at=excluded.fetched_at",
        params![collection, nonce, ct, at],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn cache_get(conn: &Connection, key: &[u8; 32], collection: &str) -> Result<Option<(Value, i64)>, String> {
    let row: Option<(Vec<u8>, Vec<u8>, i64)> = conn
        .query_row("SELECT nonce, ciphertext, fetched_at FROM cache WHERE collection=?1", [collection], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()
        .map_err(|e| e.to_string())?;
    match row {
        None => Ok(None),
        Some((nonce, ct, at)) => {
            let plain = open_sealed(key, &nonce, &ct)?;
            Ok(Some((serde_json::from_slice(&plain).map_err(|e| e.to_string())?, at)))
        }
    }
}

// ------------------------------------------------------------------ outbox ---

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OutboxItem {
    pub id: i64,
    pub idempotency_key: String,
    pub owner: String,
    pub kind: String,
    pub state: String,
    pub attempts: i64,
    pub next_attempt_at: i64,
    pub last_error: Option<String>,
    pub response: Option<Value>,
    pub created_at: i64,
}

fn enqueue(conn: &Connection, owner: &str, kind: &str, method: &str, path: &str, body: &Value, at: i64) -> Result<OutboxItem, String> {
    let key = format!("ob_{}", random_hex(16)?);
    conn.execute(
        "INSERT INTO outbox (idempotency_key, owner, kind, method, path, body, state, next_attempt_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', ?7, ?7)",
        params![key, owner, kind, method, path, body.to_string(), at],
    )
    .map_err(|e| e.to_string())?;
    Ok(list_outbox(conn)?.into_iter().find(|i| i.idempotency_key == key).expect("just inserted"))
}

pub(crate) fn enqueue_job(conn: &Connection, owner: &str, kind: &str, input: &Value, at: i64) -> Result<OutboxItem, String> {
    enqueue(conn, owner, kind, "POST", "/v1/jobs", &serde_json::json!({ "kind": kind, "input": input }), at)
}

/// ECO-03.004: a command for the ERP, sent through FormuLab Server with the outbox key as its idempotency key,
/// so a replay after a lost answer returns the stored command instead of sending a second one.
pub(crate) fn enqueue_erp_command(conn: &Connection, owner: &str, command: &Value, at: i64) -> Result<OutboxItem, String> {
    if !command["type"].is_string() || !command["payload"].is_object() {
        return Err("An ERP command needs a type and a payload.".into());
    }
    enqueue(conn, owner, "erp.command", "POST", "/v1/erp/commands", command, at)
}

/// Percent-encode one path segment (record keys may contain anything).
fn segment(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// A record write made against `base_revision` (0 = new). If someone changed the record meanwhile the
/// server keeps this write as a conflict branch and the item ends as `conflict`, never overwriting.
pub(crate) fn enqueue_record(conn: &Connection, owner: &str, collection: &str, key: &str, body: &Value, base_revision: i64, at: i64) -> Result<OutboxItem, String> {
    if collection.is_empty() || !collection.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') || key.trim().is_empty() {
        return Err("Unknown collection or empty record key.".into());
    }
    if base_revision < 0 {
        return Err("baseRevision cannot be negative.".into());
    }
    let path = format!("/v1/records/{collection}/{}", segment(key));
    enqueue(conn, owner, "record.put", "PUT", &path, &serde_json::json!({ "body": body, "baseRevision": base_revision }), at)
}

pub(crate) fn list_outbox(conn: &Connection) -> Result<Vec<OutboxItem>, String> {
    let mut st = conn
        .prepare("SELECT id, idempotency_key, owner, kind, state, attempts, next_attempt_at, last_error, response, created_at FROM outbox ORDER BY id DESC LIMIT 200")
        .map_err(|e| e.to_string())?;
    let rows = st
        .query_map([], |r| {
            let response: Option<String> = r.get(8)?;
            Ok(OutboxItem {
                id: r.get(0)?,
                idempotency_key: r.get(1)?,
                owner: r.get(2)?,
                kind: r.get(3)?,
                state: r.get(4)?,
                attempts: r.get(5)?,
                next_attempt_at: r.get(6)?,
                last_error: r.get(7)?,
                response: response.and_then(|s| serde_json::from_str(&s).ok()),
                created_at: r.get(9)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

pub(crate) fn backoff_secs(attempts: i64) -> i64 {
    let exp = attempts.clamp(1, 20) - 1;
    (5i64 << exp).min(MAX_BACKOFF_SECS)
}

#[derive(Debug, PartialEq)]
pub(crate) enum Outcome {
    Accepted(Value),
    /// Network failure, timeout, 408, 429 or 5xx: keep and try later.
    Retry(String),
    /// 401: the server sign-in has expired or was revoked.
    SignInRequired,
    /// 409 edit_conflict: someone changed the record first; the server kept this write as a branch.
    Conflict(Value),
    /// Any other 4xx: the server will never accept this item as it is.
    Rejected(String),
}

pub(crate) fn classify(status: u16, body: &str) -> Outcome {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let message = || {
        let msg = parsed["error"]["message"].as_str().unwrap_or("The server refused the request.").to_string();
        match parsed["error"]["issues"].as_array() {
            Some(issues) if !issues.is_empty() => format!("{msg} {}", issues.iter().filter_map(|i| i.as_str()).collect::<Vec<_>>().join("; ")),
            _ => msg,
        }
    };
    match status {
        200..=299 => Outcome::Accepted(parsed),
        401 => Outcome::SignInRequired,
        409 if parsed["error"]["code"] == "edit_conflict" => Outcome::Conflict(parsed["error"].clone()),
        408 | 429 | 500..=599 => Outcome::Retry(format!("server answered {status}")),
        _ => Outcome::Rejected(message()),
    }
}

/// What every call carries.
pub(crate) struct Session<'a> {
    pub base_url: &'a str,
    pub token: Option<&'a str>,
    pub device_id: &'a str,
    pub client_version: &'a str,
}

fn http(timeout: Duration) -> Result<reqwest::blocking::Client, String> {
    reqwest::blocking::Client::builder()
        .timeout(timeout)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("FormuLab")
        .build()
        .map_err(|e| e.to_string())
}

fn send(s: &Session, method: reqwest::Method, path: &str, body: Option<&str>, idempotency_key: Option<&str>) -> Outcome {
    send_timeout(s, method, path, body, idempotency_key, HTTP_TIMEOUT)
}

fn send_timeout(s: &Session, method: reqwest::Method, path: &str, body: Option<&str>, idempotency_key: Option<&str>, timeout: Duration) -> Outcome {
    let client = match http(timeout) {
        Ok(c) => c,
        Err(e) => return Outcome::Retry(e),
    };
    let mut req = client
        .request(method, format!("{}{}", s.base_url, path))
        .header("X-Device-Id", s.device_id)
        .header("X-Client-Version", s.client_version);
    if let Some(t) = s.token {
        req = req.bearer_auth(t);
    }
    if let Some(k) = idempotency_key {
        req = req.header("Idempotency-Key", k);
    }
    if let Some(b) = body {
        req = req.header("content-type", "application/json").body(b.to_string());
    }
    match req.send() {
        Err(_) => Outcome::Retry("the server could not be reached".into()),
        Ok(res) => {
            let status = res.status().as_u16();
            match res.bytes() {
                Ok(b) if b.len() <= MAX_RESPONSE_BYTES => classify(status, &String::from_utf8_lossy(&b)),
                Ok(_) => Outcome::Rejected("the server answer is too large".into()),
                Err(_) => Outcome::Retry("the server answer was interrupted".into()),
            }
        }
    }
}

#[derive(Serialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FlushReport {
    pub sent: usize,
    pub rejected: usize,
    pub retrying: usize,
    pub conflicts: usize,
    pub sign_in_required: bool,
}

/// Send due items of this owner, oldest first (all pending items when `ignore_backoff`, i.e. the user
/// pressed "Send now"). Stops at the first retryable failure so items keep their order and an
/// unreachable server is not hammered.
pub(crate) fn flush(conn: &Connection, s: &Session, owner: &str, now: i64, ignore_backoff: bool) -> Result<FlushReport, String> {
    let mut report = FlushReport::default();
    let due: Vec<(i64, String, String, String, String, i64)> = {
        let mut st = conn
            .prepare("SELECT id, idempotency_key, method, path, body, attempts FROM outbox WHERE state='pending' AND owner=?1 AND (?3 OR next_attempt_at <= ?2) ORDER BY id")
            .map_err(|e| e.to_string())?;
        let rows = st.query_map(params![owner, now, ignore_backoff], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))).map_err(|e| e.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|e| e.to_string())?
    };
    for (id, key, method, path, body, attempts) in due {
        let method = if method == "PUT" { reqwest::Method::PUT } else { reqwest::Method::POST };
        match send(s, method, &path, Some(&body), Some(&key)) {
            Outcome::Accepted(job) => {
                conn.execute("UPDATE outbox SET state='sent', response=?2, last_error=NULL WHERE id=?1", params![id, job.to_string()]).map_err(|e| e.to_string())?;
                report.sent += 1;
            }
            Outcome::Rejected(why) => {
                conn.execute("UPDATE outbox SET state='rejected', last_error=?2 WHERE id=?1", params![id, why]).map_err(|e| e.to_string())?;
                report.rejected += 1;
            }
            Outcome::Conflict(detail) => {
                let why = detail["message"].as_str().unwrap_or("Someone changed this record first.").to_string();
                conn.execute("UPDATE outbox SET state='conflict', response=?2, last_error=?3 WHERE id=?1", params![id, detail.to_string(), why]).map_err(|e| e.to_string())?;
                report.conflicts += 1;
            }
            Outcome::SignInRequired => {
                report.sign_in_required = true;
                break;
            }
            Outcome::Retry(why) => {
                let n = attempts + 1;
                conn.execute(
                    "UPDATE outbox SET attempts=?2, next_attempt_at=?3, last_error=?4 WHERE id=?1",
                    params![id, n, now + backoff_secs(n), why],
                )
                .map_err(|e| e.to_string())?;
                report.retrying += 1;
                break;
            }
        }
    }
    Ok(report)
}

// ---------------------------------------------------------- tauri commands ---

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ServerUser {
    pub id: String,
    pub company_id: String,
    pub username: String,
    pub display_name: String,
    pub role: String,
    /// Company IdP subject when the server account is linked (ECO-03.002).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idp_subject: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientStatus {
    pub server_url: Option<String>,
    pub device_id: String,
    pub client_version: String,
    pub user: Option<ServerUser>,
    pub signed_in: bool,
    pub outbox: Vec<OutboxItem>,
    /// ECO-03.010: the server address is set by the company (enterprise.json) and cannot be changed here.
    pub server_url_locked: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CollectionRead {
    pub records: Value,
    /// "server" (fresh) or "cache" (offline copy).
    pub source: String,
    pub fetched_at: i64,
}

fn db(app: &AppHandle) -> Result<Connection, String> {
    open_client_db(&crate::backup::app_private_dir(app, "server_client")?.join("client.db"))
}

fn client_version(app: &AppHandle) -> String {
    format!("formulab/{}", app.package_info().version)
}

/// `<server>|<company>|<user>` of the current sign-in; the outbox and cache belong to it.
fn owner_of(url: &str, user: &ServerUser) -> String {
    format!("{url}|{}|{}", user.company_id, user.id)
}

fn current_user(conn: &Connection) -> Result<Option<ServerUser>, String> {
    Ok(get_cfg(conn, "user")?.and_then(|s| serde_json::from_str(&s).ok()))
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn from_hex(s: &str) -> Result<Vec<u8>, String> {
    (0..s.len())
        .step_by(2)
        .map(|i| s.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()).ok_or_else(|| "the stored sign-in is damaged".to_string()))
        .collect()
}

/// Sign-in tokens are sealed with the cache key (which lives in the OS credential store) and kept
/// in client.db. Windows Credential Manager holds at most 2560 bytes (1280 UTF-16 characters) per
/// entry, and company IdP access tokens are longer (Keycloak: about 1.5 KB).
fn put_sealed(conn: &Connection, k: &str, secret: &str) -> Result<(), String> {
    let (nonce, ct) = seal(&cache_key(conn)?, secret.as_bytes())?;
    set_cfg(conn, k, Some(&format!("{}.{}", to_hex(&nonce), to_hex(&ct))))
}

fn get_sealed(conn: &Connection, k: &str) -> Result<Option<zeroize::Zeroizing<String>>, String> {
    let Some(v) = get_cfg(conn, k)? else { return Ok(None) };
    let (nonce, ct) = v.split_once('.').ok_or("the stored sign-in is damaged")?;
    let plain = open_sealed(&cache_key(conn)?, &from_hex(nonce)?, &from_hex(ct)?)?;
    String::from_utf8(plain).map(|s| Some(zeroize::Zeroizing::new(s))).map_err(|_| "the stored sign-in is damaged".to_string())
}

fn bearer_token(conn: &Connection) -> Result<Option<zeroize::Zeroizing<String>>, String> {
    get_sealed(conn, "token_sealed")
}

fn cache_key(conn: &Connection) -> Result<[u8; 32], String> {
    let hex = match get_cfg(conn, "cache_key_ref")? {
        Some(r) => crate::credential_store::read_internal_secret(&r)?.to_string(),
        None => {
            let hex = random_hex(32)?;
            let r = crate::credential_store::store_internal_secret(&hex)?;
            set_cfg(conn, "cache_key_ref", Some(&r))?;
            hex
        }
    };
    let mut key = [0u8; 32];
    for (i, k) in key.iter_mut().enumerate() {
        *k = u8::from_str_radix(hex.get(i * 2..i * 2 + 2).ok_or("cache key is damaged")?, 16).map_err(|_| "cache key is damaged")?;
    }
    Ok(key)
}

fn status_of(conn: &Connection, app: &AppHandle) -> Result<ClientStatus, String> {
    Ok(ClientStatus {
        server_url: get_cfg(conn, "server_url")?,
        device_id: device_id(conn)?,
        client_version: client_version(app),
        user: current_user(conn)?,
        signed_in: get_cfg(conn, "token_sealed")?.is_some(),
        outbox: list_outbox(conn)?,
        server_url_locked: crate::enterprise::load().ok().flatten().is_some_and(|e| e.lock_server_url),
    })
}

fn forget_token(conn: &Connection) -> Result<(), String> {
    // token_ref/refresh_ref: sign-ins stored in the OS credential store before tokens were sealed.
    for k in ["token_ref", "refresh_ref"] {
        if let Some(r) = get_cfg(conn, k)? {
            let _ = crate::credential_store::delete_internal_secret(&r);
        }
        set_cfg(conn, k, None)?;
    }
    set_cfg(conn, "token_sealed", None)?;
    set_cfg(conn, "refresh_sealed", None)
}

/// Store a new server session for `user`; the cache belongs to the previous server/company/user and is
/// dropped when that changes.
fn adopt_session(conn: &Connection, url: &str, user: &ServerUser, bearer: &str, refresh: Option<&str>) -> Result<(), String> {
    let previous = current_user(conn)?.map(|u| owner_of(url, &u));
    if previous.as_deref() != Some(owner_of(url, user).as_str()) {
        conn.execute("DELETE FROM cache", []).map_err(|e| e.to_string())?;
    }
    forget_token(conn)?;
    put_sealed(conn, "token_sealed", bearer)?;
    if let Some(r) = refresh {
        put_sealed(conn, "refresh_sealed", r)?;
    }
    set_cfg(conn, "user", Some(&serde_json::to_string(user).map_err(|e| e.to_string())?))
}

/// Company sign-in: replace an expired access token using the refresh token. False when not possible.
fn try_refresh(conn: &Connection) -> Result<bool, String> {
    let (Some(refresh), Some(endpoint), Some(client_id)) = (get_sealed(conn, "refresh_sealed")?, get_cfg(conn, "idp_token_endpoint")?, get_cfg(conn, "idp_client_id")?) else {
        return Ok(false);
    };
    let Ok(tokens) = token_request(&endpoint, &[("grant_type", "refresh_token"), ("refresh_token", refresh.as_str()), ("client_id", client_id.as_str())]) else {
        return Ok(false);
    };
    put_sealed(conn, "token_sealed", &tokens.access_token)?;
    put_sealed(conn, "refresh_sealed", tokens.refresh_token.as_deref().unwrap_or(refresh.as_str()))?;
    Ok(true)
}

// ------------------------------------------------- company sign-in (PKCE) ---

/// ECO-03.002: what the server publishes for company sign-in (`GET /v1/auth/oidc`).
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OidcInfo {
    pub client_id: String,
    pub audience: String,
    pub scopes: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
}

#[derive(Deserialize, Debug)]
pub(crate) struct IdpTokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub id_token: Option<String>,
}

pub(crate) fn b64url(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity(bytes.len() * 4 / 3 + 2);
    for chunk in bytes.chunks(3) {
        let n = chunk.iter().enumerate().fold(0u32, |acc, (i, b)| acc | (*b as u32) << (16 - 8 * i));
        for i in 0..=chunk.len() {
            out.push(A[((n >> (18 - 6 * i)) & 63) as usize] as char);
        }
    }
    out
}

fn b64url_decode(s: &str) -> Option<Vec<u8>> {
    let val = |c: u8| match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'-' => Some(62),
        b'_' => Some(63),
        _ => None,
    };
    let mut out = Vec::new();
    for chunk in s.as_bytes().chunks(4) {
        let mut n = 0u32;
        for (i, c) in chunk.iter().enumerate() {
            n |= (val(*c)? as u32) << (18 - 6 * i);
        }
        for i in 0..chunk.len().saturating_sub(1) {
            out.push((n >> (16 - 8 * i)) as u8);
        }
    }
    Some(out)
}

/// RFC 7636: a random verifier and its S256 challenge.
pub(crate) fn pkce_pair() -> Result<(String, String), String> {
    use sha2::Digest;
    let mut buf = [0u8; 32];
    getrandom::fill(&mut buf).map_err(|_| "no secure random source".to_string())?;
    let verifier = b64url(&buf);
    let challenge = b64url(&sha2::Sha256::digest(verifier.as_bytes()));
    Ok((verifier, challenge))
}

fn token_request(endpoint: &str, form: &[(&str, &str)]) -> Result<IdpTokens, String> {
    // application/x-www-form-urlencoded, encoded by the URL parser (reqwest's form feature is not enabled).
    let encoded = reqwest::Url::parse_with_params("http://form.invalid/", form).map_err(|e| e.to_string())?.query().unwrap_or_default().to_string();
    let res = http(HTTP_TIMEOUT)?.post(endpoint).header("content-type", "application/x-www-form-urlencoded").body(encoded).send().map_err(|_| "The company sign-in service could not be reached.".to_string())?;
    let status = res.status();
    let body: Value = res.bytes().ok().and_then(|b| serde_json::from_slice(&b).ok()).ok_or(()).map_err(|_| "The company sign-in service answer was not understood.".to_string())?;
    if !status.is_success() {
        return Err(format!("The company sign-in service refused: {}", body["error"].as_str().unwrap_or("unknown error")));
    }
    serde_json::from_value(body).map_err(|_| "The company sign-in service answer was not understood.".to_string())
}

/// Authorization code + PKCE with a loopback redirect (RFC 8252): `open` shows the IdP page in the
/// system browser; the IdP sends the browser back to 127.0.0.1 with the code.
pub(crate) fn pkce_sign_in(info: &OidcInfo, open: &dyn Fn(&str) -> Result<(), String>, timeout: Duration) -> Result<IdpTokens, String> {
    use std::io::{Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let redirect = format!("http://127.0.0.1:{}/callback", listener.local_addr().map_err(|e| e.to_string())?.port());
    let (verifier, challenge) = pkce_pair()?;
    let (state, nonce) = (random_hex(16)?, random_hex(16)?);
    let mut url = reqwest::Url::parse(&info.authorization_endpoint).map_err(|_| "The company sign-in address is not valid.".to_string())?;
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", &info.client_id)
        .append_pair("redirect_uri", &redirect)
        .append_pair("scope", &info.scopes)
        .append_pair("audience", &info.audience)
        .append_pair("state", &state)
        .append_pair("nonce", &nonce)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256");
    open(url.as_str())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = std::time::Instant::now() + timeout;
    let code = loop {
        if std::time::Instant::now() > deadline {
            return Err("Company sign-in timed out.".into());
        }
        let Ok((mut stream, _)) = listener.accept() else {
            std::thread::sleep(Duration::from_millis(50));
            continue;
        };
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let mut buf = vec![0u8; 8192];
        let n = stream.read(&mut buf).unwrap_or(0);
        let head = String::from_utf8_lossy(&buf[..n]).to_string();
        let target = head.split_whitespace().nth(1).unwrap_or("/").to_string();
        let Ok(got) = reqwest::Url::parse(&format!("http://127.0.0.1{target}")) else { continue };
        if got.path() != "/callback" {
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
            continue;
        }
        let q: std::collections::HashMap<String, String> = got.query_pairs().into_owned().collect();
        let (ok, message) = match (q.get("state"), q.get("code"), q.get("error")) {
            (Some(s), Some(c), None) if *s == state => (Some(c.clone()), "Signed in to FormuLab. You can close this window."),
            (_, _, Some(_)) => (None, "Company sign-in was not completed. You can close this window."),
            _ => (None, "This sign-in answer does not belong to FormuLab's request."),
        };
        let page = format!("<!doctype html><meta charset=utf-8><title>FormuLab</title><p>{message}</p>");
        let _ = write!(stream, "HTTP/1.1 200 OK\r\ncontent-type: text/html; charset=utf-8\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{page}", page.len());
        break ok.ok_or_else(|| q.get("error").map(|e| format!("Company sign-in was refused: {e}")).unwrap_or_else(|| "Company sign-in answer did not match the request.".into()))?;
    };
    let tokens = token_request(&info.token_endpoint, &[
        ("grant_type", "authorization_code"),
        ("code", code.as_str()),
        ("redirect_uri", redirect.as_str()),
        ("client_id", info.client_id.as_str()),
        ("code_verifier", verifier.as_str()),
        // Some identity providers take the audience at the token endpoint rather than at /authorize.
        ("audience", info.audience.as_str()),
    ])?;
    // The ID token, when given, must answer this request (nonce), so a replayed token cannot be injected.
    if let Some(id) = &tokens.id_token {
        let claims: Value = id.split('.').nth(1).and_then(b64url_decode).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        if claims["nonce"].as_str().is_some_and(|n| n != nonce) {
            return Err("The company sign-in answer did not match this request.".into());
        }
    }
    Ok(tokens)
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn server_client_status(app: AppHandle, token: String) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let conn = db(&app)?;
        // The company's preset server applies when none is set here, and always when it is locked.
        if let Some(e) = crate::enterprise::load()? {
            if let Some(url) = e.server_url {
                let current = get_cfg(&conn, "server_url")?;
                if current.is_none() || (e.lock_server_url && current.as_deref() != Some(url.as_str())) {
                    if current.is_some() {
                        forget_token(&conn)?;
                        set_cfg(&conn, "user", None)?;
                        conn.execute("DELETE FROM cache", []).map_err(|e| e.to_string())?;
                    }
                    set_cfg(&conn, "server_url", Some(&url))?;
                }
            }
        }
        status_of(&conn, &app)
    })
    .await
}

#[tauri::command]
pub async fn server_client_configure(app: AppHandle, token: String, server_url: Option<String>) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let conn = db(&app)?;
        let url = server_url.filter(|u| !u.trim().is_empty()).map(|u| normalize_server_url(&u)).transpose()?;
        if let Some(e) = crate::enterprise::load()? {
            if e.lock_server_url && url != e.server_url {
                return Err("Your company set the FormuLab Server address for this computer; it cannot be changed here.".into());
            }
        }
        if url != get_cfg(&conn, "server_url")? {
            // A different server means a different identity; queued items stay with their owner.
            forget_token(&conn)?;
            set_cfg(&conn, "user", None)?;
            conn.execute("DELETE FROM cache", []).map_err(|e| e.to_string())?;
        }
        set_cfg(&conn, "server_url", url.as_deref())?;
        status_of(&conn, &app)
    })
    .await
}

/// ECO-03.002: sign in with the company account (identity provider, authorization code + PKCE in the
/// system browser). The person's FormuLab account on the server must be linked to their IdP subject.
#[tauri::command]
pub async fn server_client_sign_in_company(app: AppHandle, token: String) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let conn = db(&app)?;
        let url = get_cfg(&conn, "server_url")?.ok_or("Set the server address first.")?;
        let device = device_id(&conn)?;
        let version = client_version(&app);
        let anon = Session { base_url: &url, token: None, device_id: &device, client_version: &version };
        let info: OidcInfo = match send(&anon, reqwest::Method::GET, "/v1/auth/oidc", None, None) {
            Outcome::Accepted(v) => serde_json::from_value(v).map_err(|_| "The server's company sign-in settings were not understood.")?,
            Outcome::Retry(why) => return Err(format!("The server could not be reached: {why}.")),
            _ => return Err("This server has no company sign-in configured.".into()),
        };
        let tokens = pkce_sign_in(&info, &|u| opener::open(u).map_err(|_| "The browser could not be opened.".to_string()), Duration::from_secs(300))?;
        let signed = Session { base_url: &url, token: Some(&tokens.access_token), device_id: &device, client_version: &version };
        let user: ServerUser = match send(&signed, reqwest::Method::GET, "/v1/me", None, None) {
            Outcome::Accepted(v) => serde_json::from_value(v).map_err(|_| "The server answer was not understood.")?,
            Outcome::SignInRequired => return Err("Your company account is not linked to a FormuLab account on this server. Ask an administrator to link it.".into()),
            Outcome::Retry(why) => return Err(format!("The server could not be reached: {why}.")),
            Outcome::Rejected(why) => return Err(why),
            Outcome::Conflict(_) => return Err("The server reported an unexpected edit conflict.".into()),
        };
        adopt_session(&conn, &url, &user, &tokens.access_token, tokens.refresh_token.as_deref())?;
        set_cfg(&conn, "idp_token_endpoint", Some(&info.token_endpoint))?;
        set_cfg(&conn, "idp_client_id", Some(&info.client_id))?;
        status_of(&conn, &app)
    })
    .await
}

#[tauri::command]
pub async fn server_client_sign_in(app: AppHandle, token: String, username: String, password: String) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    let password = zeroize::Zeroizing::new(password);
    blocking(move || {
        let conn = db(&app)?;
        let url = get_cfg(&conn, "server_url")?.ok_or("Set the server address first.")?;
        let device = device_id(&conn)?;
        let version = client_version(&app);
        let s = Session { base_url: &url, token: None, device_id: &device, client_version: &version };
        let body = serde_json::json!({ "username": username, "password": password.as_str() }).to_string();
        match send(&s, reqwest::Method::POST, "/v1/auth/login", Some(&body), None) {
            Outcome::Accepted(v) => {
                let user: ServerUser = serde_json::from_value(v["user"].clone()).map_err(|_| "The server answer was not understood.")?;
                let bearer = v["token"].as_str().ok_or("The server answer was not understood.")?;
                adopt_session(&conn, &url, &user, bearer, None)?;
                status_of(&conn, &app)
            }
            Outcome::SignInRequired => Err("Invalid username or password.".into()),
            Outcome::Retry(why) => Err(format!("Sign-in failed: {why}.")),
            Outcome::Rejected(why) => Err(why),
            Outcome::Conflict(_) => Err("The server reported an unexpected edit conflict.".into()),
        }
    })
    .await
}

#[tauri::command]
pub async fn server_client_sign_out(app: AppHandle, token: String) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let conn = db(&app)?;
        if let (Some(url), Some(t)) = (get_cfg(&conn, "server_url")?, bearer_token(&conn)?) {
            let device = device_id(&conn)?;
            let version = client_version(&app);
            // Best effort: offline sign-out still forgets the token here.
            let _ = send(&Session { base_url: &url, token: Some(&t), device_id: &device, client_version: &version }, reqwest::Method::POST, "/v1/auth/logout", None, None);
        }
        forget_token(&conn)?;
        status_of(&conn, &app)
    })
    .await
}

/// Queue a job for the server and try to send it at once. It stays queued when offline.
#[tauri::command]
pub async fn server_client_submit_job(app: AppHandle, token: String, kind: String, input: Value) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let conn = db(&app)?;
        let url = get_cfg(&conn, "server_url")?.ok_or("Set the server address first.")?;
        let user = current_user(&conn)?.ok_or("Sign in to the server first.")?;
        enqueue_job(&conn, &owner_of(&url, &user), &kind, &input, now_secs())?;
        flush_now(&conn, &app, false)?;
        status_of(&conn, &app)
    })
    .await
}

/// Local accounts as the migration sends them: the argon2id hash moves, never a password.
pub(crate) fn local_accounts(conn: &Connection) -> Result<Vec<Value>, String> {
    let mut st = conn.prepare("SELECT username, display_name, role, password_hash, status FROM users ORDER BY username").map_err(|e| e.to_string())?;
    let rows = st
        .query_map([], |r| {
            let status: String = r.get(4)?;
            Ok(serde_json::json!({
                "username": r.get::<_, String>(0)?, "displayName": r.get::<_, String>(1)?, "role": r.get::<_, String>(2)?,
                "passwordHash": r.get::<_, String>(3)?, "active": status == "active",
            }))
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
}

pub(crate) fn import_body(collections: Vec<(String, Vec<Value>)>, users: Vec<Value>, device: &str, dry_run: bool) -> Value {
    let records: Vec<Value> = collections
        .into_iter()
        .flat_map(|(collection, rows)| rows.into_iter().map(move |body| serde_json::json!({ "collection": collection, "body": body })))
        .collect();
    serde_json::json!({ "dryRun": dry_run, "sourceDevice": device, "records": records, "users": users })
}

fn admin_call(app: &AppHandle, method: reqwest::Method, path: &str, body: Option<&str>) -> Result<Value, String> {
    let conn = db(app)?;
    let url = get_cfg(&conn, "server_url")?.ok_or("Set the server address first.")?;
    let t = bearer_token(&conn)?.ok_or("Sign in to the server first.")?;
    let device = device_id(&conn)?;
    let version = client_version(app);
    let s = Session { base_url: &url, token: Some(&t), device_id: &device, client_version: &version };
    match send_timeout(&s, method, path, body, None, Duration::from_secs(600)) {
        Outcome::Accepted(v) => Ok(v),
        Outcome::SignInRequired => {
            forget_token(&conn)?;
            Err("The server sign-in has expired. Sign in again.".into())
        }
        Outcome::Retry(why) => Err(format!("The server could not complete this: {why}.")),
        Outcome::Rejected(why) => Err(why),
        Outcome::Conflict(_) => Err("The server reported an unexpected edit conflict.".into()),
    }
}

/// ECO-02.008: send this computer's records and accounts to the server. `dry_run` only reports. The
/// local data is read, never changed; the server adds only what it does not have.
#[tauri::command]
pub async fn server_client_migrate(app: AppHandle, token: String, dry_run: bool) -> Result<Value, String> {
    crate::authz::authorize_app(&app, &token, "systemAdministration", "administer")?;
    blocking(move || {
        let collections = crate::masterdata::read_all_collections(&app)?;
        let users = local_accounts(&crate::identity::open_identity_db(&app)?)?;
        let device = device_id(&db(&app)?)?;
        let body = import_body(collections, users, &device, dry_run).to_string();
        admin_call(&app, reqwest::Method::POST, "/v1/migration/import", Some(&body))
    })
    .await
}

#[tauri::command]
pub async fn server_client_migration_rollback(app: AppHandle, token: String, batch_id: String) -> Result<Value, String> {
    crate::authz::authorize_app(&app, &token, "systemAdministration", "administer")?;
    if batch_id.len() != 36 || !batch_id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("Unknown migration batch.".into());
    }
    blocking(move || admin_call(&app, reqwest::Method::POST, &format!("/v1/migration/batches/{batch_id}/rollback"), None)).await
}

/// Queue a record write against the revision the user edited and try to send it at once.
#[tauri::command]
pub async fn server_client_queue_record(app: AppHandle, token: String, collection: String, key: String, body: Value, base_revision: i64) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let conn = db(&app)?;
        let url = get_cfg(&conn, "server_url")?.ok_or("Set the server address first.")?;
        let user = current_user(&conn)?.ok_or("Sign in to the server first.")?;
        enqueue_record(&conn, &owner_of(&url, &user), &collection, &key, &body, base_revision, now_secs())?;
        flush_now(&conn, &app, false)?;
        status_of(&conn, &app)
    })
    .await
}

/// Queue an ERP command (checked against the shared rules by the caller) and try to send it at once.
#[tauri::command]
pub async fn server_client_queue_erp_command(app: AppHandle, token: String, command: Value) -> Result<ClientStatus, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let conn = db(&app)?;
        let url = get_cfg(&conn, "server_url")?.ok_or("Set the server address first.")?;
        let user = current_user(&conn)?.ok_or("Sign in to the server first.")?;
        enqueue_erp_command(&conn, &owner_of(&url, &user), &command, now_secs())?;
        flush_now(&conn, &app, false)?;
        status_of(&conn, &app)
    })
    .await
}

fn flush_now(conn: &Connection, app: &AppHandle, ignore_backoff: bool) -> Result<FlushReport, String> {
    let (Some(url), Some(user), Some(t)) = (get_cfg(conn, "server_url")?, current_user(conn)?, bearer_token(conn)?) else {
        return Ok(FlushReport { sign_in_required: true, ..Default::default() });
    };
    let device = device_id(conn)?;
    let version = client_version(app);
    let s = Session { base_url: &url, token: Some(&t), device_id: &device, client_version: &version };
    let mut report = flush(conn, &s, &owner_of(&url, &user), now_secs(), ignore_backoff)?;
    if report.sign_in_required && try_refresh(conn)? {
        let t = bearer_token(conn)?.ok_or("Sign in to the server first.")?;
        let s = Session { base_url: &url, token: Some(&t), device_id: &device, client_version: &version };
        report = flush(conn, &s, &owner_of(&url, &user), now_secs(), ignore_backoff)?;
    }
    if report.sign_in_required {
        forget_token(conn)?;
    }
    Ok(report)
}

/// "Send now": ignores the back-off wait (the user asked), keeps the order and stop rules.
#[tauri::command]
pub async fn server_client_flush(app: AppHandle, token: String) -> Result<FlushReport, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || flush_now(&db(&app)?, &app, true)).await
}

/// Fresh data from the server, or the encrypted local copy (labelled as such) when it cannot be reached.
/// `Ok(None)` means the server sign-in has ended.
pub(crate) fn read_through(conn: &Connection, s: &Session, key: &[u8; 32], path: &str, cache_name: &str, now: i64) -> Result<Option<CollectionRead>, String> {
    match send(s, reqwest::Method::GET, path, None, None) {
        Outcome::Accepted(records) => {
            cache_put(conn, key, cache_name, &records, now)?;
            Ok(Some(CollectionRead { records, source: "server".into(), fetched_at: now }))
        }
        Outcome::Retry(why) => match cache_get(conn, key, cache_name)? {
            Some((records, at)) => Ok(Some(CollectionRead { records, source: "cache".into(), fetched_at: at })),
            None => Err(format!("Offline ({why}) and nothing cached for this yet.")),
        },
        Outcome::SignInRequired => Ok(None),
        Outcome::Rejected(why) => Err(why),
        Outcome::Conflict(_) => Err("The server reported an unexpected edit conflict.".into()),
    }
}

/// ECO-03.009: local collections whose editing is retired because a verified ERP synchronization replaces
/// them (as the server last reported). Empty when the desktop has never seen such a report.
pub(crate) fn erp_replaced(app: &AppHandle) -> Vec<String> {
    // A desktop that never connected to a server has no client store; do not create one here.
    let exists = tauri::Manager::path(app).app_data_dir().map(|d| d.join("server_client").join("client.db").exists()).unwrap_or(false);
    if !exists {
        return Vec::new();
    }
    db(app)
        .ok()
        .and_then(|conn| get_cfg(&conn, "erp_replaced").ok().flatten())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Refusal for a local write to a collection the ERP now maintains.
pub(crate) fn ensure_not_replaced_by_erp(app: &AppHandle, collection: &str) -> Result<(), String> {
    if erp_replaced(app).iter().any(|c| c == collection) {
        return Err(format!(
            "{collection} is maintained in the ERP now. FormuLab shows the ERP's records; propose changes through the ERP (Settings > FormuLab Server)."
        ));
    }
    Ok(())
}

fn remember_replacements(conn: &Connection, read: &CollectionRead) -> Result<(), String> {
    // Only a fresh server answer changes what is retired; an offline copy keeps the last known state.
    if read.source == "server" {
        if let Some(list) = read.records.get("verifiedReplacements").and_then(|v| v.as_array()) {
            set_cfg(conn, "erp_replaced", Some(&Value::Array(list.clone()).to_string()))?;
        }
    }
    Ok(())
}

fn read_command(app: &AppHandle, path: &str, cache_name: &str) -> Result<CollectionRead, String> {
    let conn = db(app)?;
    let url = get_cfg(&conn, "server_url")?.ok_or("Set the server address first.")?;
    let t = bearer_token(&conn)?.ok_or("Sign in to the server first.")?;
    let key = cache_key(&conn)?;
    let device = device_id(&conn)?;
    let version = client_version(app);
    let s = Session { base_url: &url, token: Some(&t), device_id: &device, client_version: &version };
    if let Some(read) = read_through(&conn, &s, &key, path, cache_name, now_secs())? {
        if path == "/v1/erp/status" {
            remember_replacements(&conn, &read)?;
        }
        return Ok(read);
    }
    if try_refresh(&conn)? {
        let t = bearer_token(&conn)?.ok_or("Sign in to the server first.")?;
        let s = Session { base_url: &url, token: Some(&t), device_id: &device, client_version: &version };
        if let Some(read) = read_through(&conn, &s, &key, path, cache_name, now_secs())? {
            return Ok(read);
        }
    }
    forget_token(&conn)?;
    Err("The server sign-in has expired. Sign in again.".into())
}

/// ECO-03.011: publish a production-approved version with its approval to the server, then release it
/// to the ERP. The server re-checks the signed-in person's production-approval authority and records
/// them as the approver of record; the release state comes back (imported, pending or refused).
#[tauri::command]
pub async fn server_client_release_formula(app: AppHandle, token: String, formulation: Value, version: Value, approval: Value) -> Result<Value, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || {
        let version_id = version["id"].as_str().ok_or("The version has no id.")?.to_string();
        let publish = serde_json::json!({ "formulation": formulation, "version": version, "approval": approval }).to_string();
        admin_call(&app, reqwest::Method::POST, "/v1/formulations/publish", Some(&publish))?;
        admin_call(&app, reqwest::Method::POST, "/v1/erp/releases", Some(&serde_json::json!({ "versionId": version_id }).to_string()))
    })
    .await
}

/// ECO-03.011: the formulation's ERP releases on the server (fresh, or the offline copy).
#[tauri::command]
pub async fn server_client_releases(app: AppHandle, token: String, formulation_id: String) -> Result<CollectionRead, String> {
    crate::authz::current_actor_app(&app, &token)?;
    let path = reqwest::Url::parse_with_params("http://x.invalid/v1/erp/releases", &[("formulationId", formulation_id.as_str())]).map_err(|e| e.to_string())?;
    let path = format!("{}?{}", path.path(), path.query().unwrap_or_default());
    blocking(move || read_command(&app, &path, &format!("releases:{formulation_id}"))).await
}

fn plain_name(s: &str) -> bool {
    !s.is_empty() && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

/// Server records of one collection (fresh, or the offline copy).
#[tauri::command]
pub async fn server_client_read_collection(app: AppHandle, token: String, collection: String) -> Result<CollectionRead, String> {
    crate::authz::current_actor_app(&app, &token)?;
    if !plain_name(&collection) {
        return Err("Unknown collection.".into());
    }
    blocking(move || read_command(&app, &format!("/v1/records/{collection}"), &collection)).await
}

/// ECO-03.003: ERP master data (read-only projections the server keeps from the ERP change feed), or
/// the offline copy. `status` returns the sync state and counts instead of records.
#[tauri::command]
pub async fn server_client_read_erp(app: AppHandle, token: String, entity: String) -> Result<CollectionRead, String> {
    crate::authz::current_actor_app(&app, &token)?;
    if !plain_name(&entity) {
        return Err("Unknown ERP entity.".into());
    }
    blocking(move || read_command(&app, &format!("/v1/erp/{entity}"), &format!("erp:{entity}"))).await
}

/// ECO-03.015: the signed-in person's ERP commands with the ERP's answers (applied, pending_approval with
/// its approval request, rejected), fresh or the offline copy.
#[tauri::command]
pub async fn server_client_erp_commands(app: AppHandle, token: String) -> Result<CollectionRead, String> {
    crate::authz::current_actor_app(&app, &token)?;
    blocking(move || read_command(&app, "/v1/erp/commands", "erp-commands")).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    fn temp_db() -> (tempdir::Dir, Connection) {
        let dir = tempdir::Dir::new();
        let conn = open_client_db(&dir.0.join("client.db")).unwrap();
        (dir, conn)
    }

    mod tempdir {
        pub struct Dir(pub std::path::PathBuf);
        impl Dir {
            pub fn new() -> Self {
                let p = std::env::temp_dir().join(format!("fl-client-{}", super::super::random_hex(8).unwrap()));
                std::fs::create_dir_all(&p).unwrap();
                Dir(p)
            }
        }
        impl Drop for Dir {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
    }

    /// A one-thread HTTP server that answers each request with the next scripted (status, body) and
    /// records the request heads it saw.
    fn mock(script: Vec<(u16, &'static str)>) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for (status, body) in script {
                let Ok((mut stream, _)) = listener.accept() else { return };
                let mut buf = vec![0u8; 65536];
                let n = stream.read(&mut buf).unwrap_or(0);
                log.lock().unwrap().push(String::from_utf8_lossy(&buf[..n]).to_string());
                let _ = write!(stream, "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            }
        });
        (url, seen)
    }

    /// A Keycloak access token (~1.5 KB) is longer than one Windows credential entry holds; the
    /// tokens are sealed into client.db instead, and only the 32-byte key uses the OS store.
    #[test]
    fn long_idp_tokens_are_sealed_in_the_client_db() {
        let (_dir, conn) = temp_db();
        let user = ServerUser { id: "usr_1".into(), company_id: "povu".into(), username: "owner".into(), display_name: "Owner".into(), role: "owner".into(), idp_subject: Some("sub".into()) };
        let access = "a".repeat(4000);
        adopt_session(&conn, "http://127.0.0.1:1", &user, &access, Some("r-token")).unwrap();
        assert_eq!(bearer_token(&conn).unwrap().unwrap().as_str(), access);
        assert_eq!(get_sealed(&conn, "refresh_sealed").unwrap().unwrap().as_str(), "r-token");
        let stored: String = conn.query_row("SELECT group_concat(v) FROM config", [], |r| r.get(0)).unwrap();
        assert!(!stored.contains("aaaa") && !stored.contains("r-token"), "tokens are never stored in clear");
        forget_token(&conn).unwrap();
        assert!(bearer_token(&conn).unwrap().is_none());
        assert!(get_sealed(&conn, "refresh_sealed").unwrap().is_none());
        let _ = crate::credential_store::delete_internal_secret(&get_cfg(&conn, "cache_key_ref").unwrap().unwrap());
    }

    fn session<'a>(url: &'a str) -> Session<'a> {
        Session { base_url: url, token: Some("tok"), device_id: "dev_1", client_version: "formulab/9.9.9" }
    }

    /// Joint check against a running FormuLab Server (apps/server): `FORMULAB_JOINT_URL` and a bearer
    /// `FORMULAB_JOINT_TOKEN` from `POST /v1/auth/login`. Run with `cargo test joint -- --ignored`.
    #[test]
    #[ignore]
    fn joint_outbox_against_a_real_server() {
        let url = std::env::var("FORMULAB_JOINT_URL").expect("FORMULAB_JOINT_URL");
        let token = std::env::var("FORMULAB_JOINT_TOKEN").expect("FORMULAB_JOINT_TOKEN");
        let s = Session { base_url: &url, token: Some(&token), device_id: "dev_joint", client_version: "formulab/joint" };
        let (_dir, conn) = temp_db();
        let problem = serde_json::json!({
            "schemaVersion": "1.0", "id": "p1", "projectId": "f1", "productFamilyId": "liquid_detergent", "batch": { "sizeKg": "100" },
            "materials": [{ "id": "a", "materialCode": "A", "name": "A", "price": { "value": "1", "state": "known" },
              "activeMatterPercent": { "value": "50", "state": "known" }, "stock": { "value": "10", "state": "known" }, "minUsePercent": "0", "maxUsePercent": "100" }],
            "objectiveConfig": { "type": "weighted", "objectives": [{ "metric": "raw_material_cost", "direction": "minimize", "weight": "1" }] },
            "createdAt": "2026-12-03T00:00:00Z"
        });
        enqueue_job(&conn, "o", "optimize.advanced", &problem, 0).unwrap();
        enqueue_job(&conn, "o", "optimize.advanced", &serde_json::json!({}), 0).unwrap();
        assert_eq!(flush(&conn, &s, "o", 1, false).unwrap(), FlushReport { sent: 1, rejected: 1, ..Default::default() });
        let items = list_outbox(&conn).unwrap();
        let sent = items.iter().find(|i| i.state == "sent").unwrap().clone();
        assert!(items.iter().any(|i| i.state == "rejected" && i.last_error.as_deref().unwrap_or("").contains("schemaVersion")));
        // The answer was "lost": the item goes back to pending and is replayed with the same key.
        conn.execute("UPDATE outbox SET state='pending' WHERE id=?1", [sent.id]).unwrap();
        assert_eq!(flush(&conn, &s, "o", 2, false).unwrap().sent, 1);
        let replayed = list_outbox(&conn).unwrap().into_iter().find(|i| i.id == sent.id).unwrap();
        assert_eq!(replayed.response.unwrap()["id"], sent.response.unwrap()["id"], "one submission, one job");

        // Two devices edit the same record from revision 0: the second is kept as a conflict branch.
        let first = enqueue_record(&conn, "o", "materials", "M-J", &serde_json::json!({ "code": "M-J", "name": "first" }), 0, 3).unwrap();
        let second = enqueue_record(&conn, "o", "materials", "M-J", &serde_json::json!({ "code": "M-J", "name": "second" }), 0, 3).unwrap();
        assert_eq!(flush(&conn, &s, "o", 4, false).unwrap(), FlushReport { sent: 1, conflicts: 1, ..Default::default() });
        let items = list_outbox(&conn).unwrap();
        assert_eq!(items.iter().find(|i| i.id == first.id).unwrap().response.as_ref().unwrap()["revision"], 1);
        let branch = items.iter().find(|i| i.id == second.id).unwrap();
        assert_eq!(branch.state, "conflict");
        assert_eq!(branch.response.as_ref().unwrap()["current"]["name"], "first");

        // Migration: dry run, commit, rollback — the server keeps its own newer record.
        let batch = import_body(
            vec![("materials".into(), vec![serde_json::json!({ "code": "M-J", "name": "desktop" }), serde_json::json!({ "code": "M-K" })])],
            vec![serde_json::json!({ "username": "lab-j", "displayName": "Lab J", "role": "quality", "passwordHash": "$argon2id$v=19$m=19456,t=2,p=1$lxYDms5xY6ySkkLD2pElQQ$+CTHBxvw07bSrolPnOVVqQ6owYqqQnWYhrwoGSn1r4g", "active": true })],
            "dev_joint",
            true,
        );
        let Outcome::Accepted(dry) = send(&s, reqwest::Method::POST, "/v1/migration/import", Some(&batch.to_string()), None) else { panic!("dry run") };
        assert_eq!((dry["report"]["create"].as_i64(), dry["report"]["conflicts"][0]["key"].as_str()), (Some(1), Some("M-J")));
        let mut commit = batch.clone();
        commit["dryRun"] = serde_json::json!(false);
        let Outcome::Accepted(done) = send(&s, reqwest::Method::POST, "/v1/migration/import", Some(&commit.to_string()), None) else { panic!("commit") };
        let batch_id = done["batchId"].as_str().unwrap().to_string();
        let Outcome::Accepted(undone) = send(&s, reqwest::Method::POST, &format!("/v1/migration/batches/{batch_id}/rollback"), None, None) else { panic!("rollback") };
        assert_eq!(undone, serde_json::json!({ "removed": 1, "keptChanged": [], "deactivatedUsers": 1 }));
    }

    #[test]
    fn a_stale_record_write_ends_as_a_conflict_and_does_not_block_the_queue() {
        let (_dir, conn) = temp_db();
        let item = enqueue_record(&conn, "o", "materials", "M 1/x", &serde_json::json!({ "code": "M 1/x" }), 1, 0).unwrap();
        enqueue_job(&conn, "o", "optimize.advanced", &serde_json::json!({}), 0).unwrap();
        assert!(enqueue_record(&conn, "o", "Materials", "k", &serde_json::json!({}), 0, 0).is_err());
        let (url, seen) = mock(vec![
            (409, r#"{"error":{"code":"edit_conflict","message":"Someone changed this record since you read it.","conflictId":"c-1","currentRevision":2}}"#),
            (202, r#"{"id":"j"}"#),
        ]);
        let r = flush(&conn, &session(&url), "o", 1, false).unwrap();
        assert_eq!((r.conflicts, r.sent), (1, 1));
        let head = seen.lock().unwrap()[0].clone();
        assert!(head.starts_with("PUT /v1/records/materials/M%201%2Fx HTTP/1.1"), "{head}");
        assert!(head.contains(r#""baseRevision":1"#));
        let saved = list_outbox(&conn).unwrap().into_iter().find(|i| i.id == item.id).unwrap();
        assert_eq!(saved.state, "conflict");
        assert_eq!(saved.response.unwrap()["conflictId"], "c-1");
        // A job 409 (idempotency reuse) is a refusal, not an edit conflict.
        assert!(matches!(classify(409, r#"{"error":{"code":"idempotency_conflict","message":"x"}}"#), Outcome::Rejected(_)));
    }

    #[test]
    fn migration_sends_hashes_not_passwords_and_every_collection_record() {
        let dir = tempdir::Dir::new();
        let id = crate::identity::open_at(&dir.0.join("identity.db")).unwrap();
        id.execute(
            "INSERT INTO users (id, username, normalized_username, display_name, password_hash, role, status, created_at, updated_at) VALUES ('u1','Ana','ana','Ana','$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA','researcher','disabled','t','t')",
            [],
        )
        .unwrap();
        let users = local_accounts(&id).unwrap();
        assert_eq!(users, vec![serde_json::json!({ "username": "Ana", "displayName": "Ana", "role": "researcher", "passwordHash": "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA", "active": false })]);
        let body = import_body(vec![("materials".into(), vec![serde_json::json!({ "code": "M-1" })]), ("suppliers".into(), vec![])], users, "dev_1", true);
        assert_eq!(body["records"], serde_json::json!([{ "collection": "materials", "body": { "code": "M-1" } }]));
        assert_eq!((body["dryRun"].as_bool(), body["sourceDevice"].as_str()), (Some(true), Some("dev_1")));
    }

    /// ECO-02.010 acceptance, one workstation per run. Its outbox lives in `FORMULAB_ACCEPT_DIR`, so the
    /// same workstation can be "switched off" between phases. Run on each real workstation (or twice on
    /// one computer with two directories and device ids):
    /// `FORMULAB_ACCEPT_URL`, `FORMULAB_ACCEPT_TOKEN`, `FORMULAB_ACCEPT_DEVICE`, `FORMULAB_ACCEPT_DIR`,
    /// `FORMULAB_ACCEPT_PHASE` = job:<kind>:<input json> | record:<collection>:<key>:<base>:<body json> | flush | status,
    /// then `cargo test --lib acceptance_workstation -- --ignored --nocapture`. Prints one `ACCEPT {json}` line.
    #[test]
    #[ignore]
    fn acceptance_workstation() {
        let var = |k: &str| std::env::var(k).unwrap_or_else(|_| panic!("{k}"));
        let (url, token, device, dir, phase) = (var("FORMULAB_ACCEPT_URL"), var("FORMULAB_ACCEPT_TOKEN"), var("FORMULAB_ACCEPT_DEVICE"), var("FORMULAB_ACCEPT_DIR"), var("FORMULAB_ACCEPT_PHASE"));
        let conn = open_client_db(&std::path::Path::new(&dir).join("client.db")).unwrap();
        let s = Session { base_url: &url, token: Some(&token), device_id: &device, client_version: "formulab/acceptance" };
        let owner = device.as_str();
        if let Some(rest) = phase.strip_prefix("job:") {
            let (kind, input) = rest.split_once(':').unwrap();
            enqueue_job(&conn, owner, kind, &serde_json::from_str(input).unwrap(), now_secs()).unwrap();
        } else if let Some(rest) = phase.strip_prefix("record:") {
            let mut parts = rest.splitn(4, ':');
            let (collection, key, base, body) = (parts.next().unwrap(), parts.next().unwrap(), parts.next().unwrap(), parts.next().unwrap());
            enqueue_record(&conn, owner, collection, key, &serde_json::from_str(body).unwrap(), base.parse().unwrap(), now_secs()).unwrap();
        }
        let report = if phase == "status" { FlushReport::default() } else { flush(&conn, &s, owner, now_secs(), true).unwrap() };
        println!("ACCEPT {}", serde_json::json!({ "report": report, "outbox": list_outbox(&conn).unwrap() }));
    }

    #[test]
    fn erp_data_is_read_through_the_encrypted_cache_when_offline() {
        let (_dir, conn) = temp_db();
        let key = [9u8; 32];
        let (url, seen) = mock(vec![(200, r#"[{"recordId":"r1","data":{"code":"RM-SLES-70"}}]"#)]);
        let fresh = read_through(&conn, &session(&url), &key, "/v1/erp/material", "erp:material", 50).unwrap().unwrap();
        assert_eq!((fresh.source.as_str(), fresh.records[0]["data"]["code"].as_str()), ("server", Some("RM-SLES-70")));
        assert!(seen.lock().unwrap()[0].starts_with("GET /v1/erp/material "));
        // Server unreachable: the copy from time 50, labelled as cached.
        let offline = Session { base_url: "http://127.0.0.1:9", ..session("") };
        let cached = read_through(&conn, &offline, &key, "/v1/erp/material", "erp:material", 99).unwrap().unwrap();
        assert_eq!((cached.source.as_str(), cached.fetched_at), ("cache", 50));
        assert!(read_through(&conn, &offline, &key, "/v1/erp/supplier", "erp:supplier", 99).unwrap_err().contains("nothing cached"));
        let (url, _) = mock(vec![(401, "")]);
        assert!(read_through(&conn, &session(&url), &key, "/v1/erp/material", "erp:material", 99).unwrap().is_none());
    }

    /// Joint check of company sign-in against a running server configured with an IdP
    /// (`FORMULAB_JOINT_URL`); the IdP's authorize step must answer without a person (a mock IdP does).
    #[test]
    #[ignore]
    fn joint_company_sign_in() {
        let url = std::env::var("FORMULAB_JOINT_URL").expect("FORMULAB_JOINT_URL");
        let anon = Session { base_url: &url, token: None, device_id: "dev_joint", client_version: "formulab/joint" };
        let Outcome::Accepted(v) = send(&anon, reqwest::Method::GET, "/v1/auth/oidc", None, None) else { panic!("oidc info") };
        let info: OidcInfo = serde_json::from_value(v).unwrap();
        // The "browser" follows the IdP's redirect to FormuLab's loopback address.
        let browser = |u: &str| {
            let u = u.to_string();
            std::thread::spawn(move || {
                let _ = reqwest::blocking::get(u);
            });
            Ok(())
        };
        let tokens = pkce_sign_in(&info, &browser, Duration::from_secs(30)).unwrap();
        let me = |t: &str| send(&Session { base_url: &url, token: Some(t), device_id: "dev_joint", client_version: "formulab/joint" }, reqwest::Method::GET, "/v1/me", None, None);
        let Outcome::Accepted(user) = me(&tokens.access_token) else { panic!("me") };
        println!("JOINT signed in as {} ({}) subject {}", user["username"], user["role"], user["idpSubject"]);
        let refreshed = token_request(&info.token_endpoint, &[("grant_type", "refresh_token"), ("refresh_token", tokens.refresh_token.as_deref().unwrap()), ("client_id", &info.client_id)]).unwrap();
        assert!(matches!(me(&refreshed.access_token), Outcome::Accepted(_)));
        assert_eq!(me("not-a-token"), Outcome::SignInRequired);
    }

    /// ECO-03.011 workstation against the ERP gate stack: company sign-in (PKCE, loopback redirect) as
    /// one person, the ERP sync status, and optionally an ERP command through this workstation's outbox.
    /// `FORMULAB_REH_URL`, `FORMULAB_REH_HINT` (the account the "browser" picks at the IdP),
    /// `FORMULAB_REH_DEVICE`, `FORMULAB_REH_DIR`, `FORMULAB_REH_COMMAND` (optional ERP command json), then
    /// `cargo test --lib rehearsal_workstation -- --ignored --nocapture`. Prints one `REHEARSAL {json}` line.
    /// `FORMULAB_REH_BROWSER` (optional, whitespace-separated command) replaces the "browser" for an IdP
    /// with a real login form; it is run with the authorization URL appended and must follow the redirect.
    #[test]
    #[ignore]
    fn rehearsal_workstation() {
        let var = |k: &str| std::env::var(k).unwrap_or_else(|_| panic!("{k}"));
        let (url, hint, device, dir) = (var("FORMULAB_REH_URL"), var("FORMULAB_REH_HINT"), var("FORMULAB_REH_DEVICE"), var("FORMULAB_REH_DIR"));
        let anon = Session { base_url: &url, token: None, device_id: &device, client_version: "formulab/rehearsal" };
        let Outcome::Accepted(v) = send(&anon, reqwest::Method::GET, "/v1/auth/oidc", None, None) else { panic!("oidc info") };
        let info: OidcInfo = serde_json::from_value(v).unwrap();
        let external = std::env::var("FORMULAB_REH_BROWSER").ok();
        let browser = move |u: &str| {
            let u = format!("{u}&login_hint={hint}");
            let external = external.clone();
            std::thread::spawn(move || match external {
                Some(cmd) => {
                    let mut parts = cmd.split_whitespace();
                    let _ = std::process::Command::new(parts.next().unwrap()).args(parts).arg(&u).status();
                }
                None => {
                    let _ = reqwest::blocking::get(u);
                }
            });
            Ok(())
        };
        let tokens = pkce_sign_in(&info, &browser, Duration::from_secs(90)).unwrap();
        let s = Session { base_url: &url, token: Some(&tokens.access_token), device_id: &device, client_version: "formulab/rehearsal" };
        let Outcome::Accepted(user) = send(&s, reqwest::Method::GET, "/v1/me", None, None) else { panic!("me") };
        let conn = open_client_db(&std::path::Path::new(&dir).join("client.db")).unwrap();
        let erp = read_through(&conn, &s, &[7u8; 32], "/v1/erp/status", "erp:status", now_secs()).unwrap().unwrap();
        let mut report = FlushReport::default();
        if let Ok(cmd) = std::env::var("FORMULAB_REH_COMMAND") {
            enqueue_erp_command(&conn, &device, &serde_json::from_str(&cmd).unwrap(), now_secs()).unwrap();
            report = flush(&conn, &s, &device, now_secs(), true).unwrap();
        }
        println!("REHEARSAL {}", serde_json::json!({ "user": user, "erpStatus": erp.records, "report": report, "outbox": list_outbox(&conn).unwrap() }));
    }

    #[test]
    fn only_a_fresh_server_status_changes_which_collections_the_erp_replaces() {
        let (_dir, conn) = temp_db();
        let fresh = CollectionRead { records: serde_json::json!({ "configured": true, "verifiedReplacements": ["suppliers", "material_prices"] }), source: "server".into(), fetched_at: 1 };
        remember_replacements(&conn, &fresh).unwrap();
        assert_eq!(get_cfg(&conn, "erp_replaced").unwrap().as_deref(), Some(r#"["suppliers","material_prices"]"#));
        // An offline copy does not change it; a fresh empty answer clears it.
        let cached = CollectionRead { records: serde_json::json!({ "verifiedReplacements": [] }), source: "cache".into(), fetched_at: 2 };
        remember_replacements(&conn, &cached).unwrap();
        assert_eq!(get_cfg(&conn, "erp_replaced").unwrap().as_deref(), Some(r#"["suppliers","material_prices"]"#));
        let cleared = CollectionRead { records: serde_json::json!({ "verifiedReplacements": [] }), source: "server".into(), fetched_at: 3 };
        remember_replacements(&conn, &cleared).unwrap();
        assert_eq!(get_cfg(&conn, "erp_replaced").unwrap().as_deref(), Some("[]"));
    }

    #[test]
    fn base64url_and_pkce_follow_rfc_7636() {
        // RFC 7636 appendix B.
        use sha2::Digest;
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(b64url(&sha2::Sha256::digest(verifier.as_bytes())), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        assert_eq!(b64url_decode(&b64url(b"any carnal pleas")).unwrap(), b"any carnal pleas");
        let (v, c) = pkce_pair().unwrap();
        assert!(v.len() >= 43 && c.len() == 43);
    }

    #[test]
    fn company_sign_in_takes_the_code_from_the_loopback_redirect_and_proves_the_verifier() {
        use sha2::Digest;
        let (token_url, seen) = mock(vec![(200, r#"{"access_token":"at-1","refresh_token":"rt-1","token_type":"Bearer"}"#)]);
        let info = OidcInfo { client_id: "formulab-desktop".into(), audience: "formulab-server".into(), scopes: "openid offline_access".into(), authorization_endpoint: "https://idp.example/authorize".into(), token_endpoint: format!("{token_url}/token") };
        let captured = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
        let keep = captured.clone();
        // The "browser": the IdP sends it back to FormuLab's loopback address with a code and the state.
        let browser = move |u: &str| {
            *keep.lock().unwrap() = u.to_string();
            let url = reqwest::Url::parse(u).unwrap();
            let q: std::collections::HashMap<String, String> = url.query_pairs().into_owned().collect();
            let back = format!("{}?code=the-code&state={}", q["redirect_uri"], q["state"]);
            std::thread::spawn(move || {
                let _ = reqwest::blocking::get(format!("{}/favicon.ico", back.split("/callback").next().unwrap()));
                let _ = reqwest::blocking::get(back);
            });
            Ok(())
        };
        let tokens = pkce_sign_in(&info, &browser, Duration::from_secs(20)).unwrap();
        assert_eq!((tokens.access_token.as_str(), tokens.refresh_token.as_deref()), ("at-1", Some("rt-1")));
        let auth = reqwest::Url::parse(&captured.lock().unwrap()).unwrap();
        let q: std::collections::HashMap<String, String> = auth.query_pairs().into_owned().collect();
        assert_eq!((q["response_type"].as_str(), q["code_challenge_method"].as_str(), q["client_id"].as_str()), ("code", "S256", "formulab-desktop"));
        assert!(q["redirect_uri"].starts_with("http://127.0.0.1:"));
        let form = seen.lock().unwrap()[0].clone();
        let verifier = form.split('&').find_map(|kv| kv.strip_prefix("code_verifier=")).unwrap().split_whitespace().next().unwrap().to_string();
        assert_eq!(b64url(&sha2::Sha256::digest(verifier.as_bytes())), q["code_challenge"]);
        assert!(form.contains("grant_type=authorization_code") && form.contains("code=the-code"));
    }

    #[test]
    fn company_sign_in_refuses_an_answer_for_another_request() {
        let info = OidcInfo { client_id: "c".into(), audience: "a".into(), scopes: "openid".into(), authorization_endpoint: "https://idp.example/authorize".into(), token_endpoint: "http://127.0.0.1:9/token".into() };
        let browser = |u: &str| {
            let url = reqwest::Url::parse(u).unwrap();
            let redirect = url.query_pairs().find(|(k, _)| k == "redirect_uri").unwrap().1.to_string();
            std::thread::spawn(move || {
                let _ = reqwest::blocking::get(format!("{redirect}?code=stolen&state=not-ours"));
            });
            Ok(())
        };
        assert!(pkce_sign_in(&info, &browser, Duration::from_secs(20)).unwrap_err().contains("did not match"));
    }

    #[test]
    fn erp_commands_go_through_the_outbox_with_their_key() {
        let (_dir, conn) = temp_db();
        let cmd = serde_json::json!({ "type": "stock.movement", "payload": { "reason": "x" } });
        let item = enqueue_erp_command(&conn, "o", &cmd, 0).unwrap();
        assert!(enqueue_erp_command(&conn, "o", &serde_json::json!({ "type": "stock.movement" }), 0).is_err());
        let (url, seen) = mock(vec![(202, r#"{"id":"c1","state":"pending_approval"}"#)]);
        assert_eq!(flush(&conn, &session(&url), "o", 1, false).unwrap().sent, 1);
        let head = seen.lock().unwrap()[0].clone();
        assert!(head.starts_with("POST /v1/erp/commands HTTP/1.1"));
        assert!(head.to_lowercase().contains(&format!("idempotency-key: {}", item.idempotency_key.to_lowercase())));
        assert_eq!(list_outbox(&conn).unwrap()[0].response.as_ref().unwrap()["state"], "pending_approval");
    }

    #[test]
    fn server_url_must_be_https_except_on_this_computer() {
        assert_eq!(normalize_server_url("https://fl.example.com/").unwrap(), "https://fl.example.com");
        assert_eq!(normalize_server_url("http://127.0.0.1:8787").unwrap(), "http://127.0.0.1:8787");
        assert!(normalize_server_url("http://fl.example.com").is_err());
        assert!(normalize_server_url("https://u:p@fl.example.com").is_err());
        assert!(normalize_server_url("ftp://fl.example.com").is_err());
    }

    #[test]
    fn device_id_is_created_once_and_kept() {
        let (dir, conn) = temp_db();
        let id = device_id(&conn).unwrap();
        assert!(id.starts_with("dev_") && id.len() == 36);
        drop(conn);
        let again = open_client_db(&dir.0.join("client.db")).unwrap();
        assert_eq!(device_id(&again).unwrap(), id);
    }

    #[test]
    fn cache_is_encrypted_and_needs_the_key() {
        let (_dir, conn) = temp_db();
        let key = [7u8; 32];
        let records = serde_json::json!([{ "code": "SECRET-MATERIAL" }]);
        cache_put(&conn, &key, "materials", &records, 100).unwrap();
        let ct: Vec<u8> = conn.query_row("SELECT ciphertext FROM cache", [], |r| r.get(0)).unwrap();
        assert!(!String::from_utf8_lossy(&ct).contains("SECRET-MATERIAL"));
        assert_eq!(cache_get(&conn, &key, "materials").unwrap(), Some((records, 100)));
        assert!(cache_get(&conn, &[8u8; 32], "materials").is_err());
        assert_eq!(cache_get(&conn, &key, "suppliers").unwrap(), None);
    }

    #[test]
    fn responses_are_classified_for_safe_retry() {
        assert!(matches!(classify(202, r#"{"id":"j"}"#), Outcome::Accepted(_)));
        assert_eq!(classify(401, ""), Outcome::SignInRequired);
        assert!(matches!(classify(503, ""), Outcome::Retry(_)));
        assert!(matches!(classify(429, ""), Outcome::Retry(_)));
        assert_eq!(
            classify(400, r#"{"error":{"message":"bad","issues":["materials: empty"]}}"#),
            Outcome::Rejected("bad materials: empty".into())
        );
        assert_eq!(backoff_secs(1), 5);
        assert_eq!(backoff_secs(2), 10);
        assert_eq!(backoff_secs(30), MAX_BACKOFF_SECS);
    }

    #[test]
    fn outbox_survives_restart_and_replays_with_the_same_key() {
        let (dir, conn) = temp_db();
        let item = enqueue_job(&conn, "owner-a", "optimize.advanced", &serde_json::json!({ "x": 1 }), 1000).unwrap();
        drop(conn);
        let conn = open_client_db(&dir.0.join("client.db")).unwrap();

        // 1st round: server down (503) → kept, backed off, order preserved.
        let (url, _) = mock(vec![(503, "")]);
        let r = flush(&conn, &session(&url), "owner-a", 1000, false).unwrap();
        assert_eq!(r, FlushReport { retrying: 1, ..Default::default() });
        let after = &list_outbox(&conn).unwrap()[0];
        assert_eq!((after.state.as_str(), after.attempts, after.next_attempt_at), ("pending", 1, 1005));
        // Not due yet: nothing is sent.
        assert_eq!(flush(&conn, &session(&url), "owner-a", 1001, false).unwrap(), FlushReport::default());
        // "Send now" while the server is still down: tried at once, backed off from the real time.
        let (url, _) = mock(vec![(503, "")]);
        assert_eq!(flush(&conn, &session(&url), "owner-a", 1001, true).unwrap().retrying, 1);
        let after = &list_outbox(&conn).unwrap()[0];
        assert_eq!((after.attempts, after.next_attempt_at), (2, 1011));

        // 2nd round: accepted; the same idempotency key and the client headers were sent.
        let (url, seen) = mock(vec![(202, r#"{"id":"job-1","state":"queued"}"#)]);
        let r = flush(&conn, &session(&url), "owner-a", 2000, false).unwrap();
        assert_eq!(r.sent, 1);
        let head = seen.lock().unwrap()[0].to_lowercase();
        assert!(head.contains(&format!("idempotency-key: {}", item.idempotency_key.to_lowercase())));
        assert!(head.contains("x-device-id: dev_1") && head.contains("x-client-version: formulab/9.9.9"));
        assert!(head.contains("authorization: bearer tok"));
        let sent = &list_outbox(&conn).unwrap()[0];
        assert_eq!(sent.state, "sent");
        assert_eq!(sent.response.as_ref().unwrap()["id"], "job-1");
    }

    #[test]
    fn sign_in_expiry_keeps_items_and_refusals_are_kept_with_the_reason() {
        let (_dir, conn) = temp_db();
        enqueue_job(&conn, "owner-a", "optimize.advanced", &serde_json::json!({}), 0).unwrap();
        enqueue_job(&conn, "owner-a", "optimize.advanced", &serde_json::json!({ "ok": true }), 0).unwrap();
        enqueue_job(&conn, "owner-b", "optimize.advanced", &serde_json::json!({}), 0).unwrap();

        let (url, _) = mock(vec![(401, "")]);
        let r = flush(&conn, &session(&url), "owner-a", 10, false).unwrap();
        assert!(r.sign_in_required);
        assert!(list_outbox(&conn).unwrap().iter().all(|i| i.state == "pending" && i.attempts == 0));

        let (url, seen) = mock(vec![(400, r#"{"error":{"message":"The job input does not match its contract."}}"#), (202, r#"{"id":"j2"}"#)]);
        let r = flush(&conn, &session(&url), "owner-a", 10, false).unwrap();
        assert_eq!((r.rejected, r.sent), (1, 1));
        assert_eq!(seen.lock().unwrap().len(), 2, "owner-b's item is never sent under owner-a's sign-in");
        let items = list_outbox(&conn).unwrap();
        assert_eq!(items.iter().find(|i| i.owner == "owner-b").unwrap().state, "pending");
        let refused = items.iter().find(|i| i.state == "rejected").unwrap();
        assert_eq!(refused.last_error.as_deref(), Some("The job input does not match its contract."));
    }
}

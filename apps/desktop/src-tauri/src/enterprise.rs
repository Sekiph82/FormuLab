//! ECO-03.010 — machine-wide enterprise settings, placed by IT next to a silent install (for example with
//! `msiexec /i FormuLab.msi /qn` and a deployment tool):
//!   Windows `%ProgramData%\FormuLab\enterprise.json`, macOS `/Library/Application Support/FormuLab/enterprise.json`,
//!   Linux `/etc/formulab/enterprise.json`.
//! `{ "serverUrl": "https://formulab.example.com", "lockServerUrl": true, "updateSource": "server" }`
//! - `serverUrl` presets the company FormuLab Server; `lockServerUrl` keeps people from pointing the
//!   desktop elsewhere.
//! - `updateSource`: `server` (updates from the company server; works where GitHub is blocked), `github`
//!   (the public releases), or `off` (IT distributes updates).
//! A malformed file is reported, never silently ignored.
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EnterpriseConfig {
    pub server_url: Option<String>,
    #[serde(default)]
    pub lock_server_url: bool,
    pub update_source: Option<String>,
}

pub(crate) fn parse_enterprise(text: &str) -> Result<EnterpriseConfig, String> {
    let mut cfg: EnterpriseConfig = serde_json::from_str(text).map_err(|e| format!("enterprise.json is not valid: {e}"))?;
    if let Some(url) = &cfg.server_url {
        cfg.server_url = Some(crate::server_client::normalize_server_url(url).map_err(|e| format!("enterprise.json serverUrl: {e}"))?);
    }
    if cfg.lock_server_url && cfg.server_url.is_none() {
        return Err("enterprise.json: lockServerUrl needs serverUrl".into());
    }
    match cfg.update_source.as_deref() {
        None | Some("server") | Some("github") | Some("off") => {}
        Some(other) => return Err(format!("enterprise.json updateSource must be server, github or off, not {other}")),
    }
    if cfg.update_source.as_deref() == Some("server") && cfg.server_url.is_none() {
        return Err("enterprise.json: updateSource server needs serverUrl".into());
    }
    Ok(cfg)
}

pub(crate) fn enterprise_path() -> PathBuf {
    if cfg!(target_os = "windows") {
        PathBuf::from(std::env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".into())).join("FormuLab").join("enterprise.json")
    } else if cfg!(target_os = "macos") {
        PathBuf::from("/Library/Application Support/FormuLab/enterprise.json")
    } else {
        PathBuf::from("/etc/formulab/enterprise.json")
    }
}

/// `Ok(None)` when no enterprise settings are installed.
pub(crate) fn load() -> Result<Option<EnterpriseConfig>, String> {
    let path = enterprise_path();
    match std::fs::read_to_string(&path) {
        Ok(text) => parse_enterprise(&text).map(Some),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{} could not be read: {e}", path.display())),
    }
}

#[tauri::command]
pub fn enterprise_config() -> Result<Option<EnterpriseConfig>, String> {
    load()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enterprise_settings_are_validated() {
        let ok = parse_enterprise(r#"{"serverUrl":"https://fl.example.com/","lockServerUrl":true,"updateSource":"server"}"#).unwrap();
        assert_eq!(ok, EnterpriseConfig { server_url: Some("https://fl.example.com".into()), lock_server_url: true, update_source: Some("server".into()) });
        assert!(parse_enterprise(r#"{"serverUrl":"http://fl.example.com"}"#).is_err());
        assert!(parse_enterprise(r#"{"lockServerUrl":true}"#).is_err());
        assert!(parse_enterprise(r#"{"updateSource":"server"}"#).is_err());
        assert!(parse_enterprise(r#"{"updateSource":"ftp"}"#).is_err());
        assert!(parse_enterprise(r#"{"serverUrl":"https://fl.example.com","typo":1}"#).is_err());
        assert_eq!(parse_enterprise("{}").unwrap(), EnterpriseConfig::default());
    }
}

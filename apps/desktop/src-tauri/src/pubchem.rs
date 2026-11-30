//! ECO-01.010 — optional, read-only PubChem lookup of a CAS number.
//!
//! Started only by a person pressing the lookup button. Sends nothing but a check-digit-valid CAS
//! number to the public PubChem PUG REST service; the answer is shown as unverified reference
//! information and is never written into a material record.

use std::time::Duration;

const PUBCHEM_HOST: &str = "pubchem.ncbi.nlm.nih.gov";
const MAX_RESPONSE_BYTES: usize = 512 * 1024;
const MAX_RESULTS: usize = 5;

#[derive(Debug, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PubchemCompound {
    pub cid: u64,
    pub title: Option<String>,
    pub iupac_name: Option<String>,
    pub molecular_formula: Option<String>,
    pub url: String,
}

/// Same rule as `normalizeCasIdentifier` in packages/shared: digits-digits-check, weighted mod 10.
pub(crate) fn valid_cas(cas: &str) -> bool {
    let parts: Vec<&str> = cas.split('-').collect();
    if parts.len() != 3
        || !(2..=7).contains(&parts[0].len())
        || parts[1].len() != 2
        || parts[2].len() != 1
        || !parts.iter().all(|p| p.bytes().all(|b| b.is_ascii_digit()))
    {
        return false;
    }
    let body: Vec<u32> = format!("{}{}", parts[0], parts[1]).bytes().map(|b| (b - b'0') as u32).collect();
    let sum: u32 = body.iter().rev().enumerate().map(|(i, d)| d * (i as u32 + 1)).sum();
    sum % 10 == (parts[2].as_bytes()[0] - b'0') as u32
}

fn parse_properties(body: &str) -> Result<Vec<PubchemCompound>, String> {
    let json: serde_json::Value = serde_json::from_str(body).map_err(|_| "PubChem returned an unreadable answer".to_string())?;
    let rows = json["PropertyTable"]["Properties"].as_array().cloned().unwrap_or_default();
    Ok(rows
        .iter()
        .filter_map(|row| {
            let cid = row["CID"].as_u64()?;
            let text = |k: &str| row[k].as_str().map(str::to_string);
            Some(PubchemCompound {
                cid,
                title: text("Title"),
                iupac_name: text("IUPACName"),
                molecular_formula: text("MolecularFormula"),
                url: format!("https://{PUBCHEM_HOST}/compound/{cid}"),
            })
        })
        .take(MAX_RESULTS)
        .collect())
}

#[tauri::command]
pub async fn pubchem_lookup_cas(app: tauri::AppHandle, token: String, cas: String) -> Result<Vec<PubchemCompound>, String> {
    crate::authz::current_actor_app(&app, &token)?;
    let cas = cas.trim().to_string();
    if !valid_cas(&cas) {
        return Err("Only a CAS number with a valid check digit can be looked up.".into());
    }
    let url = format!("https://{PUBCHEM_HOST}/rest/pug/compound/name/{cas}/property/Title,IUPACName,MolecularFormula/JSON");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("FormuLab")
        .build()
        .map_err(|e| e.to_string())?;
    let response = client.get(&url).send().await.map_err(|_| "PubChem could not be reached.".to_string())?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(Vec::new());
    }
    if !response.status().is_success() {
        return Err(format!("PubChem answered {}.", response.status().as_u16()));
    }
    let bytes = response.bytes().await.map_err(|_| "PubChem answer was interrupted.".to_string())?;
    if bytes.len() > MAX_RESPONSE_BYTES {
        return Err("PubChem answer was unexpectedly large.".into());
    }
    parse_properties(&String::from_utf8_lossy(&bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cas_check_digit_matches_the_shared_rule() {
        assert!(valid_cas("7732-18-5"));
        assert!(valid_cas("64-17-5"));
        assert!(!valid_cas("7732-18-4"));
        assert!(!valid_cas("7732185"));
        assert!(!valid_cas("7732-18-5/../x"));
        assert!(!valid_cas("12345678-12-3"));
    }

    #[test]
    fn properties_are_parsed_and_capped() {
        let body = r#"{"PropertyTable":{"Properties":[
            {"CID":962,"MolecularFormula":"H2O","IUPACName":"oxidane","Title":"Water"},
            {"CID":1,"Title":"a"},{"CID":2},{"CID":3},{"CID":4},{"CID":5},{"Title":"no cid"}]}}"#;
        let rows = parse_properties(body).unwrap();
        assert_eq!(rows.len(), MAX_RESULTS);
        assert_eq!(rows[0], PubchemCompound {
            cid: 962,
            title: Some("Water".into()),
            iupac_name: Some("oxidane".into()),
            molecular_formula: Some("H2O".into()),
            url: "https://pubchem.ncbi.nlm.nih.gov/compound/962".into(),
        });
        assert!(parse_properties("{}").unwrap().is_empty());
        assert!(parse_properties("not json").is_err());
    }
}

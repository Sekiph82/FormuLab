//! ECO-01.014 — patent search through the public Europe PMC REST service (patent source `PAT`).
//!
//! Started only by a person pressing Search in a dossier. Sends only the typed search text to
//! Europe PMC; no account, key or scraping. Results are returned for the person to add as
//! unverified `patent_reference` evidence; nothing is stored here and no legal conclusion is drawn.

use std::time::Duration;

const HOST: &str = "www.ebi.ac.uk";
const MAX_QUERY_CHARS: usize = 200;
const MAX_RESPONSE_BYTES: usize = 1024 * 1024;
const PAGE_SIZE: &str = "25";

#[derive(Debug, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PatentHit {
    pub id: String,
    pub title: String,
    pub inventors: Option<String>,
    pub publication_date: Option<String>,
    pub url: String,
}

pub(crate) fn clean_query(query: &str) -> Result<String, String> {
    let q: String = query.chars().filter(|c| !c.is_control()).collect::<String>().trim().to_string();
    if q.is_empty() {
        return Err("Type something to search for.".into());
    }
    if q.chars().count() > MAX_QUERY_CHARS {
        return Err(format!("A patent search is limited to {MAX_QUERY_CHARS} characters."));
    }
    Ok(q)
}

pub(crate) fn parse_hits(body: &str) -> Result<Vec<PatentHit>, String> {
    let json: serde_json::Value = serde_json::from_str(body).map_err(|_| "Europe PMC returned an unreadable answer".to_string())?;
    let rows = json["resultList"]["result"].as_array().cloned().unwrap_or_default();
    Ok(rows
        .iter()
        .filter(|r| r["source"] == "PAT")
        .filter_map(|r| {
            let id = r["id"].as_str()?.trim().to_string();
            if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
                return None;
            }
            let text = |k: &str| r[k].as_str().map(|s| s.trim().trim_end_matches('.').to_string()).filter(|s| !s.is_empty());
            Some(PatentHit {
                url: format!("https://europepmc.org/article/PAT/{id}"),
                title: text("title").unwrap_or_else(|| id.clone()),
                inventors: text("authorString"),
                publication_date: text("firstPublicationDate"),
                id,
            })
        })
        .collect())
}

#[tauri::command]
pub async fn europepmc_patent_search(app: tauri::AppHandle, token: String, query: String) -> Result<Vec<PatentHit>, String> {
    crate::authz::current_actor_app(&app, &token)?;
    let q = clean_query(&query)?;
    let mut url = reqwest::Url::parse(&format!("https://{HOST}/europepmc/webservices/rest/search")).map_err(|e| e.to_string())?;
    url.query_pairs_mut()
        .append_pair("query", &format!("SRC:PAT AND ({q})"))
        .append_pair("format", "json")
        .append_pair("resultType", "lite")
        .append_pair("pageSize", PAGE_SIZE);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("FormuLab")
        .build()
        .map_err(|e| e.to_string())?;
    let response = client.get(url).send().await.map_err(|_| "Europe PMC could not be reached.".to_string())?;
    if !response.status().is_success() {
        return Err(format!("Europe PMC answered {}.", response.status().as_u16()));
    }
    let bytes = response.bytes().await.map_err(|_| "Europe PMC answer was interrupted.".to_string())?;
    if bytes.len() > MAX_RESPONSE_BYTES {
        return Err("Europe PMC answer was unexpectedly large.".into());
    }
    parse_hits(&String::from_utf8_lossy(&bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queries_are_trimmed_bounded_and_never_empty() {
        assert_eq!(clean_query("  shampoo\n").unwrap(), "shampoo");
        assert!(clean_query("   ").is_err());
        assert!(clean_query(&"x".repeat(201)).is_err());
    }

    #[test]
    fn only_patent_rows_with_safe_ids_are_returned() {
        let body = r#"{"resultList":{"result":[
            {"id":"WO2011117023","source":"PAT","title":"SHAMPOO CONTAINING A DENDRITIC MACROMOLECULE","authorString":"MURRAY ANDREW MALCOLM, PHAM THUY-ANH.","firstPublicationDate":"2011-02-14"},
            {"id":"12345","source":"MED","title":"A paper"},
            {"id":"../evil","source":"PAT","title":"x"},
            {"id":"KR20090099163","source":"PAT"}]}}"#;
        let hits = parse_hits(body).unwrap();
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0], PatentHit {
            id: "WO2011117023".into(),
            title: "SHAMPOO CONTAINING A DENDRITIC MACROMOLECULE".into(),
            inventors: Some("MURRAY ANDREW MALCOLM, PHAM THUY-ANH".into()),
            publication_date: Some("2011-02-14".into()),
            url: "https://europepmc.org/article/PAT/WO2011117023".into(),
        });
        assert_eq!(hits[1].title, "KR20090099163");
        assert!(parse_hits("nope").is_err());
    }
}

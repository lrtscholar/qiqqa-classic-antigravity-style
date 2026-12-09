//! Open scholarly HTTP fetching: host allow-list, per-hop redirect checks and DOI/arXiv enrichment.

use super::*;

fn scholarly_http_agent() -> ureq::Agent {
    let cfg = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(12)))
        .tls_config(crate::native_tls())
        .user_agent(concat!("FolioStudio/", env!("CARGO_PKG_VERSION")))
        .build();
    cfg.into()
}

/// Fetches JSON from a scholarly HTTP endpoint with clean timeout and User-Agent header.
pub fn fetch_json_url(url: &str) -> Result<serde_json::Value> {
    let agent = scholarly_http_agent();
    let body = agent
        .get(url)
        .call()
        .map_err(|e| CitationError::Http(e.to_string()))?
        .body_mut()
        .read_to_string()
        .map_err(|e| CitationError::Http(e.to_string()))?;
    Ok(serde_json::from_str(&body)?)
}

/// Fetches raw UTF-8 text (e.g., Atom XML / BibTeX) from a scholarly HTTP endpoint.
pub fn fetch_text_url(url: &str) -> Result<String> {
    let agent = scholarly_http_agent();
    agent
        .get(url)
        .call()
        .map_err(|e| CitationError::Http(e.to_string()))?
        .body_mut()
        .read_to_string()
        .map_err(|e| CitationError::Http(e.to_string()))
}

/// Open scholarly APIs the desktop shell may proxy for v1.1.0 multi-source discovery. Requests to
/// any other host are refused so the webview can never turn this into a general-purpose fetcher.
pub const OPEN_SCHOLARLY_HOSTS: &[&str] = &[
    "api.openalex.org",
    "api.semanticscholar.org",
    "export.arxiv.org",
    "eutils.ncbi.nlm.nih.gov",
    "api.unpaywall.org",
    "doi.org",
    "api.crossref.org",
    // ISBN lookups (Open Library Books API).
    "openlibrary.org",
];

/// True when `url` is an `https://` URL on one of [`OPEN_SCHOLARLY_HOSTS`] (no credentials/ports).
pub fn is_allowed_open_scholarly_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') || authority.contains(':') {
        return false;
    }
    OPEN_SCHOLARLY_HOSTS
        .iter()
        .any(|h| authority.eq_ignore_ascii_case(h))
}

/// Fetches text from an allow-listed open scholarly API (optional `Accept` header for DOI CSL-JSON).
pub fn fetch_open_scholarly_text(url: &str, accept: Option<&str>) -> Result<String> {
    if !is_allowed_open_scholarly_url(url) {
        return Err(CitationError::Http(format!(
            "refused: {url} is not an allow-listed open scholarly API"
        )));
    }
    // Redirects are followed by hand so every hop is checked: a DOI's registrant chooses
    // where doi.org points, and that must not reach other hosts or the local network.
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(12)))
        .tls_config(crate::native_tls())
        .user_agent(concat!("FolioStudio/", env!("CARGO_PKG_VERSION")))
        .max_redirects(0)
        .build()
        .into();
    let mut current = url.to_string();
    for _ in 0..=OPEN_SCHOLARLY_MAX_REDIRECTS {
        let mut req = agent.get(&current);
        if let Some(a) = accept {
            req = req.header("Accept", a);
        }
        let mut resp = req.call().map_err(|e| CitationError::Http(e.to_string()))?;
        if resp.status().is_redirection() {
            let location = resp
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            current = next_open_scholarly_hop(&current, location)?;
            continue;
        }
        return resp
            .body_mut()
            .read_to_string()
            .map_err(|e| CitationError::Http(e.to_string()));
    }
    Err(CitationError::Http(format!(
        "refused: {url} redirected more than {OPEN_SCHOLARLY_MAX_REDIRECTS} times"
    )))
}

/// Most redirects the open scholarly proxy follows for one request.
pub const OPEN_SCHOLARLY_MAX_REDIRECTS: usize = 5;

/// Hosts that doi.org content negotiation (an `Accept: application/vnd.citationstyles...`
/// request) redirects to. The proxy follows redirects to these, never fetches them directly.
pub const DOI_NEGOTIATION_HOSTS: &[&str] = &[
    "data.crossref.org",
    "api.datacite.org",
    "data.datacite.org",
    "data.crosscite.org",
    "data.jalc.org",
    "data.medra.org",
];

/// Resolves a redirect `location` against `current` and checks it: the target must be an
/// `https://` URL on [`OPEN_SCHOLARLY_HOSTS`] or [`DOI_NEGOTIATION_HOSTS`].
pub fn next_open_scholarly_hop(current: &str, location: &str) -> Result<String> {
    let location = location.trim();
    let next = if location.starts_with("https://") || location.starts_with("http://") {
        location.to_string()
    } else if location.starts_with('/') && !location.starts_with("//") {
        let rest = current.strip_prefix("https://").unwrap_or(current);
        let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
        format!("https://{authority}{location}")
    } else {
        return Err(CitationError::Http(format!(
            "refused: unusable redirect to {location:?}"
        )));
    };
    let allowed = is_allowed_open_scholarly_url(&next) || {
        let rest = next.strip_prefix("https://").unwrap_or("");
        let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
        !authority.contains(['@', ':'])
            && DOI_NEGOTIATION_HOSTS
                .iter()
                .any(|h| authority.eq_ignore_ascii_case(h))
    };
    if !allowed {
        return Err(CitationError::Http(format!(
            "refused: redirect to {next} leaves the open scholarly APIs"
        )));
    }
    Ok(next)
}

/// Live Crossref REST lookup by DOI returning normalized metadata + cited reference DOIs.
pub fn fetch_crossref_by_doi(doi: &str) -> Result<(ScholarlyReference, Vec<String>)> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!("https://api.crossref.org/works/{clean}"))?;
    Ok(parse_crossref_work_json(&val))
}

/// Live OpenAlex REST lookup by DOI returning normalized metadata + referenced work IDs.
pub fn fetch_openalex_by_doi(doi: &str) -> Result<(ScholarlyReference, Vec<String>)> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!(
        "https://api.openalex.org/works/https://doi.org/{clean}"
    ))?;
    Ok(parse_openalex_work_json(&val))
}

/// Live Semantic Scholar Graph API lookup returning metadata, backward references, and forward citations.
pub fn fetch_semantic_scholar_by_doi(
    doi: &str,
) -> Result<(ScholarlyReference, Vec<String>, Vec<String>)> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!(
        "https://api.semanticscholar.org/graph/v1/paper/DOI:{clean}?fields=title,authors,year,venue,abstract,externalIds,references.externalIds,citations.externalIds"
    ))?;
    Ok(parse_semantic_scholar_json(&val))
}

/// Live OpenCitations COCI lookup returning `(citing_doi, cited_doi)` edges.
pub fn fetch_opencitations_links(doi: &str) -> Result<Vec<(String, String)>> {
    let clean = doi.trim().trim_start_matches("https://doi.org/");
    let val = fetch_json_url(&format!(
        "https://opencitations.net/index/api/v2/citations/doi:{clean}"
    ))?;
    Ok(parse_opencitations_json(&val))
}

/// Live arXiv Atom API lookup by arXiv identifier (e.g., `2504.10258` or `arXiv:2504.10258`).
pub fn fetch_arxiv_by_id(arxiv_id: &str) -> Result<ScholarlyReference> {
    let clean = arxiv_id
        .trim()
        .trim_start_matches("arXiv:")
        .trim_start_matches("arxiv:");
    let xml = fetch_text_url(&format!(
        "https://export.arxiv.org/api/query?id_list={clean}"
    ))?;
    parse_arxiv_atom_xml(&xml)
        .ok_or_else(|| CitationError::Http(format!("arXiv entry not found for {clean}")))
}

/// Smart live online resolver accepting either a DOI (`10.xxxx/...`) or arXiv ID (`2504.10258`),
/// cascading Crossref → OpenAlex → Semantic Scholar cleanly so references enrich reliably.
pub fn enrich_reference_online(identifier: &str) -> Result<(ScholarlyReference, Vec<String>)> {
    let trimmed = identifier.trim();
    if trimmed.to_lowercase().starts_with("arxiv:")
        || (trimmed.contains('.')
            && !trimmed.contains('/')
            && trimmed.chars().take(4).all(|c| c.is_ascii_digit()))
    {
        let r = fetch_arxiv_by_id(trimmed)?;
        return Ok((r, Vec::new()));
    }
    if let Ok(res) = fetch_crossref_by_doi(trimmed) {
        return Ok(res);
    }
    if let Ok(res) = fetch_openalex_by_doi(trimmed) {
        return Ok(res);
    }
    let (r, refs, _cits) = fetch_semantic_scholar_by_doi(trimmed)?;
    Ok((r, refs))
}

#[cfg(test)]
mod tls_tests {
    #[test]
    fn scholarly_https_uses_the_built_in_tls_provider_and_fails_cleanly() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut c in listener.incoming().flatten() {
                let mut b = [0u8; 1024];
                let _ = c.read(&mut b);
                let _ = c.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
            }
        });
        let r = std::panic::catch_unwind(|| {
            super::scholarly_http_agent()
                .get(format!("https://{addr}/works"))
                .call()
        });
        assert!(r.is_ok(), "https request panicked");
        assert!(r.unwrap().is_err());
    }
}

//! Where users may install CSL styles and locales from, and the narrow downloader for them.

use crate::{CitationError, Result};

/// Hosts (and path prefixes) a user may install style or locale files from.
const CSL_SOURCES: &[(&str, &str)] = &[
    ("www.zotero.org", "/styles/"),
    (
        "raw.githubusercontent.com",
        "/citation-style-language/styles/",
    ),
    (
        "raw.githubusercontent.com",
        "/citation-style-language/locales/",
    ),
];

/// Turns what a user typed (a style id such as `apa`, a `http://www.zotero.org/styles/…` style id,
/// or a style repository URL) into the `https` URL to download, or `None` when it is not one of the
/// style or locale sources Folio downloads from.
pub fn normalize_csl_source_url(input: &str) -> Option<String> {
    let s = input.trim();
    if s.is_empty() {
        return None;
    }
    let is_bare_id = s
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '.');
    if is_bare_id {
        return Some(format!(
            "https://www.zotero.org/styles/{}",
            s.trim_end_matches(".csl")
        ));
    }
    let rest = s
        .strip_prefix("https://")
        .or_else(|| s.strip_prefix("http://"))?;
    let url = format!("https://{rest}");
    let url = url
        .strip_prefix("https://zotero.org/")
        .map(|p| format!("https://www.zotero.org/{p}"))
        .unwrap_or(url);
    // GitHub "blob" pages hold HTML; the raw file has the same path without /blob/.
    let url = if let Some(p) = url.strip_prefix("https://github.com/citation-style-language/") {
        let p = p.replacen("/blob/", "/", 1);
        format!("https://raw.githubusercontent.com/citation-style-language/{p}")
    } else {
        url
    };
    let url = url.split(['?', '#']).next().unwrap_or("").to_string();
    is_allowed_csl_source_url(&url).then_some(url)
}

/// True for an `https` URL on one of the style or locale sources (no credentials, ports or `..`).
pub fn is_allowed_csl_source_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let (authority, path) = match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => return false,
    };
    if authority.contains('@') || authority.contains(':') || path.contains("..") {
        return false;
    }
    if path.contains(['?', '#', '\\', '%']) {
        return false;
    }
    CSL_SOURCES.iter().any(|(host, prefix)| {
        authority.eq_ignore_ascii_case(host)
            && path.starts_with(prefix)
            && path.len() > prefix.len()
    })
}

const CSL_MAX_BYTES: u64 = 2 * 1024 * 1024;

/// Downloads a style or locale file the user asked for. Only the sources in
/// [`is_allowed_csl_source_url`] are reached, redirects are followed by hand and checked at
/// every hop, and answers over 2 MB are refused.
pub fn fetch_csl_source_text(url: &str) -> Result<String> {
    let Some(mut current) = normalize_csl_source_url(url) else {
        return Err(CitationError::Http(
            "Folio downloads styles only from www.zotero.org/styles and the citation-style-language repositories on GitHub".into(),
        ));
    };
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(20)))
        .tls_config(crate::native_tls())
        .user_agent(concat!("FolioStudio/", env!("CARGO_PKG_VERSION")))
        .max_redirects(0)
        .http_status_as_error(false)
        .build()
        .into();
    for _ in 0..4 {
        let mut resp = agent
            .get(&current)
            .header("Accept", "application/vnd.citationstyles.style+xml, application/xml, text/xml;q=0.9, */*;q=0.5")
            .call()
            .map_err(|e| CitationError::Http(e.to_string()))?;
        let status = resp.status().as_u16();
        if (300..400).contains(&status) {
            let loc = resp
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let next = if loc.starts_with('/') {
                let host_end = current["https://".len()..]
                    .find('/')
                    .map(|i| i + "https://".len())
                    .unwrap_or(current.len());
                format!("{}{loc}", &current[..host_end])
            } else {
                loc
            };
            if !is_allowed_csl_source_url(&next) {
                return Err(CitationError::Http(format!(
                    "refused a redirect to {next}, which is not a style source"
                )));
            }
            current = next;
            continue;
        }
        if status == 404 {
            return Err(CitationError::Http("not found (HTTP 404)".into()));
        }
        if !(200..300).contains(&status) {
            return Err(CitationError::Http(format!("HTTP {status}")));
        }
        return resp
            .body_mut()
            .with_config()
            .limit(CSL_MAX_BYTES)
            .read_to_string()
            .map_err(|e| CitationError::Http(e.to_string()));
    }
    Err(CitationError::Http("too many redirects".into()))
}

/// The style id a dependent style's parent link points to, as a URL to download.
pub fn parent_style_download_url(parent_id: &str) -> Option<String> {
    normalize_csl_source_url(parent_id)
}

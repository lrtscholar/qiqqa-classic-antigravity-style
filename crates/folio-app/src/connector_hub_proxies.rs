//! Library proxies (EZproxy, OpenAthens) the extension learned from pages the user visited:
//! validation of the rules it sends and their file in the app data folder. A child of
//! `connector_hub`.

use super::*;

/// A library proxy (EZproxy or OpenAthens) learned by the extension from pages the user
/// visited, used to open DOI links and full text through the user's library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyRule {
    /// `ezproxy` or `openathens`.
    pub kind: String,
    /// The proxy server, e.g. `ezproxy.univ.edu` or `go.openathens.net`.
    pub proxy_host: String,
    /// EZproxy rewrites hosts with dashes (`www-jstor-org.ezproxy.univ.edu`).
    #[serde(default)]
    pub hyphens: bool,
    /// Prefix that starts a visit through the proxy: the target URL is appended, encoded or
    /// not as the proxy expects (`https://ezproxy.univ.edu/login?url=`).
    #[serde(default)]
    pub login_prefix: String,
    /// Publisher hosts seen through this proxy.
    #[serde(default)]
    pub hosts: Vec<String>,
    #[serde(default)]
    pub learned_at_ms: i64,
    /// The user asked the extension to offer reopening these sites through the proxy.
    #[serde(default)]
    pub auto_redirect: bool,
}

fn valid_host(h: &str) -> bool {
    !h.is_empty()
        && h.len() <= 253
        && h.contains('.')
        && h.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
        && !h.starts_with('.')
        && !h.starts_with('-')
}

fn url_host(url: &str) -> Option<&str> {
    let rest = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))?;
    let end = rest.find(['/', '?', '#', ':']).unwrap_or(rest.len());
    Some(&rest[..end])
}

impl ProxyRule {
    /// Checks and normalises a rule sent by the extension; `None` when it is not usable.
    pub fn validated(v: &Value) -> Option<ProxyRule> {
        let mut r: ProxyRule = serde_json::from_value(v.clone()).ok()?;
        r.kind = r.kind.to_ascii_lowercase();
        r.proxy_host = r.proxy_host.trim().to_ascii_lowercase();
        if !matches!(r.kind.as_str(), "ezproxy" | "openathens") || !valid_host(&r.proxy_host) {
            return None;
        }
        r.login_prefix = r.login_prefix.trim().to_string();
        if !r.login_prefix.is_empty() {
            let host = url_host(&r.login_prefix)?.to_ascii_lowercase();
            let same = host == r.proxy_host || host.ends_with(&format!(".{}", r.proxy_host));
            if r.login_prefix.len() > 500 || !same || r.login_prefix.contains(char::is_whitespace) {
                return None;
            }
        }
        let mut hosts: Vec<String> = Vec::new();
        for h in r.hosts.iter().map(|h| h.trim().to_ascii_lowercase()) {
            if valid_host(&h) && !hosts.contains(&h) && hosts.len() < 500 {
                hosts.push(h);
            }
        }
        r.hosts = hosts;
        Some(r)
    }
}

impl ConnectorHub {
    /// Replaces the proxy rules with the valid ones in `list` and saves them.
    pub fn set_proxies(&mut self, list: &[Value]) -> Result<&[ProxyRule]> {
        let mut rules: Vec<ProxyRule> = Vec::new();
        for r in list.iter().filter_map(ProxyRule::validated) {
            if rules.len() < MAX_PROXY_RULES
                && !rules
                    .iter()
                    .any(|x| x.proxy_host == r.proxy_host && x.kind == r.kind)
            {
                rules.push(r);
            }
        }
        std::fs::create_dir_all(&self.data_dir)?;
        let json = serde_json::to_string_pretty(&rules)
            .map_err(|e| crate::AppError::Io(std::io::Error::other(e.to_string())))?;
        std::fs::write(self.data_dir.join(PROXIES_FILE), json)?;
        self.proxies = rules;
        Ok(&self.proxies)
    }
}

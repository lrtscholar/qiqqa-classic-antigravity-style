//! RSS / Atom feed downloads for Journal Radar, limited to hosts the user approved.
//!
//! The open scholarly proxy ([`crate::fetch_open_scholarly_text`]) has a fixed allow-list. Feeds
//! live on publisher and society sites, so they get their own list: a host is added only when the
//! user confirms it in the app ("Allow Folio Studio to download feeds from journals.example.org?"),
//! and every download, including every redirect hop, must stay on an approved host. Addresses on
//! the local network, IP literals, ports and credentials are always refused. An approved name
//! is also checked where it leads: the HTTP client connects only to the public addresses the
//! name resolves to ([`PublicOnlyResolver`]), so a name that points (or is re-pointed) at a
//! loopback, private or link-local address is refused before any connection.

use super::*;
use ureq::unversioned::resolver::{DefaultResolver, Resolver};
use ureq::unversioned::transport::DefaultConnector;

/// File in the app data folder that holds the approved feed hosts.
pub const FEED_HOSTS_FILE: &str = "feed_hosts.json";
/// Largest feed document downloaded (bytes).
pub const MAX_FEED_BYTES: u64 = 5 * 1024 * 1024;
/// Most redirects followed for one feed.
pub const MAX_FEED_REDIRECTS: usize = 5;
/// Most approved hosts kept.
pub const MAX_FEED_HOSTS: usize = 500;

/// Hosts the user approved for feed downloads (lowercase, sorted, no duplicates).
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct FeedHostAllowList {
    pub hosts: Vec<String>,
}

impl FeedHostAllowList {
    /// Reads the list from `data_dir` (empty when missing or unreadable; bad entries dropped).
    pub fn load(data_dir: &std::path::Path) -> Self {
        let mut list: FeedHostAllowList = std::fs::read_to_string(data_dir.join(FEED_HOSTS_FILE))
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();
        list.hosts.retain(|h| valid_feed_host(h));
        list.normalize();
        list
    }

    /// Writes the list to `data_dir`.
    pub fn save(&self, data_dir: &std::path::Path) -> Result<()> {
        std::fs::create_dir_all(data_dir).map_err(|e| CitationError::Http(e.to_string()))?;
        std::fs::write(
            data_dir.join(FEED_HOSTS_FILE),
            serde_json::to_string_pretty(self)?,
        )
        .map_err(|e| CitationError::Http(e.to_string()))
    }

    fn normalize(&mut self) {
        for h in &mut self.hosts {
            *h = h.to_ascii_lowercase();
        }
        self.hosts.sort();
        self.hosts.dedup();
    }

    /// Adds `host` after checking it. Returns false when it was already listed.
    pub fn approve(&mut self, host: &str) -> Result<bool> {
        let host = host.trim().trim_end_matches('.').to_ascii_lowercase();
        if !valid_feed_host(&host) {
            return Err(CitationError::Http(format!(
                "refused: \"{host}\" is not a public web host name"
            )));
        }
        if self.hosts.contains(&host) {
            return Ok(false);
        }
        if self.hosts.len() >= MAX_FEED_HOSTS {
            return Err(CitationError::Http(
                "refused: remove some approved feed hosts first".into(),
            ));
        }
        self.hosts.push(host);
        self.normalize();
        Ok(true)
    }

    /// Removes `host`. Returns false when it was not listed.
    pub fn remove(&mut self, host: &str) -> bool {
        let host = host.trim().to_ascii_lowercase();
        let before = self.hosts.len();
        self.hosts.retain(|h| *h != host);
        before != self.hosts.len()
    }

    /// True when `host` is approved.
    pub fn allows(&self, host: &str) -> bool {
        let host = host.to_ascii_lowercase();
        self.hosts.contains(&host)
    }
}

/// True for a public DNS name: letters, digits, dots and dashes, at least one dot, no IP
/// literal and no local-network name.
pub fn valid_feed_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    if h.is_empty() || h.len() > 253 || !h.contains('.') || h.starts_with('.') || h.ends_with('.') {
        return false;
    }
    if !h
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
    {
        return false;
    }
    if h.split('.').any(|label| {
        label.is_empty() || label.len() > 63 || label.starts_with('-') || label.ends_with('-')
    }) {
        return false;
    }
    // Every label numeric: an IPv4 literal (or a mangled one); never a feed host.
    if h.split('.').all(|l| l.chars().all(|c| c.is_ascii_digit())) {
        return false;
    }
    let tld = h.rsplit('.').next().unwrap_or("");
    if tld.chars().all(|c| c.is_ascii_digit()) {
        return false;
    }
    const LOCAL_SUFFIXES: &[&str] = &[
        "localhost",
        "local",
        "internal",
        "intranet",
        "lan",
        "home",
        "corp",
        "localdomain",
        "home.arpa",
        "in-addr.arpa",
        "ip6.arpa",
    ];
    !LOCAL_SUFFIXES
        .iter()
        .any(|s| h == *s || h.ends_with(&format!(".{s}")))
}

/// The host of an `https://` feed address, or why it cannot be used.
pub fn feed_host_of(url: &str) -> Result<String> {
    let Some(rest) = url.trim().strip_prefix("https://") else {
        return Err(CitationError::Http(
            "refused: feeds are downloaded over https:// only".into(),
        ));
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return Err(CitationError::Http(
            "refused: feed addresses may not hold a user name or password".into(),
        ));
    }
    if authority.contains(':') {
        return Err(CitationError::Http(
            "refused: feed addresses may not name a port".into(),
        ));
    }
    let host = authority.trim_end_matches('.').to_ascii_lowercase();
    if !valid_feed_host(&host) {
        return Err(CitationError::Http(format!(
            "refused: \"{host}\" is not a public web host name"
        )));
    }
    Ok(host)
}

/// Resolves a redirect `location` against `current` and checks that it stays on an approved host.
pub fn next_feed_hop(
    current: &str,
    location: &str,
    approved: &FeedHostAllowList,
) -> Result<String> {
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
    let host = feed_host_of(&next)?;
    if !approved.allows(&host) {
        return Err(CitationError::Http(format!(
            "refused: the feed redirected to {host}, which you have not approved (approve it in Journal Radar, Feeds, and refresh again)"
        )));
    }
    Ok(next)
}

/// Downloads a feed document from an approved host (redirects checked hop by hop, every
/// connection only to a public address, at most [`MAX_FEED_BYTES`]).
pub fn fetch_feed_text(url: &str, approved: &FeedHostAllowList) -> Result<String> {
    fetch_feed_text_with(
        url,
        approved,
        PublicOnlyResolver::new(DefaultResolver::default()),
    )
}

fn fetch_feed_text_with(
    url: &str,
    approved: &FeedHostAllowList,
    resolver: impl Resolver,
) -> Result<String> {
    let host = feed_host_of(url)?;
    if !approved.allows(&host) {
        return Err(CitationError::Http(format!(
            "refused: {host} is not on your approved feed hosts"
        )));
    }
    let config = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(15)))
        .tls_config(crate::native_tls())
        .user_agent(concat!(
            "FolioStudio/",
            env!("CARGO_PKG_VERSION"),
            " (feed reader)"
        ))
        .max_redirects(0)
        .http_status_as_error(false)
        // No proxy: through a proxy the proxy would resolve the name, and the address check
        // could not hold.
        .proxy(None)
        .build();
    let agent = ureq::Agent::with_parts(config, DefaultConnector::new(), resolver);
    let mut current = url.trim().to_string();
    for _ in 0..=MAX_FEED_REDIRECTS {
        let mut resp = agent
            .get(&current)
            .header(
                "Accept",
                "application/rss+xml, application/atom+xml, application/rdf+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5",
            )
            .call()
            .map_err(|e| CitationError::Http(e.to_string()))?;
        let status = resp.status();
        if status.is_redirection() {
            let location = resp
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            current = next_feed_hop(&current, &location, approved)?;
            continue;
        }
        if !status.is_success() {
            return Err(CitationError::Http(format!("HTTP {}", status.as_u16())));
        }
        return resp
            .body_mut()
            .with_config()
            .limit(MAX_FEED_BYTES)
            .read_to_string()
            .map_err(|e| CitationError::Http(e.to_string()));
    }
    Err(CitationError::Http(format!(
        "refused: the feed redirected more than {MAX_FEED_REDIRECTS} times"
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    use ureq::config::Config;
    use ureq::http::Uri;
    use ureq::unversioned::resolver::ResolvedSocketAddrs;
    use ureq::unversioned::transport::NextTimeout;

    /// Answers every name with one fixed address (a DNS answer the test controls).
    #[derive(Debug)]
    struct FixedResolver(std::net::SocketAddr);

    impl Resolver for FixedResolver {
        fn resolve(
            &self,
            _uri: &Uri,
            _config: &Config,
            _timeout: NextTimeout,
        ) -> std::result::Result<ResolvedSocketAddrs, ureq::Error> {
            let mut v = self.empty();
            v.push(self.0);
            Ok(v)
        }
    }

    #[test]
    fn an_approved_name_that_resolves_to_a_private_address_is_refused() {
        let mut list = FeedHostAllowList::default();
        list.approve("journals.example.org").unwrap();
        for addr in [
            "127.0.0.1:443",
            "10.1.2.3:443",
            "169.254.169.254:443",
            "[::1]:443",
            "[fd00::5]:443",
            "[fe80::1]:443",
        ] {
            let guarded = PublicOnlyResolver::new(FixedResolver(addr.parse().unwrap()));
            let err = fetch_feed_text_with("https://journals.example.org/rss", &list, guarded)
                .unwrap_err()
                .to_string();
            assert!(err.contains("not a public address"), "{addr}: {err}");
        }
    }

    #[test]
    fn host_names_are_checked() {
        for ok in [
            "journals.example.org",
            "feeds.nature.com",
            "www.tandfonline.com",
            "xn--bcher-kva.example",
        ] {
            assert!(valid_feed_host(ok), "{ok}");
        }
        for bad in [
            "",
            "localhost",
            "printer.local",
            "db.internal",
            "router.home.arpa",
            "127.0.0.1",
            "10.0.0.8",
            "192.168.1.1",
            "intranet",
            "a..b.org",
            "-bad.org",
            "under_score.org",
            "[::1]",
            "example.123",
        ] {
            assert!(!valid_feed_host(bad), "{bad}");
        }
    }

    #[test]
    fn feed_addresses_are_checked() {
        assert_eq!(
            feed_host_of("https://Journals.Example.org/rss/current.xml").unwrap(),
            "journals.example.org"
        );
        assert!(feed_host_of("http://journals.example.org/rss").is_err());
        assert!(feed_host_of("https://user:pw@journals.example.org/rss").is_err());
        assert!(feed_host_of("https://journals.example.org:8443/rss").is_err());
        assert!(feed_host_of("https://127.0.0.1/rss").is_err());
        assert!(feed_host_of("file:///etc/passwd").is_err());
    }

    #[test]
    fn approvals_and_redirects() {
        let mut list = FeedHostAllowList::default();
        assert!(list.approve("Journals.Example.org").unwrap());
        assert!(!list.approve("journals.example.org").unwrap());
        assert!(list.approve("localhost").is_err());
        assert!(list.allows("JOURNALS.example.org"));

        assert_eq!(
            next_feed_hop("https://journals.example.org/a", "/b?x=1", &list).unwrap(),
            "https://journals.example.org/b?x=1"
        );
        assert!(
            next_feed_hop(
                "https://journals.example.org/a",
                "https://other.example.com/rss",
                &list
            )
            .is_err()
        );
        assert!(
            next_feed_hop(
                "https://journals.example.org/a",
                "http://journals.example.org/rss",
                &list
            )
            .is_err()
        );
        assert!(
            next_feed_hop(
                "https://journals.example.org/a",
                "https://127.0.0.1/x",
                &list
            )
            .is_err()
        );
        assert!(
            next_feed_hop("https://journals.example.org/a", "//evil.example/x", &list).is_err()
        );

        // A download from a host that was never approved is refused before any network use.
        let err = fetch_feed_text("https://other.example.com/rss", &list).unwrap_err();
        assert!(err.to_string().contains("not on your approved feed hosts"));

        assert!(list.remove("journals.example.org"));
        assert!(!list.allows("journals.example.org"));
    }

    #[test]
    fn the_list_persists_and_drops_bad_entries() {
        let dir = tempfile::tempdir().unwrap();
        let mut list = FeedHostAllowList::default();
        list.approve("b.example.org").unwrap();
        list.approve("a.example.org").unwrap();
        list.save(dir.path()).unwrap();
        assert_eq!(
            FeedHostAllowList::load(dir.path()).hosts,
            vec!["a.example.org".to_string(), "b.example.org".to_string()]
        );
        std::fs::write(
            dir.path().join(FEED_HOSTS_FILE),
            r#"{"hosts":["ok.example.org","localhost","10.1.1.1"]}"#,
        )
        .unwrap();
        assert_eq!(
            FeedHostAllowList::load(dir.path()).hosts,
            vec!["ok.example.org".to_string()]
        );
    }
}

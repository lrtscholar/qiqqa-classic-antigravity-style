//! Downloads an open-access article PDF (OpenAlex/Unpaywall `oa_url`) from a public web host.
//!
//! Open-access PDFs live on publisher sites and repositories, so no fixed host list fits. Instead
//! every hop (the first URL and each redirect) must be `http(s)` on a public address: names that
//! resolve to loopback, private, link-local or other reserved ranges are refused, so a crafted
//! link can never reach the user's own machine or network. The body is capped and must be a PDF.

use super::*;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, ToSocketAddrs};

/// Largest PDF accepted (the same cap as PDFs the browser extension sends).
pub const MAX_OA_PDF_BYTES: u64 = 36 * 1024 * 1024;
/// Most redirects followed (repositories often redirect a few times to a CDN).
pub const OA_PDF_MAX_REDIRECTS: usize = 8;

/// A checked `http(s)` URL: its host and port, and the `scheme://authority` used for relative redirects.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublicUrl {
    pub url: String,
    pub host: String,
    pub port: u16,
    origin: String,
    /// Path and query after the authority ("" or starting with '/', '?' or '#').
    path: String,
}

fn http_err(msg: impl Into<String>) -> CitationError {
    CitationError::Http(msg.into())
}

/// True for addresses on the public internet; false for loopback, private, link-local,
/// carrier-grade NAT, documentation, multicast, unspecified and other reserved ranges.
pub fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_public_v4(v4),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_public_v4(v4);
            }
            let s = v6.segments();
            !(v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (s[0] & 0xfe00) == 0xfc00 // unique local fc00::/7
                || (s[0] & 0xffc0) == 0xfe80 // link local fe80::/10
                || (s[0] == 0x2001 && s[1] == 0x0db8) // documentation
                || (s[0] == 0x0064 && s[1] == 0xff9b) // NAT64 (could map to private v4)
                || v6 == Ipv6Addr::new(0, 0, 0, 0, 0, 0, 0, 1))
        }
    }
}

fn is_public_v4(v4: Ipv4Addr) -> bool {
    let o = v4.octets();
    !(v4.is_private()
        || v4.is_loopback()
        || v4.is_link_local()
        || v4.is_broadcast()
        || v4.is_documentation()
        || v4.is_unspecified()
        || v4.is_multicast()
        || o[0] == 0
        || (o[0] == 100 && (o[1] & 0xc0) == 64) // 100.64.0.0/10 shared address space
        || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0.0/24 protocol assignments
        || (o[0] == 198 && (o[1] & 0xfe) == 18) // 198.18.0.0/15 benchmarking
        || o[0] >= 240)
}

/// Parses and checks a URL's form: `http`/`https`, no credentials, a host that is not a local
/// name, a usual web port, and (for an IP literal) a public address. DNS is checked separately.
pub fn parse_public_url(url: &str) -> Result<PublicUrl> {
    let url = url.trim();
    let (scheme, rest, default_port) = if let Some(r) = url.strip_prefix("https://") {
        ("https", r, 443)
    } else if let Some(r) = url.strip_prefix("http://") {
        ("http", r, 80)
    } else {
        return Err(http_err(
            "refused: only http and https links can be downloaded",
        ));
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err(http_err("refused: the link has no usable host"));
    }
    let (host, port) = if let Some(v6) = authority.strip_prefix('[') {
        let (h, after) = v6
            .split_once(']')
            .ok_or_else(|| http_err("refused: malformed address"))?;
        let port = match after.strip_prefix(':') {
            Some(p) => p.parse().map_err(|_| http_err("refused: malformed port"))?,
            None if after.is_empty() => default_port,
            None => return Err(http_err("refused: malformed address")),
        };
        (h.to_ascii_lowercase(), port)
    } else {
        match authority.rsplit_once(':') {
            Some((h, p)) => (
                h.to_ascii_lowercase(),
                p.parse().map_err(|_| http_err("refused: malformed port"))?,
            ),
            None => (authority.to_ascii_lowercase(), default_port),
        }
    };
    let host = host.trim_end_matches('.').to_string();
    if host.is_empty() {
        return Err(http_err("refused: the link has no usable host"));
    }
    if !matches!(port, 80 | 443 | 8080 | 8443) {
        return Err(http_err(format!(
            "refused: port {port} is not a usual web port"
        )));
    }
    let local_name = host == "localhost"
        || [
            ".localhost",
            ".local",
            ".internal",
            ".lan",
            ".home.arpa",
            ".intranet",
        ]
        .iter()
        .any(|s| host.ends_with(s))
        || !host.contains('.') && host.parse::<IpAddr>().is_err();
    if local_name {
        return Err(http_err(format!("refused: {host} is a local network name")));
    }
    if let Ok(ip) = host.parse::<IpAddr>()
        && !is_public_ip(ip)
    {
        return Err(http_err(format!("refused: {host} is not a public address")));
    }
    let origin = if authority.starts_with('[') || port != default_port {
        format!("{scheme}://{authority}")
    } else {
        format!("{scheme}://{host}")
    };
    Ok(PublicUrl {
        url: url.to_string(),
        host,
        port,
        origin,
        path: rest[authority.len()..].to_string(),
    })
}

/// Resolves a redirect `location` against the current URL (absolute, scheme-relative or a path).
pub fn resolve_redirect(current: &PublicUrl, location: &str) -> Result<String> {
    let loc = location.trim();
    if loc.starts_with("https://") || loc.starts_with("http://") {
        return Ok(loc.to_string());
    }
    if let Some(r) = loc.strip_prefix("//") {
        let scheme = current.origin.split("://").next().unwrap_or("https");
        return Ok(format!("{scheme}://{r}"));
    }
    if loc.starts_with('/') {
        return Ok(format!("{}{loc}", current.origin));
    }
    if loc.is_empty() {
        return Err(http_err("refused: a redirect without a target"));
    }
    // A path relative to the current one.
    let path = current.path.split(['?', '#']).next().unwrap_or("");
    let dir = path.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
    Ok(format!("{}{dir}/{loc}", current.origin))
}

/// Every address the host resolves to must be public (and there must be at least one).
fn check_resolves_public(u: &PublicUrl) -> Result<()> {
    let addrs: Vec<_> = (u.host.as_str(), u.port)
        .to_socket_addrs()
        .map_err(|e| http_err(format!("could not find {}: {e}", u.host)))?
        .collect();
    if addrs.is_empty() {
        return Err(http_err(format!("could not find {}", u.host)));
    }
    if let Some(bad) = addrs.iter().find(|a| !is_public_ip(a.ip())) {
        return Err(http_err(format!(
            "refused: {} points to {}, which is not a public address",
            u.host,
            bad.ip()
        )));
    }
    Ok(())
}

/// True when the bytes start (within the first kilobyte, as readers allow) with a PDF header.
pub fn looks_like_pdf(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(1024)]
        .windows(5)
        .any(|w| w == b"%PDF-")
}

/// Downloads the PDF at `url`, checking every hop, the size and the file type.
pub fn fetch_open_access_pdf(url: &str) -> Result<Vec<u8>> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(std::time::Duration::from_secs(45)))
        .user_agent(concat!("FolioStudio/", env!("CARGO_PKG_VERSION")))
        .max_redirects(0)
        .build()
        .into();
    let mut current = parse_public_url(url)?;
    for _ in 0..=OA_PDF_MAX_REDIRECTS {
        check_resolves_public(&current)?;
        let mut resp = agent
            .get(&current.url)
            .header("Accept", "application/pdf,*/*;q=0.5")
            .call()
            .map_err(|e| http_err(e.to_string()))?;
        if resp.status().is_redirection() {
            let location = resp
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            current = parse_public_url(&resolve_redirect(&current, &location)?)?;
            continue;
        }
        let declared = resp
            .headers()
            .get("content-length")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.trim().parse::<u64>().ok());
        if declared.is_some_and(|n| n > MAX_OA_PDF_BYTES) {
            return Err(http_err(format!(
                "the PDF is larger than {} MB",
                MAX_OA_PDF_BYTES / (1024 * 1024)
            )));
        }
        let bytes = resp
            .body_mut()
            .with_config()
            .limit(MAX_OA_PDF_BYTES)
            .read_to_vec()
            .map_err(|e| http_err(format!("download stopped: {e}")))?;
        if !looks_like_pdf(&bytes) {
            return Err(http_err(
                "the link gave a web page, not a PDF (many publishers show a landing page first)",
            ));
        }
        return Ok(bytes);
    }
    Err(http_err(format!(
        "refused: more than {OA_PDF_MAX_REDIRECTS} redirects"
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_and_reserved_addresses() {
        for ok in ["8.8.8.8", "128.32.0.1", "2606:4700::1111"] {
            assert!(is_public_ip(ok.parse().unwrap()), "{ok}");
        }
        for bad in [
            "127.0.0.1",
            "10.1.2.3",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "255.255.255.255",
            "224.0.0.1",
            "198.18.0.1",
            "192.0.2.1",
            "::1",
            "::",
            "fc00::1",
            "fd12::1",
            "fe80::1",
            "::ffff:127.0.0.1",
            "::ffff:10.0.0.1",
            "64:ff9b::a00:1",
        ] {
            assert!(!is_public_ip(bad.parse().unwrap()), "{bad}");
        }
    }

    #[test]
    fn url_form_is_checked_before_any_request() {
        let u = parse_public_url("https://arxiv.org/pdf/2101.00001v2").unwrap();
        assert_eq!((u.host.as_str(), u.port), ("arxiv.org", 443));
        assert!(parse_public_url("http://europepmc.org/articles/PMC1/pdf").is_ok());
        assert!(parse_public_url("https://repo.example.edu:8443/x.pdf").is_ok());
        for bad in [
            "file:///etc/passwd",
            "ftp://example.org/a.pdf",
            "https://user:pw@example.org/a.pdf",
            "http://localhost/a.pdf",
            "http://printer.local/a.pdf",
            "http://intranet/a.pdf",
            "http://127.0.0.1/a.pdf",
            "http://169.254.169.254/latest/meta-data",
            "http://[::1]/a.pdf",
            "http://[fd00::1]:8080/a.pdf",
            "https://example.org:22/a.pdf",
            "https://metadata.google.internal/a",
        ] {
            assert!(parse_public_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn redirects_resolve_and_are_rechecked() {
        let cur = parse_public_url("https://repo.example.org/bitstream/1/paper.pdf?x=1").unwrap();
        assert_eq!(
            resolve_redirect(&cur, "/download/2").unwrap(),
            "https://repo.example.org/download/2"
        );
        assert_eq!(
            resolve_redirect(&cur, "//cdn.example.net/p.pdf").unwrap(),
            "https://cdn.example.net/p.pdf"
        );
        assert_eq!(
            resolve_redirect(&cur, "v2.pdf").unwrap(),
            "https://repo.example.org/bitstream/1/v2.pdf"
        );
        // A redirect into the local network is refused when the next hop is parsed.
        let next = resolve_redirect(&cur, "http://192.168.0.10/admin").unwrap();
        assert!(parse_public_url(&next).is_err());
    }

    #[test]
    fn only_pdf_bytes_count() {
        assert!(looks_like_pdf(b"%PDF-1.7\n..."));
        assert!(looks_like_pdf(b"\n\n%PDF-1.4"));
        assert!(!looks_like_pdf(b"<!DOCTYPE html><html>"));
        assert!(!looks_like_pdf(b""));
    }
}

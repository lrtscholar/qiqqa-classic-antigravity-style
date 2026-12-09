//! Downloads an open-access article PDF (OpenAlex/Unpaywall `oa_url`) from a public web host.
//!
//! Open-access PDFs live on publisher sites and repositories, so no fixed host list fits. Instead
//! every hop (the first URL and each redirect) must be `http(s)` on a public address. The check
//! sits in the resolver the HTTP client connects with ([`PublicOnlyResolver`]), so the address
//! checked is the address used: a name that resolves (or re-resolves, "DNS rebinding") to
//! loopback, private, link-local or other reserved ranges is never connected to, and a crafted
//! link can never reach the user's own machine or network. The body is capped and must be a PDF.

use super::*;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use ureq::config::Config;
use ureq::http::Uri;
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::{DefaultConnector, NextTimeout};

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
                || (s[0] & 0xffc0) == 0xfec0 // site local fec0::/10 (deprecated, still private)
                || s[..6] == [0, 0, 0, 0, 0, 0] // IPv4-compatible ::/96 (and ::, ::1)
                || (s[0] == 0x2001 && s[1] == 0x0db8) // documentation
                || (s[0] == 0x2001 && s[1] == 0x0000) // Teredo 2001::/32 (tunnels to any v4)
                || s[0] == 0x2002 // 6to4 2002::/16 (embeds a v4 address)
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
        || (o[0] == 192 && o[1] == 88 && o[2] == 99) // 192.88.99.0/24 6to4 relay anycast
        || (o[0] == 198 && (o[1] & 0xfe) == 18) // 198.18.0.0/15 benchmarking
        || o[0] >= 240)
}

/// Parses and checks a URL's form: `http`/`https`, no credentials, a host that is not a local
/// name, a usual web port, and (for an IP literal) a public address. DNS is checked separately.
pub fn parse_public_url(url: &str) -> Result<PublicUrl> {
    let url = url.trim();
    // Schemes are case-insensitive ("HTTPS://" is https).
    let lower = url.get(..8).unwrap_or(url).to_ascii_lowercase();
    let (scheme, rest, default_port) = if lower.starts_with("https://") {
        ("https", &url[8..], 443)
    } else if lower.starts_with("http://") {
        ("http", &url[7..], 80)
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
        // The scheme is written in lower case, so later checks compare like with like.
        url: format!("{scheme}://{rest}"),
        host,
        port,
        origin,
        path: rest[authority.len()..].to_string(),
    })
}

/// Resolves a redirect `location` against the current URL (absolute, scheme-relative or a path).
pub fn resolve_redirect(current: &PublicUrl, location: &str) -> Result<String> {
    let loc = location.trim();
    let head = loc.get(..8).unwrap_or(loc).to_ascii_lowercase();
    if head.starts_with("https://") || head.starts_with("http://") {
        return Ok(loc.to_string());
    }
    if loc.starts_with('?') {
        // Same path, new query.
        let path = current.path.split(['?', '#']).next().unwrap_or("");
        return Ok(format!("{}{path}{loc}", current.origin));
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

/// Refuses a redirect from https to plain http (the file could be swapped on the way).
pub fn check_no_downgrade(current: &PublicUrl, next: &PublicUrl) -> Result<()> {
    if current.url.starts_with("https://") && next.url.starts_with("http://") {
        return Err(http_err(
            "refused: the link redirected from https to plain http",
        ));
    }
    Ok(())
}

/// Resolves like the default resolver, then keeps only public addresses. The HTTP client connects
/// only to what this returns, so no later lookup can swap in a private address.
#[derive(Debug, Default)]
pub struct PublicOnlyResolver<R: Resolver = DefaultResolver> {
    inner: R,
}

impl<R: Resolver> PublicOnlyResolver<R> {
    pub fn new(inner: R) -> Self {
        Self { inner }
    }
}

impl<R: Resolver> Resolver for PublicOnlyResolver<R> {
    fn resolve(
        &self,
        uri: &Uri,
        config: &Config,
        timeout: NextTimeout,
    ) -> std::result::Result<ResolvedSocketAddrs, ureq::Error> {
        let all = self.inner.resolve(uri, config, timeout)?;
        let mut public = self.empty();
        for a in all.iter().filter(|a| is_public_ip(a.ip())) {
            public.push(*a);
        }
        if public.is_empty() {
            let host = uri.host().unwrap_or("the host");
            let found = all.first().map(|a| a.ip().to_string()).unwrap_or_default();
            return Err(ureq::Error::Io(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                format!("refused: {host} points to {found}, which is not a public address"),
            )));
        }
        Ok(public)
    }
}

/// True when the bytes start (within the first kilobyte, as readers allow) with a PDF header.
pub fn looks_like_pdf(bytes: &[u8]) -> bool {
    bytes[..bytes.len().min(1024)]
        .windows(5)
        .any(|w| w == b"%PDF-")
}

/// Downloads the PDF at `url`, checking every hop, the size and the file type.
pub fn fetch_open_access_pdf(url: &str) -> Result<Vec<u8>> {
    fetch_pdf_with(url, PublicOnlyResolver::new(DefaultResolver::default()))
}

/// Plain words for a transport error (ureq's own text is terse for timeouts and limits).
fn describe_ureq_error(e: &ureq::Error) -> String {
    match e {
        ureq::Error::Timeout(_) => "the site took too long to answer".into(),
        ureq::Error::BodyExceedsLimit(_) => format!(
            "the PDF is larger than {} MB",
            MAX_OA_PDF_BYTES / (1024 * 1024)
        ),
        ureq::Error::StatusCode(code) => format!("the site answered HTTP {code}"),
        ureq::Error::HostNotFound => "the site's address could not be found".into(),
        ureq::Error::Io(io) => io.to_string(),
        other => other.to_string(),
    }
}

/// The whole download, every redirect included, must finish within this time.
const OA_PDF_DEADLINE: std::time::Duration = std::time::Duration::from_secs(45);

fn fetch_pdf_with(url: &str, resolver: impl Resolver) -> Result<Vec<u8>> {
    fetch_pdf_within(url, resolver, OA_PDF_DEADLINE)
}

fn fetch_pdf_within(
    url: &str,
    resolver: impl Resolver,
    limit: std::time::Duration,
) -> Result<Vec<u8>> {
    let deadline = std::time::Instant::now() + limit;
    let config = ureq::Agent::config_builder()
        .tls_config(crate::native_tls())
        .user_agent(concat!("FolioStudio/", env!("CARGO_PKG_VERSION")))
        .max_redirects(0)
        // No proxy: through a proxy the proxy would resolve the host, and the public-address
        // check above could not hold.
        .proxy(None)
        .build();
    let agent = ureq::Agent::with_parts(config, DefaultConnector::new(), resolver);
    let mut current = parse_public_url(url)?;
    for _ in 0..=OA_PDF_MAX_REDIRECTS {
        let left = deadline.saturating_duration_since(std::time::Instant::now());
        if left.is_zero() {
            return Err(http_err(format!(
                "the download took longer than {} s",
                limit.as_secs()
            )));
        }
        let mut resp = agent
            .get(&current.url)
            .config()
            .timeout_global(Some(left))
            .build()
            .header("Accept", "application/pdf,*/*;q=0.5")
            .call()
            .map_err(|e| http_err(describe_ureq_error(&e)))?;
        if resp.status().is_redirection() {
            let location = resp
                .headers()
                .get("location")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let next = parse_public_url(&resolve_redirect(&current, &location)?)?;
            check_no_downgrade(&current, &next)?;
            current = next;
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
            .map_err(|e| http_err(format!("the download stopped: {}", describe_ureq_error(&e))))?;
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
            "fec0::1",
            "::a00:1",
            "192.88.99.1",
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
        assert_eq!(
            resolve_redirect(&cur, "?x=2").unwrap(),
            "https://repo.example.org/bitstream/1/paper.pdf?x=2"
        );
        let up = resolve_redirect(&cur, "HTTPS://Cdn.Example.net/p.pdf").unwrap();
        let parsed = parse_public_url(&up).unwrap();
        assert_eq!(parsed.host, "cdn.example.net");
        assert!(parsed.url.starts_with("https://"), "{}", parsed.url);
        let down =
            parse_public_url(&resolve_redirect(&cur, "HTTP://cdn.example.net/p.pdf").unwrap())
                .unwrap();
        assert!(check_no_downgrade(&cur, &down).is_err());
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

    /// Answers every host with one fixed address (a stand-in for DNS in tests).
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

    /// A one-shot-per-connection HTTP server on 127.0.0.1 answering each request with `reply(path)`.
    fn serve(reply: fn(&str) -> Vec<u8>) -> std::net::SocketAddr {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut conn in listener.incoming().flatten() {
                let mut buf = [0u8; 4096];
                let n = conn.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let path = req.split_whitespace().nth(1).unwrap_or("/").to_string();
                let _ = conn.write_all(&reply(&path));
            }
        });
        addr
    }

    fn http(status: &str, headers: &str, body: &[u8]) -> Vec<u8> {
        let mut out = format!(
            "HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        )
        .into_bytes();
        out.extend_from_slice(body);
        out
    }

    #[test]
    fn the_connecting_resolver_refuses_private_addresses_even_after_the_url_check() {
        // A public-looking name whose DNS answer is loopback (rebinding): refused at connect time.
        let guarded = PublicOnlyResolver::new(FixedResolver("127.0.0.1:443".parse().unwrap()));
        let err = fetch_pdf_with("https://pdf.example.org/a.pdf", guarded)
            .unwrap_err()
            .to_string();
        assert!(err.contains("not a public address"), "{err}");
        let guarded = PublicOnlyResolver::new(FixedResolver("[fd00::5]:443".parse().unwrap()));
        assert!(fetch_pdf_with("https://pdf.example.org/a.pdf", guarded).is_err());
        // Loopback and private literals never get as far as a connection.
        assert!(fetch_open_access_pdf("http://127.0.0.1:8080/a.pdf").is_err());
        assert!(fetch_open_access_pdf("http://10.0.0.8/a.pdf").is_err());
    }

    #[test]
    fn redirects_into_the_local_network_are_refused_and_pdfs_come_through() {
        let addr = serve(|path| {
            match path {
            "/to-private" => http("302 Found", "Location: http://10.1.2.3/secret.pdf\r\n", b""),
            "/to-localhost" => http("302 Found", "Location: http://localhost/x.pdf\r\n", b""),
            "/to-pdf" => http("301 Moved", "Location: /paper.pdf\r\n", b""),
            "/paper.pdf" => http(
                "200 OK",
                "Content-Type: application/pdf\r\n",
                b"%PDF-1.7\n%%EOF\n",
            ),
            "/landing" => http(
                "200 OK",
                "Content-Type: text/html\r\n",
                b"<html>Sign in</html>",
            ),
            "/huge" => format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Length: {}\r\nConnection: close\r\n\r\n%PDF-1.7",
                MAX_OA_PDF_BYTES + 1
            )
            .into_bytes(),
            _ => http("404 Not Found", "", b""),
        }
        });
        // The test server is on 127.0.0.1, so these use the unguarded stub resolver; the
        // redirect targets are still checked by the URL check on every hop.
        let get = |p: &str| {
            fetch_pdf_with(
                &format!("http://pdf.example.org:8080{p}"),
                FixedResolver(addr),
            )
        };
        let e = get("/to-private").unwrap_err().to_string();
        assert!(e.contains("not a public address"), "{e}");
        let e = get("/to-localhost").unwrap_err().to_string();
        assert!(e.contains("local network name"), "{e}");
        assert_eq!(get("/to-pdf").unwrap(), b"%PDF-1.7\n%%EOF\n");
        let e = get("/landing").unwrap_err().to_string();
        assert!(e.contains("not a PDF"), "{e}");
        let e = get("/missing").unwrap_err().to_string();
        assert!(e.contains("HTTP 404"), "{e}");
        let e = get("/huge").unwrap_err().to_string();
        assert!(e.contains("larger than 36 MB"), "{e}");
    }

    #[test]
    fn https_uses_the_built_in_tls_provider_and_fails_cleanly() {
        // A plain-text server answering an https request: the TLS handshake must fail as an
        // error (the provider is the one the workspace enables), never as a panic.
        let addr = serve(|_| http("200 OK", "", b"not tls"));
        let r = std::panic::catch_unwind(|| {
            fetch_pdf_with("https://pdf.example.org/paper.pdf", FixedResolver(addr))
        });
        assert!(r.is_ok(), "https request panicked");
        assert!(r.unwrap().is_err());
    }

    #[test]
    fn one_deadline_covers_every_redirect() {
        // Each hop answers slowly; together they pass the limit, so the fetch stops.
        let addr = serve(|path| {
            std::thread::sleep(std::time::Duration::from_millis(400));
            match path {
                "/a" => http("302 Found", "Location: /b\r\n", b""),
                "/b" => http("302 Found", "Location: /c\r\n", b""),
                _ => http("200 OK", "", b"%PDF-1.7\n"),
            }
        });
        let e = fetch_pdf_within(
            "http://pdf.example.org:8080/a",
            FixedResolver(addr),
            std::time::Duration::from_millis(700),
        )
        .unwrap_err()
        .to_string();
        assert!(e.contains("took longer") || e.contains("too long"), "{e}");
    }

    #[test]
    fn https_to_http_downgrades_and_v4_tunnels_are_refused() {
        let secure = parse_public_url("https://repo.example.org/a.pdf").unwrap();
        let plain = parse_public_url("http://repo.example.org/a.pdf").unwrap();
        assert!(check_no_downgrade(&secure, &plain).is_err());
        assert!(check_no_downgrade(&plain, &secure).is_ok());
        assert!(check_no_downgrade(&secure, &secure).is_ok());
        // 6to4 and Teredo embed IPv4 addresses that could be private.
        assert!(!is_public_ip("2002:c0a8:0101::1".parse().unwrap()));
        assert!(!is_public_ip("2001:0:4136:e378::1".parse().unwrap()));
    }
}

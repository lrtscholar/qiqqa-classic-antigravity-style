//! Deterministic JabRef-style bibliography lint diagnostics.

use super::*;

static ACRONYM_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b([A-Z]{2,}[0-9A-Z\-]*)\b").unwrap());
static SINGLE_DASH_PAGES_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(\d+)\s*[-–]\s*(\d+)$").unwrap());

/// Deterministic JabRef 6-style bibliography lint diagnostic with optional 1-click auto-fix.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BibLintIssue {
    pub code: String,
    pub severity: String,
    pub message: String,
    pub suggested_fix: Option<String>,
}

/// Audits a `ScholarlyReference` for common bibliographic & BibTeX formatting defects.
pub fn lint_scholarly_reference(r: &ScholarlyReference) -> Vec<BibLintIssue> {
    let mut issues = Vec::new();
    for warn in check_reference_integrity(r) {
        issues.push(BibLintIssue {
            code: format!("missing_{}", warn.field),
            severity: "warning".into(),
            message: warn.message,
            suggested_fix: None,
        });
    }
    if let Some(doi) = r.doi.as_deref() {
        let trimmed = doi.trim();
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            let clean = trimmed
                .trim_start_matches("https://doi.org/")
                .trim_start_matches("http://doi.org/")
                .trim_start_matches("https://dx.doi.org/")
                .to_string();
            issues.push(BibLintIssue {
                code: "doi_url_prefix".into(),
                severity: "info".into(),
                message: "DOI field contains full URL prefix instead of bare 10.xxxx identifier"
                    .into(),
                suggested_fix: Some(clean),
            });
        }
    } else {
        issues.push(BibLintIssue {
            code: "missing_doi".into(),
            severity: "info".into(),
            message: "Missing DOI — run Crossref Sniffer to verify canonical identifier".into(),
            suggested_fix: None,
        });
    }

    if let Some(pages) = r.pages.as_deref() {
        let p = pages.trim();
        if !p.contains("--")
            && let Some(caps) = SINGLE_DASH_PAGES_RE.captures(p)
        {
            issues.push(BibLintIssue {
                code: "single_hyphen_pages".into(),
                severity: "info".into(),
                message: "Page range uses single hyphen/en-dash instead of BibTeX '--'".into(),
                suggested_fix: Some(format!("{}--{}", &caps[1], &caps[2])),
            });
        }
    }

    if r.title.contains('<') || r.title.contains("&amp;") {
        issues.push(BibLintIssue {
            code: "html_in_title".into(),
            severity: "warning".into(),
            message: "Title contains raw HTML/JATS markup or unescaped entities".into(),
            suggested_fix: Some(clean_crossref_text(&r.title, false)),
        });
    }

    if !r.title.contains('{') && ACRONYM_RE.is_match(&r.title) {
        let braced = ACRONYM_RE.replace_all(&r.title, "{$1}").to_string();
        issues.push(BibLintIssue {
            code: "unprotected_acronyms".into(),
            severity: "info".into(),
            message:
                "Title contains uppercase acronyms that BibTeX styles may lowercase without {Braces}"
                    .into(),
            suggested_fix: Some(braced),
        });
    }

    let venue_lower = r.venue.to_ascii_lowercase();
    if venue_lower.contains("arxiv") || venue_lower.contains("biorxiv") || r.arxiv_id.is_some() {
        issues.push(BibLintIssue {
            code: "preprint_upgrade_check".into(),
            severity: "info".into(),
            message:
                "Preprint entry (arXiv/bioRxiv) — check Crossref for peer-reviewed journal version"
                    .into(),
            suggested_fix: None,
        });
    }

    issues
}

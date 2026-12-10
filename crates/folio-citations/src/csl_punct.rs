//! Punctuation clean-up after rendering, following the CSL 1.0.2 rule that affixes and
//! delimiters must not double the punctuation already at the end of a field.
//!
//! hayagriva joins a field that ends in a period with a suffix or delimiter that starts with
//! one (`[WWW Document]..`, `324–338..`, `n.d..`), and keeps a delimiter whose following part
//! came out empty (`SMJ,.`). citeproc-js collapses these; this pass does the same:
//!
//! - a repeated `.`, `,`, `;` or `:` is written once (an ellipsis stays);
//! - `,`, `;` or `:` right before a `.` gives way to the period;
//! - `?` or `!` swallows a following period.
//!
//! The pass only acts where the pair ends a word (space, end of text, a tag or a closing quote
//! follows), never inside a URL, a DOI or a link, and never on the `;` that ends an HTML entity.

fn is_punct(c: char) -> bool {
    matches!(c, '.' | ',' | ';' | ':' | '?' | '!')
}

/// What to do when `prev` is followed by `next`.
enum Action {
    Keep,
    DropNext,
    DropPrev,
}

fn decide(prev: char, next: char) -> Action {
    match (prev, next) {
        ('.', '.') | (',', ',') | (';', ';') | (':', ':') => Action::DropNext,
        (',' | ';' | ':', '.') => Action::DropPrev,
        ('?' | '!', '.') => Action::DropNext,
        _ => Action::Keep,
    }
}

/// Collapses punctuation collisions in rendered plain text (`html == false`) or in the escaped
/// HTML the engine writes (`html == true`).
pub(crate) fn collapse(s: &str, html: bool) -> String {
    let mut out = String::with_capacity(s.len());
    // Byte offsets in `out` of the visible characters written so far (tags skipped).
    let mut visible: Vec<usize> = Vec::new();
    let mut in_link = 0usize;
    let mut rest = s;
    while let Some(c) = rest.chars().next() {
        if html && c == '<' {
            let end = rest.find('>').map_or(rest.len(), |i| i + 1);
            let tag = &rest[..end];
            if tag.starts_with("<a ") || tag == "<a>" {
                in_link += 1;
            } else if tag == "</a>" {
                in_link = in_link.saturating_sub(1);
            }
            out.push_str(tag);
            rest = &rest[end..];
            continue;
        }
        rest = &rest[c.len_utf8()..];
        let prev_at = visible
            .last()
            .copied()
            .filter(|_| is_punct(c) && in_link == 0 && ends_word(rest, html));
        if let Some(prev_at) = prev_at {
            let prev = out[prev_at..].chars().next().unwrap_or(' ');
            if is_punct(prev) && !in_url(&out, &visible) && !(html && ends_entity(&out, prev_at)) {
                match decide(prev, c) {
                    Action::DropNext if c == '.' && dot_run(&out, &visible) == 2 => {}
                    Action::DropNext => continue,
                    Action::DropPrev => {
                        out.remove(prev_at);
                        visible.pop();
                    }
                    Action::Keep => {}
                }
            }
        }
        visible.push(out.len());
        out.push(c);
    }
    out
}

/// True when what follows is a space, the end, a tag or a closing quote or bracket.
fn ends_word(rest: &str, html: bool) -> bool {
    match rest.chars().next() {
        None => true,
        Some(c) if c.is_whitespace() => true,
        Some('<') if html => true,
        Some('&') if html => rest.starts_with("&quot;") || rest.starts_with("&#39;"),
        Some(c) => matches!(c, '”' | '’' | '"' | '\'' | ')' | ']' | '»' | '›'),
    }
}

/// The run of periods that ends the output (for keeping a real ellipsis).
fn dot_run(out: &str, visible: &[usize]) -> usize {
    visible
        .iter()
        .rev()
        .take_while(|&&i| out[i..].starts_with('.'))
        .count()
}

/// True when the word being written looks like a URL or a DOI.
fn in_url(out: &str, visible: &[usize]) -> bool {
    let mut start = 0;
    for &i in visible.iter().rev() {
        if out[i..].chars().next().is_some_and(char::is_whitespace) {
            start = i;
            break;
        }
    }
    let word = &out[start..];
    word.contains("://")
        || word.contains("doi:")
        || word.contains("www.")
        || word.contains("10.") && word.contains('/')
}

/// True when the `;` at `at` closes an HTML entity such as `&amp;` or `&#39;`.
fn ends_entity(out: &str, at: usize) -> bool {
    if !out[at..].starts_with(';') {
        return false;
    }
    let before = &out[..at];
    match before.rfind('&') {
        Some(amp) => {
            let name = &before[amp + 1..];
            !name.is_empty()
                && name.len() <= 8
                && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '#')
        }
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::collapse;

    #[test]
    fn collapses_doubled_punctuation() {
        assert_eq!(
            collapse("A web page [WWW Document].. URL x", false),
            "A web page [WWW Document]. URL x"
        );
        assert_eq!(
            collapse("27, 324–338.. https://doi.org/x", false),
            "27, 324–338. https://doi.org/x"
        );
        assert_eq!(
            collapse("Lee, M., n.d.. No date", false),
            "Lee, M., n.d. No date"
        );
        assert_eq!(
            collapse("“First of Two.” SMJ,.", false),
            "“First of Two.” SMJ."
        );
        assert_eq!(collapse("Why?. Next", false), "Why? Next");
        assert_eq!(collapse("a,, b;; c", false), "a, b; c");
        assert_eq!(collapse("n.d., p. 5", false), "n.d., p. 5");
    }

    #[test]
    fn leaves_ellipses_urls_and_inner_text_alone() {
        assert_eq!(collapse("Wait... Then", false), "Wait... Then");
        assert_eq!(
            collapse("see https://x.org/a.. b", false),
            "see https://x.org/a.. b"
        );
        assert_eq!(collapse("doi:10.1/x.. b", false), "doi:10.1/x.. b");
        assert_eq!(collapse("v1..v2 range", false), "v1..v2 range");
    }

    #[test]
    fn works_across_tags_and_keeps_entities() {
        assert_eq!(collapse("<i>SMJ</i>,.", true), "<i>SMJ</i>.");
        assert_eq!(collapse("<i>Title.</i>. Next", true), "<i>Title.</i> Next");
        assert_eq!(collapse("Harper &amp;. Row", true), "Harper &amp;. Row");
        assert_eq!(collapse("x &amp;; y", true), "x &amp;; y");
        assert_eq!(
            collapse(
                "<a href=\"https://x.org/a..\">https://x.org/a..</a>. ok",
                true
            ),
            "<a href=\"https://x.org/a..\">https://x.org/a..</a>. ok"
        );
    }
}

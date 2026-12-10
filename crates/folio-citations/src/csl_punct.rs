//! Punctuation clean-up after rendering, following the CSL 1.0.2 rule that affixes and
//! delimiters must not double the punctuation already at the end of a field.
//!
//! hayagriva joins a field that ends in a period with a suffix or delimiter that starts with
//! one (`[WWW Document]..`, `324–338..`, `n.d..`), and keeps a delimiter whose following part
//! came out empty (`SMJ,.`). citeproc-js collapses these; this pass does the same:
//!
//! - a repeated `.`, `,`, `;` or `:` is written once (an ellipsis stays);
//! - `,`, `;` or `:` right before a `.` gives way to the period;
//! - `?` or `!` swallows a following period or comma (`“Is Strategy Dead?”` in a note).
//!
//! The pass only acts where the pair ends a word (space, end of text, a tag or a closing quote
//! follows), never inside a URL or a link, and never on the `;` that ends an HTML entity.
//!
//! Two more repairs follow the locale (see `PunctOptions`):
//!
//! - a space the engine leaves before `:` or `;` after a word or number (`9 : 5–6` when a
//!   journal has no issue, `2013 Nov ;27(4)`) is removed, except in French, which spaces them;
//! - where the locale puts punctuation inside quotation marks (US English), a period or comma
//!   that follows a closing `”` moves inside it (`“Second of Two”.` becomes `“Second of Two.”`).
//!
//! Runs of spaces left where an empty part sat between two spaced affixes (`[Online].  Available`)
//! are written as one space.
//!
//! `nest_quotes` turns straight double quotes inside a curly-quoted title into single curly
//! quotes (`“The "Real" NHS”` becomes `“The ‘Real’ NHS”`).

/// Stands for a space that must stay before `:`, `;`, `!` or `?` (French text in an
/// English-locale render); `collapse` writes it back as a plain space. A Unicode tag
/// character outside the range used for case markers.
pub(crate) const KEPT_SPACE: char = '\u{E0001}';

/// Locale-dependent behaviour of `collapse`.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct PunctOptions {
    /// Move a period or comma inside a closing double quotation mark.
    pub punctuation_in_quote: bool,
    /// Keep a space before `:` and `;` (French typography).
    pub space_before_colon: bool,
}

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
        ('?' | '!', '.' | ',') => Action::DropNext,
        _ => Action::Keep,
    }
}

/// Collapses punctuation collisions in rendered plain text (`html == false`) or in the escaped
/// HTML the engine writes (`html == true`).
pub(crate) fn collapse(s: &str, html: bool, opts: PunctOptions) -> String {
    let mut out = String::with_capacity(s.len());
    // Byte offsets in `out` of the visible characters written so far (tags skipped).
    let mut visible: Vec<usize> = Vec::new();
    let mut in_link = 0usize;
    // Offset in `out` of the last space written for `KEPT_SPACE`.
    let mut kept_at: Option<usize> = None;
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
        if c == KEPT_SPACE {
            kept_at = Some(out.len());
            visible.push(out.len());
            out.push(' ');
            continue;
        }
        if c == ' ' && in_link == 0 && visible.last().is_some_and(|&p| out[p..].starts_with(' ')) {
            continue;
        }
        if in_link == 0
            && matches!(c, ':' | ';')
            && !opts.space_before_colon
            && kept_at != visible.last().copied()
        {
            drop_space_before(&mut out, &mut visible, html);
        }
        if in_link == 0
            && matches!(c, '.' | ',')
            && opts.punctuation_in_quote
            && ends_word(rest, html)
            && move_into_quote(&mut out, &mut visible, c)
        {
            continue;
        }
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

/// Removes the space before a `:` or `;` that follows a word or number (`9 : 5`).
fn drop_space_before(out: &mut String, visible: &mut Vec<usize>, html: bool) {
    let n = visible.len();
    if n < 2 || !out[visible[n - 1]..].starts_with(' ') {
        return;
    }
    let before = out[visible[n - 2]..].chars().next().unwrap_or(' ');
    let ends_entity = html && before == ';';
    if (before.is_alphanumeric() || before == ')')
        && !ends_entity
        && !in_url(out, &visible[..n - 1])
    {
        out.remove(visible[n - 1]);
        // Tags written after the space moved back by one byte.
        visible.pop();
    }
}

/// Moves a `.` or `,` that follows a closing `”` inside it; returns false when there is no
/// such quotation mark. Punctuation already before the mark wins as in `decide`.
fn move_into_quote(out: &mut String, visible: &mut Vec<usize>, c: char) -> bool {
    let Some(&q) = visible.last() else {
        return false;
    };
    if !out[q..].starts_with('”') {
        return false;
    }
    let before = visible
        .len()
        .checked_sub(2)
        .and_then(|i| out[visible[i]..].chars().next());
    match before.map(|p| (p, decide(p, c))) {
        Some((p, Action::DropNext)) if is_punct(p) => {}
        Some((p, Action::DropPrev)) if is_punct(p) => {
            let at = visible[visible.len() - 2];
            out.replace_range(at..at + p.len_utf8(), &c.to_string());
        }
        _ => {
            out.insert(q, c);
            let last = visible.len() - 1;
            visible[last] += c.len_utf8();
            visible.insert(last, q);
        }
    }
    true
}

/// Turns straight double quotes inside curly double quotes into single curly quotes.
pub(crate) fn nest_quotes(chars: &mut [char]) {
    let mut depth = 0usize;
    let mut prev = ' ';
    for ch in chars.iter_mut() {
        match *ch {
            '“' => depth += 1,
            '”' => depth = depth.saturating_sub(1),
            '"' if depth > 0 => {
                let opening = prev.is_whitespace() || matches!(prev, '“' | '(' | '[' | '—' | '–');
                *ch = if opening { '‘' } else { '’' };
            }
            _ => {}
        }
        if !crate::csl_case::is_marker(*ch) && !('\u{E000}'..='\u{EFFF}').contains(ch) {
            prev = *ch;
        }
    }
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

/// True when the word being written is a URL. Links are skipped as a whole in HTML; in plain
/// text a full URL keeps its own periods, while a bare `www.` address or `doi:` in a title is
/// ordinary text (`“See doi:10.1000/xyz.”`).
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
    use super::{PunctOptions, nest_quotes};

    fn collapse(s: &str, html: bool) -> String {
        super::collapse(s, html, PunctOptions::default())
    }

    fn us(s: &str, html: bool) -> String {
        let opts = PunctOptions {
            punctuation_in_quote: true,
            space_before_colon: false,
        };
        super::collapse(s, html, opts)
    }

    #[test]
    fn removes_space_before_colon_and_semicolon() {
        assert_eq!(
            collapse("Harvard Business Review 9 : 5–6.", false),
            "Harvard Business Review 9: 5–6."
        );
        assert_eq!(
            collapse("BMJ. 2013 Nov ;27(4):1.", false),
            "BMJ. 2013 Nov;27(4):1."
        );
        assert_eq!(collapse("<i>Review</i> 9 : 5", true), "<i>Review</i> 9: 5");
        // A colon that starts a part, a URL and French spacing stay.
        assert_eq!(collapse("Note : x", false), "Note: x");
        assert_eq!(collapse("see — : x", false), "see — : x");
        let fr = PunctOptions {
            punctuation_in_quote: false,
            space_before_colon: true,
        };
        assert_eq!(super::collapse("Paris : Seuil", false, fr), "Paris : Seuil");
        assert_eq!(collapse("Harper &amp; Row", true), "Harper &amp; Row");
    }

    #[test]
    fn moves_period_and_comma_inside_closing_quote() {
        assert_eq!(
            us("Smith, “Second of Two”.", false),
            "Smith, “Second of Two.”"
        );
        assert_eq!(us("“First”, 12", false), "“First,” 12");
        assert_eq!(us("“Is It Dead?”.", false), "“Is It Dead?”");
        assert_eq!(us("“Done.”.", false), "“Done.”");
        assert_eq!(us("<i>“Title”</i>. Next", true), "<i>“Title.”</i> Next");
        // Only for locales that ask for it, and never after an apostrophe.
        assert_eq!(collapse("“Title”.", false), "“Title”.");
        assert_eq!(us("the firms’.", false), "the firms’.");
    }

    #[test]
    fn nests_straight_quotes_inside_curly_ones() {
        let run = |s: &str| {
            let mut c: Vec<char> = s.chars().collect();
            nest_quotes(&mut c);
            c.into_iter().collect::<String>()
        };
        assert_eq!(run(r#"“The "Real" NHS.” x"#), "“The ‘Real’ NHS.” x");
        assert_eq!(run(r#"“"Real" Data”"#), "“‘Real’ Data”");
        assert_eq!(run(r#"The "Real" NHS"#), r#"The "Real" NHS"#);
    }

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
        assert_eq!(
            collapse("“Is It Dead?,” Review", false),
            "“Is It Dead?” Review"
        );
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
        assert_eq!(
            collapse("“See doi:10.1/x..” b", false),
            "“See doi:10.1/x.” b"
        );
        assert_eq!(
            collapse("Notes on www.example.com.. b", false),
            "Notes on www.example.com. b"
        );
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

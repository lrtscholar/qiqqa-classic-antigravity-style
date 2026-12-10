//! CSL 1.0.2 text-case transforms that read rich text the way citeproc-js does.
//!
//! hayagriva runs its own case folder over field values. It sees the private-use marks that
//! carry rich text (see `csl_rich_text`) as letters, so a word after `<i>` or `<sub>` is
//! lowercased, and it lowercases every non-initial letter in title case (`H2O` becomes `H2o`,
//! `And` after a comma stays capitalised). This module computes, for each field value, what
//! hayagriva would write under each `text-case` and what the CSL specification asks for, so
//! the rendered output can be corrected after the fact:
//!
//! - marks are transparent: they neither start nor split a word;
//! - letters inside `<sub>`, `<sup>`, small caps and `nocase` spans never change case;
//! - title case only capitalises lowercase words, keeps mixed and uppercase words, and
//!   lowercases stop words unless they are first, last or follow a colon (or `?`, `!`);
//! - title case is left out for items whose `language` is not English, as the spec says.

use hayagriva::lang::{Case, SentenceCase, TitleCase};

/// The CSL 1.0.2 stop words (lowercase).
const STOP_WORDS: [&str; 26] = [
    "a", "an", "and", "as", "at", "but", "by", "down", "for", "from", "in", "into", "nor", "of",
    "on", "onto", "or", "over", "so", "the", "till", "to", "up", "via", "with", "yet",
];

/// The text-case values hayagriva can apply, most common in styles first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TextCase {
    Title,
    Sentence,
    CapitalizeFirst,
    CapitalizeAll,
    Upper,
    Lower,
}

const ALL_CASES: [TextCase; 6] = [
    TextCase::Title,
    TextCase::Sentence,
    TextCase::CapitalizeFirst,
    TextCase::CapitalizeAll,
    TextCase::Upper,
    TextCase::Lower,
];

fn hayagriva_case(c: TextCase) -> Case {
    match c {
        TextCase::Title => Case::Title(TitleCase::default()),
        TextCase::Sentence => Case::Sentence(SentenceCase::default()),
        TextCase::CapitalizeFirst => Case::FirstUpper,
        TextCase::CapitalizeAll => Case::AllUpper,
        TextCase::Upper => Case::Uppercase,
        TextCase::Lower => Case::Lowercase,
    }
}

fn is_mark(c: char) -> bool {
    ('\u{E000}'..='\u{EFFF}').contains(&c)
}

/// Marks that open or close a span whose letters keep their case: sup, sub, small caps and
/// nocase (any nocase opening mark, closed by U+E0FF).
fn protect_delta(c: char) -> i32 {
    match c {
        '\u{E004}' | '\u{E006}' | '\u{E008}' => 1,
        '\u{E005}' | '\u{E007}' | '\u{E009}' | '\u{E0FF}' => -1,
        c if ('\u{E100}'..='\u{EFFF}').contains(&c) => 1,
        _ => 0,
    }
}

/// One character with whether its case may change.
#[derive(Clone, Copy)]
struct Ch {
    c: char,
    free: bool,
}

fn chars_of(s: &str) -> Vec<Ch> {
    let mut depth = 0i32;
    s.chars()
        .map(|c| {
            let d = protect_delta(c);
            if d > 0 {
                depth += 1;
            }
            let free = depth == 0 && !is_mark(c);
            if d < 0 {
                depth = (depth - 1).max(0);
            }
            Ch { c, free }
        })
        .collect()
}

fn to_string(chars: &[Ch]) -> String {
    chars.iter().map(|c| c.c).collect()
}

fn set_upper(ch: &mut Ch) {
    if ch.free && ch.c.is_lowercase() {
        let mut up = ch.c.to_uppercase();
        if let (Some(u), None) = (up.next(), up.next()) {
            ch.c = u;
        }
    }
}

fn set_lower(ch: &mut Ch) {
    if ch.free && ch.c.is_uppercase() {
        let mut low = ch.c.to_lowercase();
        if let (Some(l), None) = (low.next(), low.next()) {
            ch.c = l;
        }
    }
}

/// A word: a run of non-space characters (marks are part of the word they sit in).
struct Word {
    start: usize,
    end: usize,
}

fn words(chars: &[Ch]) -> Vec<Word> {
    let mut out = Vec::new();
    let mut start = None;
    for (i, ch) in chars.iter().enumerate() {
        if ch.c.is_whitespace() {
            if let Some(s) = start.take() {
                out.push(Word { start: s, end: i });
            }
        } else if start.is_none() {
            start = Some(i);
        }
    }
    if let Some(s) = start {
        out.push(Word {
            start: s,
            end: chars.len(),
        });
    }
    out
}

/// Parts of a word split at hyphens and dashes (`self-organising` has two parts).
fn parts(chars: &[Ch], w: &Word) -> Vec<Word> {
    let mut out = Vec::new();
    let mut s = w.start;
    for (i, ch) in chars.iter().enumerate().take(w.end).skip(w.start) {
        if matches!(ch.c, '-' | '–' | '—') {
            if i > s {
                out.push(Word { start: s, end: i });
            }
            s = i + 1;
        }
    }
    if w.end > s {
        out.push(Word {
            start: s,
            end: w.end,
        });
    }
    out
}

#[derive(PartialEq, Eq)]
enum WordKind {
    Lower,
    Upper,
    Mixed,
    NoLetters,
}

fn kind(chars: &[Ch], w: &Word) -> WordKind {
    let (mut lo, mut up) = (false, false);
    for ch in &chars[w.start..w.end] {
        if ch.free {
            lo |= ch.c.is_lowercase();
            up |= ch.c.is_uppercase();
        }
    }
    match (lo, up) {
        (true, false) => WordKind::Lower,
        (false, true) => WordKind::Upper,
        (true, true) => WordKind::Mixed,
        (false, false) => WordKind::NoLetters,
    }
}

/// Index of the first letter of a word part, if that letter is free and nothing but
/// punctuation or marks comes before it (`(word`, `“word` and `<i>word` qualify).
fn first_letter(chars: &[Ch], w: &Word) -> Option<usize> {
    for (i, &ch) in chars.iter().enumerate().take(w.end).skip(w.start) {
        if ch.c.is_alphanumeric() {
            return (ch.free && ch.c.is_alphabetic()).then_some(i);
        }
        if !is_mark(ch.c) && !matches!(ch.c, '(' | '[' | '“' | '‘' | '"' | '\'' | '«' | '¿' | '¡')
        {
            return None;
        }
    }
    None
}

/// The letters of a word part, lowercased, for the stop-word test.
fn core_lower(chars: &[Ch], w: &Word) -> String {
    chars[w.start..w.end]
        .iter()
        .filter(|c| c.c.is_alphabetic())
        .flat_map(|c| c.c.to_lowercase())
        .collect()
}

fn ends_clause(chars: &[Ch], w: &Word) -> bool {
    chars[w.start..w.end]
        .iter()
        .rev()
        .find(|c| !is_mark(c.c) && !matches!(c.c, '”' | '’' | '"' | '\'' | ')' | ']'))
        .is_some_and(|c| matches!(c.c, ':' | '?' | '!'))
}

fn is_uppercase_string(chars: &[Ch]) -> bool {
    let mut any_upper = false;
    for ch in chars.iter().filter(|c| c.free) {
        if ch.c.is_lowercase() {
            return false;
        }
        any_upper |= ch.c.is_uppercase();
    }
    any_upper
}

fn title_case(chars: &mut [Ch]) {
    let upper_string = is_uppercase_string(chars);
    let ws = words(chars);
    let n = ws.len();
    let mut after_colon = false;
    for (wi, w) in ws.iter().enumerate() {
        let edge = wi == 0 || wi + 1 == n || after_colon;
        after_colon = ends_clause(chars, w);
        for (pi, p) in parts(chars, w).iter().enumerate() {
            let k = kind(chars, p);
            if upper_string {
                // Every word keeps its first capital; the rest is lowercased.
                let first = first_letter(chars, p);
                for (i, ch) in chars.iter_mut().enumerate().take(p.end).skip(p.start) {
                    if Some(i) != first {
                        set_lower(ch);
                    }
                }
            }
            let stop = STOP_WORDS.contains(&core_lower(chars, p).as_str());
            let part_edge = edge && pi == 0;
            if stop && !part_edge {
                // Lowercase stop words, but leave a capital single letter ("Vitamin A",
                // "Type A") alone unless the whole title was in capitals.
                let len = p.end - p.start;
                if upper_string || k == WordKind::Lower || (k == WordKind::Mixed && len > 1) {
                    chars[p.start..p.end].iter_mut().for_each(set_lower);
                }
                continue;
            }
            if let Some(i) = first_letter(chars, p).filter(|_| upper_string || k == WordKind::Lower)
            {
                set_upper(&mut chars[i]);
            }
        }
    }
}

fn sentence_case(chars: &mut [Ch]) {
    if is_uppercase_string(chars) {
        let mut first = true;
        for ch in chars.iter_mut().filter(|c| c.free && c.c.is_alphabetic()) {
            if first {
                first = false;
            } else {
                set_lower(ch);
            }
        }
        return;
    }
    capitalize_first(chars);
}

fn capitalize_first(chars: &mut [Ch]) {
    let ws = words(chars);
    if let Some(i) = ws
        .first()
        .filter(|w| kind(chars, w) == WordKind::Lower)
        .and_then(|w| first_letter(chars, w))
    {
        set_upper(&mut chars[i]);
    }
}

fn capitalize_all(chars: &mut [Ch]) {
    for w in words(chars) {
        if let Some(i) = Some(&w)
            .filter(|w| kind(chars, w) == WordKind::Lower)
            .and_then(|w| first_letter(chars, w))
        {
            set_upper(&mut chars[i]);
        }
    }
}

/// Applies a CSL text case to an encoded value (rich text as marks).
pub(crate) fn apply(case: TextCase, s: &str, english: bool) -> String {
    let mut chars = chars_of(s);
    match case {
        TextCase::Title if english => title_case(&mut chars),
        TextCase::Title => {}
        TextCase::Sentence => sentence_case(&mut chars),
        TextCase::CapitalizeFirst => capitalize_first(&mut chars),
        TextCase::CapitalizeAll => capitalize_all(&mut chars),
        TextCase::Upper => chars.iter_mut().for_each(set_upper),
        TextCase::Lower => chars.iter_mut().for_each(set_lower),
    }
    to_string(&chars)
}

/// Pairs of (what hayagriva writes, what CSL asks for) for one item, longest first.
#[derive(Debug, Default, Clone)]
pub(crate) struct CaseFixes(Vec<(String, String)>);

impl CaseFixes {
    /// Collects the fixes for every string in an encoded CSL-JSON item.
    pub(crate) fn for_item(item: &serde_json::Value) -> Self {
        let english = item
            .get("language")
            .and_then(|l| l.as_str())
            .map(|l| {
                let l = l.trim().to_ascii_lowercase();
                l.is_empty() || l.starts_with("en")
            })
            .unwrap_or(true);
        let mut values = Vec::new();
        collect_strings(item, &mut values);
        let mut fixes: Vec<(String, String)> = Vec::new();
        for v in values {
            let v = v.trim();
            if v.chars().filter(|c| c.is_alphabetic()).take(2).count() < 2 {
                continue;
            }
            let pairs: Vec<(String, String)> = ALL_CASES
                .iter()
                .map(|&case| (hayagriva_case(case).transform(v), apply(case, v, english)))
                .collect();
            // Only text hayagriva actually changed can be recognised in the output. When two
            // cases give the same text (title and capitalize-all both write "Past, And
            // Future"), the more common one, earlier in `ALL_CASES`, decides; a later case
            // never adds a fix for text an earlier one has claimed.
            let mut claimed: Vec<&String> = Vec::new();
            for (theirs, ours) in &pairs {
                if theirs == v || theirs.is_empty() || claimed.contains(&theirs) {
                    continue;
                }
                claimed.push(theirs);
                if theirs != ours && !fixes.iter().any(|f| &f.0 == theirs) {
                    fixes.push((theirs.clone(), ours.clone()));
                }
            }
        }
        fixes.sort_by_key(|f| std::cmp::Reverse(f.0.len()));
        Self(fixes)
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Rewrites every place in a text run where hayagriva's version of a value appears.
    pub(crate) fn fix(&self, text: &mut String) {
        for (theirs, ours) in &self.0 {
            if text.contains(theirs.as_str()) {
                *text = text.replace(theirs.as_str(), ours);
            }
        }
    }

    pub(crate) fn extend(&mut self, other: &CaseFixes) {
        for f in &other.0 {
            if !self.0.iter().any(|x| x.0 == f.0) {
                self.0.push(f.clone());
            }
        }
        self.0.sort_by_key(|f| std::cmp::Reverse(f.0.len()));
    }
}

fn collect_strings<'a>(v: &'a serde_json::Value, out: &mut Vec<&'a str>) {
    match v {
        serde_json::Value::String(s) => out.push(s),
        serde_json::Value::Array(a) => a.iter().for_each(|x| collect_strings(x, out)),
        serde_json::Value::Object(o) => {
            for (k, x) in o {
                if !matches!(k.as_str(), "id" | "URL" | "DOI" | "type" | "language") {
                    collect_strings(x, out);
                }
            }
        }
        _ => {}
    }
}

/// Applies the fixes to every text run of rendered output (links are left alone).
pub(crate) fn fix_children(c: &mut hayagriva::ElemChildren, fixes: &CaseFixes) {
    if fixes.is_empty() {
        return;
    }
    for child in c.0.iter_mut() {
        match child {
            hayagriva::ElemChild::Text(t) => fixes.fix(&mut t.text),
            hayagriva::ElemChild::Elem(e) => fix_children(&mut e.children, fixes),
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::csl_rich_text::RichText;

    fn title(s: &str) -> String {
        let mut r = RichText::default();
        let e = r.encode(s);
        r.decode_text(&apply(TextCase::Title, &e, true))
    }

    #[test]
    fn title_case_follows_csl() {
        assert_eq!(
            title("Organizational ambidexterity: Past, present, and future"),
            "Organizational Ambidexterity: Past, Present, and Future"
        );
        assert_eq!(title("the role of the firm"), "The Role of the Firm");
        assert_eq!(
            title("a theory of: the state of play"),
            "A Theory of: The State of Play"
        );
        assert_eq!(title("what it is for"), "What It Is For");
        assert_eq!(
            title("mRNA and the iPhone in H2O"),
            "mRNA and the iPhone in H2O"
        );
        assert_eq!(title("self-organising teams"), "Self-Organising Teams");
        assert_eq!(
            title("Past, Present, And Future"),
            "Past, Present, and Future"
        );
        assert_eq!(
            title("vitamin A and type A people"),
            "Vitamin A and Type A People"
        );
        assert_eq!(title("THE ROLE OF THE FIRM"), "The Role of the Firm");
    }

    #[test]
    fn rich_text_is_transparent_and_protected() {
        assert_eq!(title("first of <i>two</i>"), "First of Two");
        assert_eq!(title("First of <i>Two</i>"), "First of Two");
        assert_eq!(title("a chapter <b>title</b>"), "A Chapter Title");
        assert_eq!(title("why H<sub>2</sub>O"), "Why H2O");
        assert_eq!(title("about <sc>nasa</sc>"), "About nasa");
        assert_eq!(
            title(r#"the <span class="nocase">eBay</span> case"#),
            "The eBay Case"
        );
        let mut r = RichText::default();
        let e = r.encode("why H<sub>2</sub>o and <sc>Nasa</sc>");
        let up = apply(TextCase::Upper, &e, true);
        assert_eq!(r.decode_text(&up), "WHY H2O AND Nasa");
        let low = apply(TextCase::Lower, &e, true);
        assert_eq!(r.decode_text(&low), "why h2o and Nasa");
    }

    #[test]
    fn sentence_and_capitalize_cases() {
        let s = |c, x: &str| apply(c, x, true);
        assert_eq!(
            s(TextCase::Sentence, "THE ROLE OF FIRMS"),
            "The role of firms"
        );
        assert_eq!(
            s(TextCase::Sentence, "the Role of Firms"),
            "The Role of Firms"
        );
        assert_eq!(
            s(TextCase::CapitalizeFirst, "eBay and more"),
            "eBay and more"
        );
        assert_eq!(
            s(TextCase::CapitalizeFirst, "ebay and more"),
            "Ebay and more"
        );
        assert_eq!(s(TextCase::CapitalizeAll, "a b of c"), "A B Of C");
        // Title case is English only.
        assert_eq!(
            apply(TextCase::Title, "la vie en rose", false),
            "la vie en rose"
        );
    }

    #[test]
    fn fixes_list_what_hayagriva_gets_wrong() {
        let mut r = RichText::default();
        let mut item = serde_json::json!({"id": "x", "title": "First of <i>Two</i>"});
        r.encode_value(&mut item);
        let fixes = CaseFixes::for_item(&item);
        assert!(!fixes.is_empty());
        let mut theirs =
            Case::Title(TitleCase::default()).transform(item["title"].as_str().unwrap());
        fixes.fix(&mut theirs);
        assert_eq!(r.decode_text(&theirs), "First of Two");
    }
}

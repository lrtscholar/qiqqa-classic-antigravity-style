//! CSL 1.0.2 text-case transforms that read rich text the way citeproc-js does.
//!
//! hayagriva cases text piece by piece while it renders and reads the private-use marks that
//! carry rich text (see `csl_rich_text`) as letters. So `csl_style_prep` takes every
//! `text-case` away from the engine and wraps the text it applied to in a pair of invisible
//! markers; `apply_marked` then cases each marked span here, as a whole:
//!
//! - marks are transparent: they neither start nor split a word;
//! - letters inside `<sub>`, `<sup>`, small caps and `nocase` spans never change case;
//! - title case only capitalises lowercase words, keeps words that already hold a capital
//!   (unless the whole string is in capitals), and lowercases stop words (articles,
//!   conjunctions and prepositions) unless they are first, last or follow a colon (or `?`,
//!   `!`); hyphenated compounds are cased part by part;
//! - abbreviations and addresses (`i.e.`, `www.example.com`, `doi:10.1/x`, `et al.`, `etc.`)
//!   are left as typed;
//! - title case is left out for items that are not in English, as the spec says.

/// Words title case keeps in lowercase inside a title (lowercase, letters only): the CSL
/// 1.0.2 stop words plus the other common English prepositions, as Chicago and MLA ask.
const STOP_WORDS: &[&str] = &[
    // CSL 1.0.2
    "a",
    "an",
    "and",
    "as",
    "at",
    "but",
    "by",
    "down",
    "for",
    "from",
    "in",
    "into",
    "nor",
    "of",
    "on",
    "onto",
    "or",
    "over",
    "so",
    "the",
    "till",
    "to",
    "up",
    "via",
    "with",
    "yet",
    // Other prepositions
    "about",
    "above",
    "across",
    "after",
    "against",
    "along",
    "amid",
    "amidst",
    "among",
    "amongst",
    "around",
    "before",
    "behind",
    "below",
    "beneath",
    "beside",
    "besides",
    "between",
    "beyond",
    "despite",
    "during",
    "except",
    "inside",
    "outside",
    "per",
    "than",
    "through",
    "throughout",
    "toward",
    "towards",
    "under",
    "underneath",
    "until",
    "unto",
    "upon",
    "versus",
    "vs",
    "within",
    "without",
];

/// The text-case values of CSL 1.0.2.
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

/// First of the Unicode tag characters used as markers (U+E0020..U+E007F): invisible, never
/// letters or spaces, and ignored by collation.
const MARKER_BASE: u32 = 0xE0020;
const MARKER_SLOTS: u32 = 48;

/// The opening and closing marker for the `n`-th cased text of a style. Markers repeat after a
/// few uses; only adjacent identical markers could be merged by the engine, and nested texts
/// never share `n`.
pub(crate) fn marker_pair(n: usize, case: TextCase) -> (char, char) {
    let kind = ALL_CASES.iter().position(|c| *c == case).unwrap_or(0) as u32;
    let round = (n as u32) % (MARKER_SLOTS / 6);
    let slot = round * 6 + kind;
    let open = char::from_u32(MARKER_BASE + 2 * slot).unwrap_or('\u{E0020}');
    let close = char::from_u32(MARKER_BASE + 2 * slot + 1).unwrap_or('\u{E0021}');
    (open, close)
}

/// True for a marker character.
pub(crate) fn is_marker(c: char) -> bool {
    (MARKER_BASE..MARKER_BASE + 2 * MARKER_SLOTS).contains(&(c as u32))
}

/// Whether a marker opens a span, and the case it asks for.
fn decode_marker(c: char) -> Option<(bool, TextCase)> {
    if !is_marker(c) {
        return None;
    }
    let off = c as u32 - MARKER_BASE;
    let kind = ((off / 2) % 6) as usize;
    Some((off.is_multiple_of(2), ALL_CASES[kind]))
}

fn is_mark(c: char) -> bool {
    ('\u{E000}'..='\u{EFFF}').contains(&c) || is_marker(c)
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

/// True when every free letter is a capital and there are at least two words with letters (a
/// lone acronym such as `NHS` or `SMJ` is not a title written in capitals).
fn is_uppercase_string(chars: &[Ch]) -> bool {
    let mut any_upper = false;
    for ch in chars.iter().filter(|c| c.free) {
        if ch.c.is_lowercase() {
            return false;
        }
        any_upper |= ch.c.is_uppercase();
    }
    any_upper
        && words(chars)
            .iter()
            .filter(|w| chars[w.start..w.end].iter().any(|c| c.c.is_alphabetic()))
            .count()
            > 1
}

/// The raw text of a word part, marks left out.
fn raw(chars: &[Ch], w: &Word) -> String {
    chars[w.start..w.end]
        .iter()
        .filter(|c| !is_mark(c.c))
        .map(|c| c.c)
        .collect()
}

/// Words title case leaves exactly as typed: addresses, DOIs and dotted abbreviations
/// (`www.example.com`, `doi:10.1/x`, `i.e.`, `e.g.`) and `etc.`.
fn keep_as_typed(word: &str) -> bool {
    let cs: Vec<char> = word.chars().collect();
    let inner = |i: usize| {
        i > 0 && i + 1 < cs.len() && cs[i - 1].is_alphanumeric() && cs[i + 1].is_alphanumeric()
    };
    word.contains("://")
        || word.contains('@')
        || cs
            .iter()
            .enumerate()
            .any(|(i, &c)| matches!(c, '.' | ':' | '/') && inner(i))
        || word
            .trim_matches(|c: char| !c.is_alphanumeric())
            .eq_ignore_ascii_case("etc")
}

fn is_stop_word(core: &str, raw: &str) -> bool {
    // A bare "v" is a letter ("Type V"); "v." is "versus".
    STOP_WORDS.contains(&core) || (core == "v" && raw.trim_end_matches([',', ';']).ends_with("v."))
}

fn title_case(chars: &mut [Ch]) {
    let upper_string = is_uppercase_string(chars);
    let ws = words(chars);
    let n = ws.len();
    let raws: Vec<String> = ws.iter().map(|w| raw(chars, w)).collect();
    let mut after_colon = false;
    for (wi, w) in ws.iter().enumerate() {
        let first = wi == 0 || after_colon;
        let last = wi + 1 == n;
        after_colon = ends_clause(chars, w);
        let word = &raws[wi];
        // "et al." stays as typed, and so do addresses and dotted abbreviations.
        let et_al = (word == "et" && raws.get(wi + 1).is_some_and(|r| r.starts_with("al.")))
            || (word.starts_with("al.") && wi > 0 && raws[wi - 1] == "et");
        if et_al || keep_as_typed(word) {
            continue;
        }
        let ps = parts(chars, w);
        let np = ps.len();
        for (pi, p) in ps.iter().enumerate() {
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
            let stop = is_stop_word(&core_lower(chars, p), &raw(chars, p));
            let part_edge = (first && pi == 0) || (last && pi + 1 == np);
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

/// Cases every marked span of rendered output (see `csl_style_prep`) and removes the markers.
/// `english` says whether title case applies to a span, given its text.
pub(crate) fn apply_marked(c: &mut hayagriva::ElemChildren, english: &dyn Fn(&str) -> bool) {
    edit_runs(c, |chars| {
        // Spans are cased innermost first; each opening marker waits for its closing one.
        let mut open: Vec<(usize, TextCase)> = Vec::new();
        for i in 0..chars.len() {
            match decode_marker(chars[i]) {
                Some((true, case)) => open.push((i, case)),
                Some((false, case)) => {
                    let Some(at) = open.iter().rposition(|o| o.1 == case) else {
                        continue;
                    };
                    let (start, _) = open.remove(at);
                    open.truncate(at);
                    let span: String = chars[start + 1..i].iter().collect();
                    let cased = apply(case, &span, english(&span));
                    for (slot, ch) in chars[start + 1..i].iter_mut().zip(cased.chars()) {
                        *slot = ch;
                    }
                }
                None => {}
            }
        }
    });
}

/// Runs `f` over the text of all text runs of rendered output, joined (link texts are left
/// out). `f` may change characters but not their number; markers are dropped afterwards.
pub(crate) fn edit_runs(c: &mut hayagriva::ElemChildren, f: impl FnOnce(&mut [char])) {
    fn collect<'a>(c: &'a mut hayagriva::ElemChildren, out: &mut Vec<&'a mut String>) {
        for child in c.0.iter_mut() {
            match child {
                hayagriva::ElemChild::Text(t) => out.push(&mut t.text),
                hayagriva::ElemChild::Elem(e) => collect(&mut e.children, out),
                _ => {}
            }
        }
    }
    let mut runs: Vec<&mut String> = Vec::new();
    collect(c, &mut runs);
    let mut chars: Vec<char> = Vec::new();
    let mut owner: Vec<usize> = Vec::new();
    for (ri, r) in runs.iter().enumerate() {
        for ch in r.chars() {
            chars.push(ch);
            owner.push(ri);
        }
    }
    f(&mut chars);
    for r in runs.iter_mut() {
        r.clear();
    }
    for (ch, ri) in chars.into_iter().zip(owner) {
        if !is_marker(ch) {
            runs[ri].push(ch);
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
}

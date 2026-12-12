//! CSL-JSON rich text in item fields (`<i>`, `<b>`, `<sup>`, `<sub>`, small caps and
//! `<span class="nocase">`), as Zotero and citeproc-js read it.
//!
//! hayagriva takes field values as plain text, so the markup is swapped for private-use
//! characters before rendering (they pass through formatting and case changes untouched), and
//! turned back into HTML tags, or dropped for plain text, afterwards. Text inside `nocase` is
//! put back exactly as written, so a style's title or sentence case cannot change it.

/// Opening and closing marks for each formatting kind (Unicode private use area).
/// (opening mark, closing mark, opening tag, closing tag). Small caps use the same class as
/// the style's own small caps (the window adds an inline style when copying for word processors).
const MARKS: [(char, char, &str, &str); 5] = [
    ('\u{E000}', '\u{E001}', "<i>", "</i>"),
    ('\u{E002}', '\u{E003}', "<b>", "</b>"),
    ('\u{E004}', '\u{E005}', "<sup>", "</sup>"),
    ('\u{E006}', '\u{E007}', "<sub>", "</sub>"),
    ('\u{E008}', '\u{E009}', "<span class=\"csl-sc\">", "</span>"),
];
/// Italic text inside italic text is set roman (the window adds an inline style when copying).
const ROMAN_OPEN: &str = "<span class=\"csl-roman\">";
const ROMAN_CLOSE: &str = "</span>";
const NOCASE_CLOSE: char = '\u{E0FF}';
const NOCASE_FIRST: u32 = 0xE100;
const NOCASE_LAST: u32 = 0xEFFF;

fn is_mark(c: char) -> bool {
    ('\u{E000}'..='\u{EFFF}').contains(&c)
}

/// The text of each `nocase` span (with its own formatting marks), by index.
#[derive(Debug, Default, Clone)]
pub(crate) struct RichText {
    nocase: Vec<String>,
}

#[derive(Clone, Copy)]
enum Open {
    Format(usize),
    NoCase,
    /// A `<span>` that is neither small caps nor nocase: its tags are dropped.
    Plain,
}

/// One CSL rich-text tag found in a field value.
struct Tag {
    start: usize,
    end: usize,
    close: bool,
    /// Pairing class: `i` (and `em`), `b` (and `strong`), `sup`, `sub`, `sc` or `span`.
    class: &'static str,
    /// What an opening tag starts (unused for closing tags).
    open: Open,
    matched: bool,
}

/// The class and kind of the text between `<` and `>`, or `None` when it is not a CSL tag.
/// Only exact lower-case tags are markup, as in citeproc-js: `< b >` (as in `a < b > c`) and
/// `<I>` stay literal.
fn tag_info(tag: &str) -> Option<(bool, &'static str, Open)> {
    if tag.is_empty() || tag.starts_with(char::is_whitespace) || tag.ends_with(char::is_whitespace)
    {
        return None;
    }
    if let Some(name) = tag.strip_prefix('/') {
        let class = match name {
            "i" | "em" => "i",
            "b" | "strong" => "b",
            "sup" => "sup",
            "sub" => "sub",
            "sc" => "sc",
            "span" => "span",
            _ => return None,
        };
        return Some((true, class, Open::Plain));
    }
    Some(match tag {
        "i" | "em" => (false, "i", Open::Format(0)),
        "b" | "strong" => (false, "b", Open::Format(1)),
        "sup" => (false, "sup", Open::Format(2)),
        "sub" => (false, "sub", Open::Format(3)),
        "sc" => (false, "sc", Open::Format(4)),
        t if t == "span"
            || t.strip_prefix("span")
                .is_some_and(|r| r.starts_with(char::is_whitespace)) =>
        {
            let compact: String = t
                .to_ascii_lowercase()
                .chars()
                .filter(|c| !c.is_whitespace())
                .collect();
            let kind = if compact.contains("class=\"nocase\"") || compact.contains("class='nocase'")
            {
                Open::NoCase
            } else if compact.contains("font-variant:small-caps") {
                Open::Format(4)
            } else {
                Open::Plain
            };
            (false, "span", kind)
        }
        _ => return None,
    })
}

/// The CSL rich-text tags in a value. A `<` whose candidate tag holds another `<` (as in
/// `1 < 2 <i>`) is literal, and scanning goes on from the next character. An opening tag is
/// markup only when a closing tag of its class follows it (`use the <b> tag` stays literal).
/// The desktop reader (apps/desktop/src/csl_latex.ts `scanTags`) reads tags the same way.
fn scan_tags(s: &str) -> Vec<Tag> {
    let mut tags = Vec::new();
    let mut i = 0;
    while let Some(lt) = s[i..].find('<').map(|p| p + i) {
        let Some(gt) = s[lt + 1..].find('>').map(|p| p + lt + 1) else {
            break;
        };
        let inner = &s[lt + 1..gt];
        if inner.contains('<') {
            i = lt + 1;
            continue;
        }
        if let Some((close, class, open)) = tag_info(inner) {
            tags.push(Tag {
                start: lt,
                end: gt + 1,
                close,
                class,
                open,
                matched: close,
            });
        }
        i = gt + 1;
    }
    // Pair each opening tag with the next unpaired closing tag of its class.
    let mut open: Vec<(&'static str, Vec<usize>)> = Vec::new();
    for idx in 0..tags.len() {
        let class = tags[idx].class;
        let pos = match open.iter().position(|(c, _)| *c == class) {
            Some(p) => p,
            None => {
                open.push((class, Vec::new()));
                open.len() - 1
            }
        };
        if !tags[idx].close {
            open[pos].1.push(idx);
        } else if let Some(o) = open[pos].1.pop() {
            tags[o].matched = true;
        }
    }
    tags
}

impl RichText {
    /// Replaces rich-text markup in one field value with marks. Tags that are not CSL rich text,
    /// and unmatched tags, stay as literal text (and are escaped on output).
    pub(crate) fn encode(&mut self, s: &str) -> String {
        if !s.contains('<') {
            return s.chars().filter(|c| !is_mark(*c)).collect();
        }
        let mut out = String::with_capacity(s.len());
        let mut stack: Vec<(Open, usize, &'static str)> = Vec::new();
        let mut i = 0;
        for t in scan_tags(s) {
            out.extend(s[i..t.start].chars().filter(|c| !is_mark(*c)));
            let consumed = if t.close {
                match stack.last() {
                    Some((_, _, class)) if *class == t.class => {
                        if let Some((open, start, _)) = stack.pop() {
                            self.finish(&mut out, open, start);
                        }
                        true
                    }
                    _ => false,
                }
            } else if t.matched {
                if let Open::Format(k) = t.open {
                    out.push(MARKS[k].0);
                }
                stack.push((t.open, out.len(), t.class));
                true
            } else {
                false
            };
            if !consumed {
                out.push_str(&s[t.start..t.end]);
            }
            i = t.end;
        }
        out.extend(s[i..].chars().filter(|c| !is_mark(*c)));
        // Close whatever was left open (a closing tag that came out of order) so marks pair up.
        while let Some((open, start, _)) = stack.pop() {
            self.finish(&mut out, open, start);
        }
        out
    }

    fn finish(&mut self, out: &mut String, open: Open, start: usize) {
        match open {
            Open::Format(k) => out.push(MARKS[k].1),
            Open::Plain => {}
            Open::NoCase => {
                let idx = self.nocase.len() as u32;
                let Some(mark) = char::from_u32(NOCASE_FIRST + idx)
                    .filter(|_| NOCASE_FIRST + idx <= NOCASE_LAST)
                else {
                    return; // Too many spans: the text stays, unprotected.
                };
                let inner = out.split_off(start);
                self.nocase.push(inner.clone());
                out.push(mark);
                out.push_str(&inner);
                out.push(NOCASE_CLOSE);
            }
        }
    }

    /// Encodes every string in a CSL-JSON item (names and dates included).
    pub(crate) fn encode_value(&mut self, v: &mut serde_json::Value) {
        match v {
            serde_json::Value::String(s) => {
                if s.contains('<') || s.chars().any(is_mark) {
                    *s = self.encode(s);
                }
            }
            serde_json::Value::Array(a) => a.iter_mut().for_each(|x| self.encode_value(x)),
            serde_json::Value::Object(o) => {
                for (k, x) in o.iter_mut() {
                    // Ids and URLs are matched or linked, never shown as rich text.
                    if k != "id" && k != "URL" && k != "DOI" {
                        self.encode_value(x);
                    }
                }
            }
            _ => {}
        }
    }

    /// Puts each nocase span's original text back between its marks.
    fn restore_nocase(&self, s: &str) -> String {
        let mut out = String::with_capacity(s.len());
        let mut chars = s.chars().peekable();
        while let Some(c) = chars.next() {
            let code = c as u32;
            if (NOCASE_FIRST..=NOCASE_LAST).contains(&code) {
                let original = self.nocase.get((code - NOCASE_FIRST) as usize);
                // Skip the (possibly re-cased) text up to the closing mark.
                for x in chars.by_ref() {
                    if x == NOCASE_CLOSE {
                        break;
                    }
                }
                if let Some(o) = original {
                    out.push_str(o);
                }
            } else if c != NOCASE_CLOSE {
                out.push(c);
            }
        }
        out
    }

    /// Turns marks in escaped HTML output into tags.
    pub(crate) fn decode_html(&self, html: &str, escape: impl Fn(&str, &mut String)) -> String {
        if !html.chars().any(is_mark) {
            return html.to_string();
        }
        // Nocase originals are raw text: escape them as they go back in.
        let mut restored = String::with_capacity(html.len());
        let mut chars = html.chars().peekable();
        while let Some(c) = chars.next() {
            let code = c as u32;
            if (NOCASE_FIRST..=NOCASE_LAST).contains(&code) {
                for x in chars.by_ref() {
                    if x == NOCASE_CLOSE {
                        break;
                    }
                }
                if let Some(o) = self.nocase.get((code - NOCASE_FIRST) as usize) {
                    escape(o, &mut restored);
                }
            } else if c != NOCASE_CLOSE {
                restored.push(c);
            }
        }
        let mut out = String::with_capacity(restored.len() + 16);
        // Italics in a field that the style already sets in italics flip back to roman, as
        // CSL asks: track the style's own <i> tags (text is escaped, so every tag is ours)
        // and the italic marks that are open, each recording whether it wrote roman.
        let mut style_italic = 0usize;
        let mut italic_marks: Vec<bool> = Vec::new();
        let mut rest = restored.as_str();
        while let Some(c) = rest.chars().next() {
            if rest.starts_with("<i>") {
                style_italic += 1;
            } else if rest.starts_with("</i>") {
                style_italic = style_italic.saturating_sub(1);
            }
            let italic_now = italic_marks.last().map_or(style_italic > 0, |roman| !roman);
            if c == MARKS[0].0 {
                let roman = italic_now;
                out.push_str(if roman { ROMAN_OPEN } else { MARKS[0].2 });
                italic_marks.push(roman);
            } else if c == MARKS[0].1 {
                let roman = italic_marks.pop().unwrap_or(false);
                out.push_str(if roman { ROMAN_CLOSE } else { MARKS[0].3 });
            } else if let Some(m) = MARKS.iter().find(|m| m.0 == c) {
                out.push_str(m.2);
            } else if let Some(m) = MARKS.iter().find(|m| m.1 == c) {
                out.push_str(m.3);
            } else if !is_mark(c) {
                out.push(c);
            }
            rest = &rest[c.len_utf8()..];
        }
        out
    }

    /// Drops marks from plain-text output (nocase text goes back as written).
    pub(crate) fn decode_text(&self, text: &str) -> String {
        if !text.chars().any(is_mark) {
            return text.to_string();
        }
        self.restore_nocase(text)
            .chars()
            .filter(|c| !is_mark(*c))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn esc(s: &str, out: &mut String) {
        for ch in s.chars() {
            match ch {
                '<' => out.push_str("&lt;"),
                '>' => out.push_str("&gt;"),
                '&' => out.push_str("&amp;"),
                c => out.push(c),
            }
        }
    }

    #[test]
    fn encodes_and_decodes_formatting() {
        let mut r = RichText::default();
        let e = r.encode("First of <i>Two</i> and H<sub>2</sub>O <b>x</b><sup>3</sup>");
        assert!(!e.contains('<'));
        assert_eq!(r.decode_text(&e), "First of Two and H2O x3");
        assert_eq!(
            r.decode_html(&e, esc),
            "First of <i>Two</i> and H<sub>2</sub>O <b>x</b><sup>3</sup>"
        );
        let sc = r.encode(r#"<span style="font-variant: small-caps;">Small</span> caps"#);
        assert_eq!(
            r.decode_html(&sc, esc),
            "<span class=\"csl-sc\">Small</span> caps"
        );
    }

    #[test]
    fn italics_inside_italics_turn_roman() {
        let mut r = RichText::default();
        let e = r.encode("Studies of <i>E. coli</i> growth");
        let styled = format!("<i>{e}</i> and {e}");
        assert_eq!(
            r.decode_html(&styled, esc),
            "<i>Studies of <span class=\"csl-roman\">E. coli</span> growth</i> and Studies of <i>E. coli</i> growth"
        );
        let nested = r.encode("<i>a <i>b</i> c</i>");
        assert_eq!(
            r.decode_html(&nested, esc),
            "<i>a <span class=\"csl-roman\">b</span> c</i>"
        );
    }

    #[test]
    fn nocase_text_survives_case_changes() {
        let mut r = RichText::default();
        let e = r.encode(r#"The <span class="nocase">mRNA</span> of <i>E. coli</i>"#);
        // A style lower-cases the title: the nocase part comes back as written.
        let lowered = e.to_lowercase();
        assert_eq!(r.decode_text(&lowered), "the mRNA of e. coli");
        assert_eq!(r.decode_html(&lowered, esc), "the mRNA of <i>e. coli</i>");
    }

    #[test]
    fn unknown_tags_stay_literal_and_unbalanced_tags_close() {
        let mut r = RichText::default();
        let e = r.encode("a <script>x</script> <i>open");
        assert_eq!(r.decode_html(&e, esc), "a <script>x</script> <i>open");
        assert!(e.contains("<script>"), "left for the escaper: {e}");
        // A stray private-use character in input is dropped, not read as a mark.
        assert_eq!(r.encode("x\u{E000}y"), "xy");
        let mut v = serde_json::json!({"id": "<i>k</i>", "title": "<i>T</i>", "author": [{"family": "<b>F</b>"}]});
        r.encode_value(&mut v);
        assert_eq!(v["id"], "<i>k</i>");
        assert!(!v["title"].as_str().unwrap().contains('<'));
        assert!(!v["author"][0]["family"].as_str().unwrap().contains('<'));
    }
}

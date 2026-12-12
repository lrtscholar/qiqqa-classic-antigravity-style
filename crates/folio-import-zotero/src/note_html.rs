//! Zotero notes are HTML. Folio's notes are Markdown. This is a small, forgiving converter for
//! the HTML a note editor writes: paragraphs, headings, bold/italic/underline/strike, links,
//! lists (nested, ordered or not), block quotes, code, rules, line breaks, images (alt text) and
//! simple tables. Unknown tags keep their text. Scripts and styles are dropped.

#[derive(Debug)]
enum Tok {
    Open(String, Vec<(String, String)>),
    Close(String),
    Text(String),
}

fn decode_entities(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let Some(end) = rest[..rest.len().min(12)].find(';') else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let ent = &rest[1..end];
        let ch = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" | "#39" => Some('\''),
            "nbsp" => Some(' '),
            "ndash" => Some('–'),
            "mdash" => Some('—'),
            "hellip" => Some('…'),
            "lsquo" => Some('‘'),
            "rsquo" => Some('’'),
            "ldquo" => Some('“'),
            "rdquo" => Some('”'),
            _ if ent.starts_with("#x") || ent.starts_with("#X") => {
                u32::from_str_radix(&ent[2..], 16)
                    .ok()
                    .and_then(char::from_u32)
            }
            _ if ent.starts_with('#') => ent[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => {
                out.push(c);
                rest = &rest[end + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn parse_attrs(s: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b'/') {
            i += 1;
        }
        let start = i;
        while i < b.len() && !b[i].is_ascii_whitespace() && b[i] != b'=' && b[i] != b'/' {
            i += 1;
        }
        if start == i {
            i += 1;
            continue;
        }
        let name = s[start..i].to_ascii_lowercase();
        while i < b.len() && b[i].is_ascii_whitespace() {
            i += 1;
        }
        let mut value = String::new();
        if i < b.len() && b[i] == b'=' {
            i += 1;
            while i < b.len() && b[i].is_ascii_whitespace() {
                i += 1;
            }
            if i < b.len() && (b[i] == b'"' || b[i] == b'\'') {
                let q = b[i];
                i += 1;
                let vs = i;
                while i < b.len() && b[i] != q {
                    i += 1;
                }
                value = s[vs..i].to_string();
                i += 1;
            } else {
                let vs = i;
                while i < b.len() && !b[i].is_ascii_whitespace() {
                    i += 1;
                }
                value = s[vs..i].to_string();
            }
        }
        out.push((name, decode_entities(&value)));
    }
    out
}

fn tokenize(html: &str) -> Vec<Tok> {
    let mut toks = Vec::new();
    let mut rest = html;
    while !rest.is_empty() {
        if let Some(stripped) = rest.strip_prefix("<!--") {
            rest = stripped.find("-->").map_or("", |e| &stripped[e + 3..]);
            continue;
        }
        if rest.starts_with('<') {
            let Some(end) = rest.find('>') else {
                toks.push(Tok::Text(decode_entities(rest)));
                break;
            };
            let inner = &rest[1..end];
            rest = &rest[end + 1..];
            if let Some(name) = inner.strip_prefix('/') {
                toks.push(Tok::Close(name.trim().to_ascii_lowercase()));
                continue;
            }
            if inner.starts_with('!') || inner.starts_with('?') {
                continue;
            }
            let name_end = inner
                .find(|c: char| c.is_ascii_whitespace() || c == '/')
                .unwrap_or(inner.len());
            let name = inner[..name_end].to_ascii_lowercase();
            if name == "script" || name == "style" {
                let close = format!("</{name}");
                let lower = rest.to_ascii_lowercase();
                rest = lower
                    .find(&close)
                    .and_then(|i| rest[i..].find('>').map(|j| &rest[i + j + 1..]))
                    .unwrap_or("");
                continue;
            }
            let self_closing = inner.trim_end().ends_with('/');
            toks.push(Tok::Open(name.clone(), parse_attrs(&inner[name_end..])));
            if self_closing {
                toks.push(Tok::Close(name));
            }
        } else {
            let end = rest.find('<').unwrap_or(rest.len());
            toks.push(Tok::Text(decode_entities(&rest[..end])));
            rest = &rest[end..];
        }
    }
    toks
}

struct Md {
    out: String,
    line: String,
    /// List stack: Some(n) for ordered lists (next number), None for bullets.
    lists: Vec<Option<usize>>,
    quote: usize,
    pre: bool,
    links: Vec<String>,
    table_row: Option<Vec<String>>,
    table_rows: usize,
    cell: Option<String>,
}

impl Md {
    fn prefix(&self) -> String {
        let mut p = "> ".repeat(self.quote);
        if !self.lists.is_empty() {
            p.push_str(&"   ".repeat(self.lists.len().saturating_sub(1)));
        }
        p
    }
    fn push_text(&mut self, t: &str) {
        if let Some(c) = self.cell.as_mut() {
            c.push_str(&t.split_whitespace().collect::<Vec<_>>().join(" "));
            return;
        }
        if self.pre {
            for (i, part) in t.split('\n').enumerate() {
                if i > 0 {
                    self.flush_line();
                }
                self.line.push_str(part);
            }
            return;
        }
        let collapsed: String = {
            let mut s = String::new();
            let mut last_space = self.line.is_empty() || self.line.ends_with(' ');
            for ch in t.chars() {
                if ch.is_whitespace() {
                    if !last_space {
                        s.push(' ');
                        last_space = true;
                    }
                } else {
                    s.push(ch);
                    last_space = false;
                }
            }
            s
        };
        self.line.push_str(&collapsed);
    }
    fn flush_line(&mut self) {
        let text = self.line.trim_end().to_string();
        self.line.clear();
        if text.trim().is_empty() && !self.pre {
            return;
        }
        let p = self.prefix();
        self.out.push_str(&p);
        self.out
            .push_str(if self.pre { &text } else { text.trim_start() });
        self.out.push('\n');
    }
    fn block_break(&mut self) {
        self.flush_line();
        if !self.out.is_empty() && !self.out.ends_with("\n\n") && self.lists.is_empty() {
            let q = "> ".repeat(self.quote);
            self.out.push_str(q.trim_end());
            self.out.push('\n');
        }
    }
}

/// Converts a note's HTML to Markdown.
pub fn html_to_markdown(html: &str) -> String {
    let mut md = Md {
        out: String::new(),
        line: String::new(),
        lists: Vec::new(),
        quote: 0,
        pre: false,
        links: Vec::new(),
        table_row: None,
        table_rows: 0,
        cell: None,
    };
    for tok in tokenize(html) {
        match tok {
            Tok::Text(t) => md.push_text(&t),
            Tok::Open(name, attrs) => {
                let attr = |k: &str| {
                    attrs
                        .iter()
                        .find(|(n, _)| n == k)
                        .map(|(_, v)| v.clone())
                        .unwrap_or_default()
                };
                match name.as_str() {
                    "p" | "div" | "section" | "article" => md.block_break(),
                    "br" => {
                        if md.pre {
                            md.flush_line();
                        } else {
                            md.line.push('\\');
                            md.flush_line();
                        }
                    }
                    "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                        md.block_break();
                        let n = name[1..].parse::<usize>().unwrap_or(1);
                        md.line.push_str(&"#".repeat(n));
                        md.line.push(' ');
                    }
                    "strong" | "b" => md.push_text("**"),
                    "em" | "i" => md.push_text("*"),
                    "s" | "del" | "strike" => md.push_text("~~"),
                    "code" if !md.pre => md.push_text("`"),
                    "pre" => {
                        md.block_break();
                        md.out.push_str(&md.prefix());
                        md.out.push_str("```\n");
                        md.pre = true;
                    }
                    "blockquote" => {
                        md.block_break();
                        md.quote += 1;
                    }
                    "ul" => {
                        md.flush_line();
                        md.lists.push(None);
                    }
                    "ol" => {
                        md.flush_line();
                        let start = attr("start").parse::<usize>().unwrap_or(1);
                        md.lists.push(Some(start));
                    }
                    "li" => {
                        md.flush_line();
                        let marker = match md.lists.last_mut() {
                            Some(Some(n)) => {
                                let m = format!("{n}. ");
                                *n += 1;
                                m
                            }
                            _ => "- ".to_string(),
                        };
                        md.line.push_str(&marker);
                    }
                    "a" => {
                        md.links.push(attr("href"));
                        md.push_text("[");
                    }
                    "img" => {
                        let alt = attr("alt");
                        md.push_text(&format!(
                            "[image{}]",
                            if alt.is_empty() {
                                String::new()
                            } else {
                                format!(": {alt}")
                            }
                        ));
                    }
                    "hr" => {
                        md.block_break();
                        md.out.push_str("---\n\n");
                    }
                    "tr" => {
                        md.flush_line();
                        md.table_row = Some(Vec::new());
                    }
                    "td" | "th" => md.cell = Some(String::new()),
                    "table" => {
                        md.block_break();
                        md.table_rows = 0;
                    }
                    _ => {}
                }
            }
            Tok::Close(name) => match name.as_str() {
                "p" | "div" | "section" | "article" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                    md.block_break()
                }
                "strong" | "b" => md.push_text("**"),
                "em" | "i" => md.push_text("*"),
                "s" | "del" | "strike" => md.push_text("~~"),
                "code" if !md.pre => md.push_text("`"),
                "pre" => {
                    md.flush_line();
                    md.pre = false;
                    md.out.push_str(&md.prefix());
                    md.out.push_str("```\n\n");
                }
                "blockquote" => {
                    md.flush_line();
                    md.quote = md.quote.saturating_sub(1);
                    md.block_break();
                }
                "ul" | "ol" => {
                    md.flush_line();
                    md.lists.pop();
                    if md.lists.is_empty() {
                        md.block_break();
                    }
                }
                "li" => md.flush_line(),
                "a" => {
                    let href = md.links.pop().unwrap_or_default();
                    if href.is_empty() {
                        md.push_text("]");
                    } else {
                        md.push_text(&format!("]({href})"));
                    }
                }
                "td" | "th" => {
                    if let (Some(c), Some(row)) = (md.cell.take(), md.table_row.as_mut()) {
                        row.push(c.replace('|', "\\|"));
                    }
                }
                "tr" => {
                    if let Some(row) = md.table_row.take() {
                        md.out.push_str(&format!("| {} |\n", row.join(" | ")));
                        if md.table_rows == 0 {
                            md.out
                                .push_str(&format!("|{}\n", " --- |".repeat(row.len().max(1))));
                        }
                        md.table_rows += 1;
                    }
                }
                "table" => {
                    md.out.push('\n');
                }
                _ => {}
            },
        }
    }
    md.flush_line();
    let mut s = md.out.trim().to_string();
    while s.contains("\n\n\n") {
        s = s.replace("\n\n\n", "\n\n");
    }
    s
}

/// A note's title: Zotero's stored title, else the first line of its text.
pub fn note_title(stored: &str, markdown: &str) -> String {
    let t = stored.trim();
    if !t.is_empty() {
        return t.chars().take(120).collect();
    }
    let first = markdown
        .lines()
        .map(|l| l.trim_start_matches(['#', '>', '-', ' ', '*']).trim())
        .find(|l| !l.is_empty())
        .unwrap_or("Untitled note");
    first.replace("**", "").chars().take(120).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_a_typical_zotero_note() {
        let html = r#"<div data-schema-version="9"><h1>Summary</h1>
<p>This is <strong>bold</strong> and <em>italic</em> &amp; a <a href="https://example.org/x">link</a>.</p>
<ul><li>one</li><li>two<ul><li>nested</li></ul></li></ul>
<ol><li>first</li><li>second</li></ol>
<blockquote><p>A quote</p></blockquote>
<pre>let x = 1;
let y = 2;</pre>
<p>Line one<br>Line two</p>
<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>
<script>alert(1)</script></div>"#;
        let md = html_to_markdown(html);
        assert!(md.starts_with("# Summary"), "{md}");
        assert!(
            md.contains("This is **bold** and *italic* & a [link](https://example.org/x)."),
            "{md}"
        );
        assert!(md.contains("- one\n- two\n   - nested"), "{md}");
        assert!(md.contains("1. first\n2. second"), "{md}");
        assert!(md.contains("> A quote"), "{md}");
        assert!(md.contains("```\nlet x = 1;\nlet y = 2;\n```"), "{md}");
        assert!(md.contains("Line one\\\nLine two"), "{md}");
        assert!(md.contains("| A | B |\n| --- | --- |\n| 1 | 2 |"), "{md}");
        assert!(!md.contains("alert"), "{md}");
        assert_eq!(note_title("", &md), "Summary");
        assert_eq!(note_title("Stored", &md), "Stored");
    }

    #[test]
    fn entities_and_plain_text() {
        assert_eq!(
            html_to_markdown("a &lt;b&gt; &#233;&#x00e9; &nbsp;c"),
            "a <b> éé c"
        );
        assert_eq!(html_to_markdown("<p>  spaced   out  </p>"), "spaced out");
    }
}

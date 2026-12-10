//! CSL rich text (`<i>`, `<b>`, `<sup>`, `<sub>`, small caps, `<span class="nocase">`) to and
//! from LaTeX, and to plain text.
//!
//! - Export ([`rich_to_latex`]): the markup is parsed (with the CSL engine's own rich-text
//!   reader, `csl_rich_text.rs`), text is escaped (`& % $ # _ { } ~ ^ \`), formatting becomes
//!   `\textit{}`, `\textbf{}`, `\textsuperscript{}`, `\textsubscript{}`, `\textsc{}` and case
//!   protection becomes a brace group. Braces in the output are always structural, so a value
//!   can never unbalance the entry.
//! - Import ([`latex_to_rich`]): `\textit`/`\emph`, `\textbf`, `\textsc`, `\textsuperscript`,
//!   `\textsubscript` (and the `{\em …}` declaration forms) become rich text; escaped specials,
//!   accent macros (`\"o`, `\'{e}`, `\v{s}`) and letter macros (`{\ss}`, `\o`, `\ae`) become
//!   Unicode; a top-level brace group in a title-like field becomes `nocase`.
//! - Plain text ([`rich_to_plain`]) drops every tag, for RIS and plain-text output.

use crate::csl_rich_text::RichText;
use std::sync::LazyLock;
use unicode_normalization::UnicodeNormalization;

/// A formatting kind of CSL rich text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Italic,
    Bold,
    Sup,
    Sub,
    SmallCaps,
    NoCase,
}

const FORMAT_KINDS: [Kind; 5] = [
    Kind::Italic,
    Kind::Bold,
    Kind::Sup,
    Kind::Sub,
    Kind::SmallCaps,
];

/// A parsed piece of rich text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Node {
    Text(String),
    Group(Kind, Vec<Node>),
}

/// The marks the CSL rich-text reader uses, learned by encoding a probe of each kind (so this
/// reader follows that one instead of copying its private constants).
struct Marks {
    open: [char; 5],
    close: [char; 5],
    nocase_close: char,
}

static MARKS: LazyLock<Marks> = LazyLock::new(|| {
    let probe = |tag: &str| -> (char, char) {
        let enc: Vec<char> = RichText::default().encode(tag).chars().collect();
        (
            enc.first().copied().unwrap_or('\u{F8FE}'),
            enc.last().copied().unwrap_or('\u{F8FF}'),
        )
    };
    let tags = [
        "<i>x</i>",
        "<b>x</b>",
        "<sup>x</sup>",
        "<sub>x</sub>",
        "<span style=\"font-variant:small-caps\">x</span>",
    ];
    let mut open = ['\0'; 5];
    let mut close = ['\0'; 5];
    for (i, t) in tags.iter().enumerate() {
        (open[i], close[i]) = probe(t);
    }
    let (_, nocase_close) = probe("<span class=\"nocase\">x</span>");
    Marks {
        open,
        close,
        nocase_close,
    }
});

fn is_private_use(c: char) -> bool {
    ('\u{E000}'..='\u{F8FF}').contains(&c)
}

/// Parses CSL rich text into nodes. Tags that are not CSL rich text stay as literal text.
pub(crate) fn parse_rich(s: &str) -> Vec<Node> {
    if !s.contains('<') {
        return vec![Node::Text(
            s.chars().filter(|c| !is_private_use(*c)).collect(),
        )];
    }
    let marks = &*MARKS;
    let encoded = RichText::default().encode(s);
    // (kind, children) frames; the bottom frame is the root.
    let mut stack: Vec<(Option<Kind>, Vec<Node>)> = vec![(None, Vec::new())];
    let mut text = String::new();
    let flush = |text: &mut String, stack: &mut Vec<(Option<Kind>, Vec<Node>)>| {
        if !text.is_empty()
            && let Some(top) = stack.last_mut()
        {
            top.1.push(Node::Text(std::mem::take(text)));
        }
    };
    let pop = |stack: &mut Vec<(Option<Kind>, Vec<Node>)>| {
        if stack.len() > 1
            && let Some((Some(kind), children)) = stack.pop()
            && let Some(top) = stack.last_mut()
        {
            top.1.push(Node::Group(kind, children));
        }
    };
    for c in encoded.chars() {
        if !is_private_use(c) {
            text.push(c);
            continue;
        }
        flush(&mut text, &mut stack);
        if let Some(i) = marks.open.iter().position(|m| *m == c) {
            stack.push((Some(FORMAT_KINDS[i]), Vec::new()));
        } else if marks.close.contains(&c) || c == marks.nocase_close {
            pop(&mut stack);
        } else {
            stack.push((Some(Kind::NoCase), Vec::new()));
        }
    }
    flush(&mut text, &mut stack);
    while stack.len() > 1 {
        pop(&mut stack);
    }
    stack.pop().map(|(_, n)| n).unwrap_or_default()
}

fn plain_into(nodes: &[Node], out: &mut String) {
    for n in nodes {
        match n {
            Node::Text(t) => out.push_str(t),
            Node::Group(_, c) => plain_into(c, out),
        }
    }
}

/// The text of a CSL rich-text value with every tag removed (RIS, plain text).
pub fn rich_to_plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    plain_into(&parse_rich(s), &mut out);
    out
}

/// Escapes LaTeX's special characters in plain text.
pub fn escape_latex(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    let mut chars = s.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            // Ligatures (`--`, ``` `` ```, `''`) are broken up so the characters stay as written.
            '-' | '`' | '\'' if chars.peek() == Some(&ch) => {
                out.push(ch);
                out.push_str("{}");
            }
            '\\' => out.push_str("\\textbackslash{}"),
            '~' => out.push_str("\\textasciitilde{}"),
            '^' => out.push_str("\\textasciicircum{}"),
            '&' | '%' | '$' | '#' | '_' | '{' | '}' => {
                out.push('\\');
                out.push(ch);
            }
            c => out.push(c),
        }
    }
    out
}

fn latex_into(nodes: &[Node], out: &mut String) {
    for n in nodes {
        match n {
            Node::Text(t) => out.push_str(&escape_latex(t)),
            Node::Group(kind, c) => {
                out.push_str(match kind {
                    Kind::Italic => "\\textit{",
                    Kind::Bold => "\\textbf{",
                    Kind::Sup => "\\textsuperscript{",
                    Kind::Sub => "\\textsubscript{",
                    Kind::SmallCaps => "\\textsc{",
                    Kind::NoCase => "{",
                });
                latex_into(c, out);
                out.push('}');
            }
        }
    }
}

/// A CSL rich-text value as LaTeX: specials escaped, formatting as commands, case protection
/// as braces.
pub fn rich_to_latex(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 16);
    latex_into(&parse_rich(s), &mut out);
    out
}

// ---------------------------------------------------------------------------------------------
// LaTeX to rich text
// ---------------------------------------------------------------------------------------------

/// The combining mark for an accent command (`\'`, `\"`, `\v` …).
fn accent_mark(cmd: &str) -> Option<char> {
    Some(match cmd {
        "'" => '\u{301}',
        "`" => '\u{300}',
        "\"" => '\u{308}',
        "^" => '\u{302}',
        "~" => '\u{303}',
        "=" => '\u{304}',
        "." => '\u{307}',
        "u" => '\u{306}',
        "v" => '\u{30C}',
        "H" => '\u{30B}',
        "c" => '\u{327}',
        "k" => '\u{328}',
        "r" => '\u{30A}',
        "d" => '\u{323}',
        "b" => '\u{331}',
        _ => return None,
    })
}

/// Text produced by a command that takes no argument.
fn symbol(cmd: &str) -> Option<&'static str> {
    Some(match cmd {
        "ss" => "ß",
        "SS" => "SS",
        "o" => "ø",
        "O" => "Ø",
        "aa" => "å",
        "AA" => "Å",
        "ae" => "æ",
        "AE" => "Æ",
        "oe" => "œ",
        "OE" => "Œ",
        "l" => "ł",
        "L" => "Ł",
        "i" => "ı",
        "j" => "ȷ",
        "dh" => "ð",
        "DH" => "Ð",
        "th" => "þ",
        "TH" => "Þ",
        "ng" => "ŋ",
        "NG" => "Ŋ",
        "textendash" => "–",
        "textemdash" => "—",
        "textbackslash" => "\\",
        "textasciitilde" => "~",
        "textasciicircum" => "^",
        "textunderscore" => "_",
        "textdollar" => "$",
        "textbraceleft" => "{",
        "textbraceright" => "}",
        "textless" => "<",
        "textgreater" => ">",
        "textbar" => "|",
        "textquoteleft" => "‘",
        "textquoteright" => "’",
        "textquotedblleft" => "“",
        "textquotedblright" => "”",
        "ldots" | "dots" | "textellipsis" => "…",
        "textdegree" => "°",
        "copyright" | "textcopyright" => "©",
        "textregistered" => "®",
        "texttrademark" => "™",
        "S" | "textsection" => "§",
        "P" | "textparagraph" => "¶",
        "euro" | "texteuro" => "€",
        "pounds" | "textsterling" => "£",
        "LaTeX" => "LaTeX",
        "TeX" => "TeX",
        "alpha" => "α",
        "beta" => "β",
        "gamma" => "γ",
        "delta" => "δ",
        "epsilon" | "varepsilon" => "ε",
        "zeta" => "ζ",
        "eta" => "η",
        "theta" => "θ",
        "kappa" => "κ",
        "lambda" => "λ",
        "mu" => "μ",
        "nu" => "ν",
        "xi" => "ξ",
        "pi" => "π",
        "rho" => "ρ",
        "sigma" => "σ",
        "tau" => "τ",
        "phi" | "varphi" => "φ",
        "chi" => "χ",
        "psi" => "ψ",
        "omega" => "ω",
        "Gamma" => "Γ",
        "Delta" => "Δ",
        "Theta" => "Θ",
        "Lambda" => "Λ",
        "Pi" => "Π",
        "Sigma" => "Σ",
        "Phi" => "Φ",
        "Psi" => "Ψ",
        "Omega" => "Ω",
        "times" => "×",
        "pm" => "±",
        "infty" => "∞",
        "leq" | "le" => "≤",
        "geq" | "ge" => "≥",
        // Spacing and no-op commands.
        "relax" | "protect" | "nobreak" | "xspace" | "/" | "@" | "-" => "",
        "quad" | "qquad" | "space" => " ",
        _ => return None,
    })
}

/// The kind of a formatting command with one argument.
fn format_command(cmd: &str) -> Option<Kind> {
    Some(match cmd {
        "textit" | "emph" | "mkbibemph" | "textsl" | "mathit" => Kind::Italic,
        "textbf" | "mkbibbold" | "mathbf" => Kind::Bold,
        "textsc" => Kind::SmallCaps,
        "textsuperscript" | "mkbibsuperscript" => Kind::Sup,
        "textsubscript" | "mkbibsubscript" => Kind::Sub,
        _ => return None,
    })
}

/// The kind of a declaration that formats the rest of its group (`{\em …}`, `{\bf …}`).
fn declaration(cmd: &str) -> Option<Kind> {
    Some(match cmd {
        "em" | "it" | "itshape" | "sl" | "slshape" => Kind::Italic,
        "bf" | "bfseries" => Kind::Bold,
        "sc" | "scshape" => Kind::SmallCaps,
        _ => return None,
    })
}

struct LatexReader {
    c: Vec<char>,
    i: usize,
    protect: bool,
    /// Brace depths at which a plain group is case protection: the top level, and the
    /// argument of formatting at the top level (`\textit{a {B} c}`).
    protect_at: Vec<usize>,
}

impl LatexReader {
    fn peek(&self) -> Option<char> {
        self.c.get(self.i).copied()
    }

    fn skip_spaces(&mut self) {
        while self.peek().is_some_and(char::is_whitespace) {
            self.i += 1;
        }
    }

    /// Reads nodes up to the closing brace of the current group (or the end).
    fn seq(&mut self, depth: usize, math: bool) -> Vec<Node> {
        let mut out: Vec<Node> = Vec::new();
        let mut text = String::new();
        let mut math = math;
        while let Some(ch) = self.peek() {
            match ch {
                '}' => {
                    self.i += 1;
                    if depth > 0 {
                        break;
                    }
                }
                '{' => {
                    self.i += 1;
                    let group = self.group(depth, math);
                    push_nodes(&mut out, &mut text, group);
                }
                '\\' => {
                    let nodes = self.command(depth, math);
                    push_nodes(&mut out, &mut text, nodes);
                }
                '$' => {
                    self.i += 1;
                    math = !math;
                }
                '^' | '_' if math => {
                    self.i += 1;
                    let kind = if ch == '^' { Kind::Sup } else { Kind::Sub };
                    let arg = self.argument(depth, math);
                    push_nodes(&mut out, &mut text, vec![Node::Group(kind, arg)]);
                }
                '~' if !math => {
                    self.i += 1;
                    text.push(' ');
                }
                '-' if !math => {
                    let n = self.c[self.i..].iter().take_while(|c| **c == '-').count();
                    self.i += n;
                    match n {
                        2 => text.push('–'),
                        3 => text.push('—'),
                        _ => text.extend(std::iter::repeat_n('-', n)),
                    }
                }
                '`' if self.c.get(self.i + 1) == Some(&'`') => {
                    self.i += 2;
                    text.push('“');
                }
                '\'' if self.c.get(self.i + 1) == Some(&'\'') => {
                    self.i += 2;
                    text.push('”');
                }
                c if c.is_whitespace() => {
                    self.skip_spaces();
                    text.push(' ');
                }
                c => {
                    self.i += 1;
                    text.push(c);
                }
            }
        }
        if !text.is_empty() {
            out.push(Node::Text(text));
        }
        out
    }

    /// A brace group (its opening brace read): a declaration group, a command or accent group
    /// (`{\"o}`, read as text), case protection at the top level of a title, or plain grouping.
    fn group(&mut self, depth: usize, math: bool) -> Vec<Node> {
        let starts_with_command = self.peek() == Some('\\');
        if starts_with_command {
            let save = self.i;
            self.i += 1;
            let name = self.command_name();
            if let Some(kind) = declaration(&name) {
                self.skip_spaces();
                let inner = self.formatted(depth, |r| r.seq(depth + 1, math));
                return vec![Node::Group(kind, inner)];
            }
            self.i = save;
        }
        let inner = self.seq(depth + 1, math);
        if self.protect && self.protect_at.contains(&depth) && !starts_with_command && !math {
            vec![Node::Group(Kind::NoCase, inner)]
        } else {
            inner
        }
    }

    /// Reads formatted text one brace level down; at a protecting level its brace groups
    /// protect case too.
    fn formatted(&mut self, depth: usize, read: impl FnOnce(&mut Self) -> Vec<Node>) -> Vec<Node> {
        let nested = self.protect_at.contains(&depth) && !self.protect_at.contains(&(depth + 1));
        if nested {
            self.protect_at.push(depth + 1);
        }
        let out = read(self);
        if nested {
            self.protect_at.retain(|d| *d != depth + 1);
        }
        out
    }

    fn command_name(&mut self) -> String {
        let start = self.i;
        while self.peek().is_some_and(|c| c.is_ascii_alphabetic()) {
            self.i += 1;
        }
        if self.i == start {
            if let Some(c) = self.peek() {
                self.i += 1;
                return c.to_string();
            }
            return String::new();
        }
        self.c[start..self.i].iter().collect()
    }

    /// One argument: a brace group's contents or a single token.
    fn argument(&mut self, depth: usize, math: bool) -> Vec<Node> {
        self.skip_spaces();
        match self.peek() {
            Some('{') => {
                self.i += 1;
                self.seq(depth + 1, math)
            }
            Some('\\') => self.command(depth, math),
            Some(c) => {
                self.i += 1;
                vec![Node::Text(c.to_string())]
            }
            None => Vec::new(),
        }
    }

    /// A command (at its backslash).
    fn command(&mut self, depth: usize, math: bool) -> Vec<Node> {
        self.i += 1;
        let name = self.command_name();
        let word = name.chars().all(|c| c.is_ascii_alphabetic()) && !name.is_empty();
        if word {
            // Spaces after a control word only end it.
            self.skip_spaces();
        }
        let text = |s: &str| vec![Node::Text(s.to_string())];
        match name.as_str() {
            "" => return Vec::new(),
            "&" | "%" | "$" | "#" | "_" | "{" | "}" => return text(&name),
            "\\" | " " | "\n" | "," | ";" | ":" => return text(" "),
            "!" => return Vec::new(),
            _ => {}
        }
        if let Some(kind) = format_command(&name) {
            let arg = self.formatted(depth, |r| r.argument(depth, math));
            return vec![Node::Group(kind, arg)];
        }
        if name == "mkbibquote" || name == "enquote" {
            let mut nodes = vec![Node::Text("“".into())];
            nodes.extend(self.formatted(depth, |r| r.argument(depth, math)));
            nodes.push(Node::Text("”".into()));
            return nodes;
        }
        if let Some(mark) = accent_mark(&name) {
            let base = rich_plain_of(&self.argument(depth, math));
            if base.is_empty() {
                // `\~{}` and `\^{}` are the characters themselves.
                return text(&name);
            }
            let mut chars = base.chars();
            let first = chars.next().unwrap_or(' ');
            let first = match first {
                'ı' => 'i',
                'ȷ' => 'j',
                c => c,
            };
            let composed: String = [first, mark].iter().collect::<String>().nfc().collect();
            return text(&(composed + chars.as_str()));
        }
        if name == "noopsort" {
            // A sorting hint: its argument is not printed.
            let _ = self.argument(depth, math);
            return Vec::new();
        }
        if let Some(s) = symbol(&name) {
            // `\ss{}`: the empty group only ends the command.
            if self.peek() == Some('{') && self.c.get(self.i + 1) == Some(&'}') {
                self.i += 2;
            }
            return text(s);
        }
        if self.peek() == Some('{') {
            // Any other command with an argument (`\url{…}`, `\textrm{…}`): its text.
            self.i += 1;
            return self.seq(depth + 1, math);
        }
        // An unknown command on its own keeps its name, so no text is lost.
        text(&name)
    }
}

fn rich_plain_of(nodes: &[Node]) -> String {
    let mut s = String::new();
    plain_into(nodes, &mut s);
    s
}

fn push_nodes(out: &mut Vec<Node>, text: &mut String, nodes: Vec<Node>) {
    for n in nodes {
        match n {
            Node::Text(t) => text.push_str(&t),
            g => {
                if !text.is_empty() {
                    out.push(Node::Text(std::mem::take(text)));
                }
                out.push(g);
            }
        }
    }
}

fn rich_into(nodes: &[Node], in_nocase: bool, out: &mut String) {
    for n in nodes {
        match n {
            Node::Text(t) => out.push_str(t),
            Node::Group(kind, c) => {
                if c.is_empty() || (*kind == Kind::NoCase && in_nocase) {
                    rich_into(c, in_nocase, out);
                    continue;
                }
                let (open, close) = match kind {
                    Kind::Italic => ("<i>", "</i>"),
                    Kind::Bold => ("<b>", "</b>"),
                    Kind::Sup => ("<sup>", "</sup>"),
                    Kind::Sub => ("<sub>", "</sub>"),
                    Kind::SmallCaps => ("<span style=\"font-variant:small-caps;\">", "</span>"),
                    Kind::NoCase => ("<span class=\"nocase\">", "</span>"),
                };
                out.push_str(open);
                rich_into(c, in_nocase || *kind == Kind::NoCase, out);
                out.push_str(close);
            }
        }
    }
}

/// Reads a LaTeX field value as CSL rich text. With `protect` (title-like fields), a top-level
/// brace group that is not a command or accent group becomes `<span class="nocase">`.
pub fn latex_to_rich(raw: &str, protect: bool) -> String {
    let mut r = LatexReader {
        c: raw.chars().collect(),
        i: 0,
        protect,
        protect_at: vec![0],
    };
    let nodes = r.seq(0, false);
    let mut out = String::with_capacity(raw.len());
    rich_into(&nodes, false, &mut out);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Reads a LaTeX field value as plain Unicode text.
pub fn latex_to_plain(raw: &str) -> String {
    rich_to_plain(&latex_to_rich(raw, false))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rich_text_to_latex_escapes_and_maps_markup() {
        assert_eq!(
            rich_to_latex("Profit & loss: 50% of <i>E. coli</i> in $5 #1 a_b ~x^2 {y} \\z"),
            "Profit \\& loss: 50\\% of \\textit{E. coli} in \\$5 \\#1 a\\_b \
             \\textasciitilde{}x\\textasciicircum{}2 \\{y\\} \\textbackslash{}z"
        );
        assert_eq!(
            rich_to_latex(
                "<span style=\"font-variant:small-caps;\">Caps</span> <span class=\"nocase\">DNA & RNA</span> \
                 H<sub>2</sub>O x<sup>3</sup> <b>bold</b>"
            ),
            "\\textsc{Caps} {DNA \\& RNA} H\\textsubscript{2}O x\\textsuperscript{3} \\textbf{bold}"
        );
        // Unknown tags are literal text; a stray close tag cannot unbalance braces.
        assert_eq!(rich_to_latex("a </span> b <x>"), "a </span> b <x>");
    }

    #[test]
    fn plain_text_drops_every_tag() {
        assert_eq!(
            rich_to_plain(
                "<i>E. coli</i> <span style=\"font-variant:small-caps;\">Caps</span> \
                 <span class=\"nocase\">DNA</span> H<sub>2</sub>O"
            ),
            "E. coli Caps DNA H2O"
        );
        assert_eq!(rich_to_plain("a < b"), "a < b");
    }

    #[test]
    fn latex_reads_back_as_rich_text() {
        assert_eq!(
            latex_to_rich(
                "Profit \\& loss: 50\\% of \\textit{E. coli} and {DNA} \\emph{x} {\\em y}",
                true
            ),
            "Profit & loss: 50% of <i>E. coli</i> and <span class=\"nocase\">DNA</span> <i>x</i> <i>y</i>"
        );
        assert_eq!(
            latex_to_rich(
                "Sch{\\\"o}n \\'etude \\v{S}koda {\\ss} \\o\\ \\c{c} \\~n \\^{} \\~{} \\textbackslash{} \\$ \\# \\_",
                true
            ),
            "Schön étude Škoda ß ø ç ñ ^ ~ \\ $ # _"
        );
        assert_eq!(
            latex_to_rich(
                "\\textsc{Caps} H\\textsubscript{2}O x\\textsuperscript{3} $10^{-3}$",
                false
            ),
            "<span style=\"font-variant:small-caps;\">Caps</span> H<sub>2</sub>O x<sup>3</sup> 10<sup>-3</sup>"
        );
        assert_eq!(
            latex_to_plain("A \\textbf{bold} {move}--on"),
            "A bold move–on"
        );
    }

    #[test]
    fn case_protection_inside_formatting_is_kept() {
        assert_eq!(
            latex_to_rich("\\emph{The {DNA} book}", true),
            "<i>The <span class=\"nocase\">DNA</span> book</i>"
        );
        assert_eq!(
            latex_to_rich("{\\em a {B} c} \\textbf{\\textit{x {Y}}}", true),
            "<i>a <span class=\"nocase\">B</span> c</i> <b><i>x <span class=\"nocase\">Y</span></i></b>"
        );
        assert_eq!(latex_to_rich("\\textit{a {B} c}", false), "<i>a B c</i>");
        assert_eq!(
            latex_to_rich("\\mkbibquote{Quoted {RNA}} x", true),
            "“Quoted <span class=\"nocase\">RNA</span>” x"
        );
    }

    #[test]
    fn hostile_titles_round_trip() {
        for title in [
            "a < b > c",
            "x<y and z>w",
            "<i>The <span class=\"nocase\">DNA</span> book</i>",
            "Profit & loss: 50% of <i>E. coli</i>",
            "a_b #1 $5 ~ ^ \\ {braces} }{",
            "<span class=\"nocase\">DNA</span> and <b>bold <i>both</i></b>",
            "<span style=\"font-variant:small-caps;\">Caps</span> H<sub>2</sub>O x<sup>3</sup>",
            "Ünïcödé — “quotes” a--b ``c'' 1-2",
            "1 < 2 <i>it</i>",
            "<i>a < b</i>",
            "p < 0.05 in <i>E. coli</i>",
        ] {
            let latex = rich_to_latex(title);
            assert_eq!(latex_to_rich(&latex, true), title, "via {latex}");
        }
        // A stray `<` before or inside a real tag leaves the tag as markup.
        assert_eq!(rich_to_latex("1 < 2 <i>it</i>"), "1 < 2 \\textit{it}");
        assert_eq!(rich_to_latex("<i>a < b</i>"), "\\textit{a < b}");
        assert_eq!(
            rich_to_latex("p < 0.05 in <i>E. coli</i>"),
            "p < 0.05 in \\textit{E. coli}"
        );
        // An opening tag with no closing tag after it, and upper-case tags, are text.
        assert_eq!(rich_to_latex("use the <b> tag"), "use the <b> tag");
        assert_eq!(rich_to_latex("<i>a</i> <i>open"), "\\textit{a} <i>open");
        assert_eq!(rich_to_latex("Mixed <I>caps</I>"), "Mixed <I>caps</I>");
        assert_eq!(rich_to_latex("<i>x</em>"), "\\textit{x}");
    }
}

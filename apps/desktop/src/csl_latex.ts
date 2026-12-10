// CSL rich text (<i>, <b>, <sup>, <sub>, small caps, <span class="nocase">) to and from LaTeX,
// and to plain text. The desktop exporter (crates/folio-citations/src/csl_latex.rs) does the same.
//
// - Export (richToLatex): the markup is parsed (not string-replaced), text is escaped
//   (& % $ # _ { } ~ ^ \), formatting becomes \textit{}, \textbf{}, \textsuperscript{},
//   \textsubscript{}, \textsc{} and case protection a brace group. Braces in the output are
//   always structural, so a value can never unbalance the entry.
// - Import (latexToRich): \textit/\emph, \textbf, \textsc, \textsuperscript, \textsubscript (and
//   the {\em …} declaration forms) become rich text; escaped specials, accent macros (\"o, \'{e},
//   \v{s}) and letter macros ({\ss}, \o, \ae) become Unicode; with `protect` (title-like
//   fields) a top-level brace group becomes nocase.
// - Plain text (richToPlain) drops every tag, for RIS and plain-text output.
//
// Pure functions, no DOM.

export type RichKind = 'i' | 'b' | 'sup' | 'sub' | 'sc' | 'nocase';
export type RichNode = string | { kind: RichKind; children: RichNode[] };

type Frame = { kind: RichKind | 'plain' | null; children: RichNode[]; tag: string };

/**
 * The pairing class of a CSL rich-text tag (`i`, `b`, `sup`, `sub`, `sc` or `span`) and its
 * kind, or null when the text between `<` and `>` is not one. Only exact lower-case tags are
 * markup, as in citeproc-js: `< b >` (as in `a < b > c`) and `<I>` stay literal.
 */
function tagInfo(tag: string): { close: boolean; cls: string; kind: RichKind | 'plain' | null } | null {
  if (!tag || /^\s|\s$/.test(tag)) return null;
  if (tag.startsWith('/')) {
    const cls = CLOSE_CLASS[tag.slice(1)];
    return cls ? { close: true, cls, kind: null } : null;
  }
  if (tag === 'i' || tag === 'em') return { close: false, cls: 'i', kind: 'i' };
  if (tag === 'b' || tag === 'strong') return { close: false, cls: 'b', kind: 'b' };
  if (tag === 'sup' || tag === 'sub' || tag === 'sc') return { close: false, cls: tag, kind: tag };
  if (tag === 'span' || /^span\s/.test(tag)) {
    const compact = tag.toLowerCase().replace(/\s+/g, '');
    if (compact.includes('class="nocase"') || compact.includes("class='nocase'")) return { close: false, cls: 'span', kind: 'nocase' };
    if (compact.includes('font-variant:small-caps')) return { close: false, cls: 'span', kind: 'sc' };
    return { close: false, cls: 'span', kind: 'plain' };
  }
  return null;
}

const CLOSE_CLASS: Record<string, string> = { i: 'i', em: 'i', b: 'b', strong: 'b', sup: 'sup', sub: 'sub', sc: 'sc', span: 'span' };

type Tag = { start: number; end: number; close: boolean; cls: string; kind: RichKind | 'plain' | null; matched: boolean };

/**
 * The CSL rich-text tags in a string. A `<` whose candidate tag holds another `<` (as in
 * `1 < 2 <i>`) is literal, and scanning goes on from the next character. An opening tag is
 * markup only when a closing tag of its class follows it (`use the <b> tag` stays literal).
 * The Rust encoder (crates/folio-citations/src/csl_rich_text.rs) reads tags the same way.
 */
function scanTags(s: string): Tag[] {
  const tags: Tag[] = [];
  let i = 0;
  for (;;) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    const gt = s.indexOf('>', lt + 1);
    if (gt < 0) break;
    const inner = s.slice(lt + 1, gt);
    if (inner.includes('<')) {
      i = lt + 1;
      continue;
    }
    const info = tagInfo(inner);
    if (info) tags.push({ start: lt, end: gt + 1, ...info, matched: info.close });
    i = gt + 1;
  }
  // Pair each opening tag with the next unpaired closing tag of its class.
  const open: Record<string, Tag[]> = {};
  for (const t of tags) {
    const list = (open[t.cls] ??= []);
    if (!t.close) list.push(t);
    else {
      const o = list.pop();
      if (o) o.matched = true;
    }
  }
  return tags;
}

/** Parses CSL rich text into nodes. Tags that are not CSL rich text, and unmatched tags, stay literal. */
export function parseRich(s: string): RichNode[] {
  const root: Frame = { kind: null, children: [], tag: '' };
  const stack: Frame[] = [root];
  const top = () => stack[stack.length - 1];
  const pushText = (t: string) => {
    if (!t) return;
    const c = top().children;
    if (typeof c[c.length - 1] === 'string') c[c.length - 1] += t;
    else c.push(t);
  };
  const close = () => {
    const f = stack.pop()!;
    if (f.kind === 'plain' || f.kind === null) for (const n of f.children) typeof n === 'string' ? pushText(n) : top().children.push(n);
    else top().children.push({ kind: f.kind, children: f.children });
  };
  let i = 0;
  for (const t of scanTags(s)) {
    pushText(s.slice(i, t.start));
    let consumed = false;
    if (t.close) {
      if (stack.length > 1 && top().tag === t.cls) {
        close();
        consumed = true;
      }
    } else if (t.matched && t.kind) {
      stack.push({ kind: t.kind, children: [], tag: t.cls });
      consumed = true;
    }
    if (!consumed) pushText(s.slice(t.start, t.end));
    i = t.end;
  }
  pushText(s.slice(i));
  // Close whatever was left open (a closing tag that came out of order).
  while (stack.length > 1) close();
  return root.children;
}

function plainOf(nodes: RichNode[]): string {
  return nodes.map((n) => (typeof n === 'string' ? n : plainOf(n.children))).join('');
}

/** The text of a CSL rich-text value with every tag removed (RIS, plain text). */
export function richToPlain(s: string): string {
  return s.includes('<') ? plainOf(parseRich(s)) : s;
}

/** Escapes LaTeX's special characters in plain text. */
export function escapeLatex(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') out += '\\textbackslash{}';
    else if (ch === '~') out += '\\textasciitilde{}';
    else if (ch === '^') out += '\\textasciicircum{}';
    else if ('&%$#_{}'.includes(ch)) out += `\\${ch}`;
    // Ligatures (--, ``, '') are broken up so the characters stay as written.
    else if ((ch === '-' || ch === '`' || ch === "'") && s[i + 1] === ch) out += `${ch}{}`;
    else out += ch;
  }
  return out;
}

const LATEX_OPEN: Record<RichKind, string> = {
  i: '\\textit{',
  b: '\\textbf{',
  sup: '\\textsuperscript{',
  sub: '\\textsubscript{',
  sc: '\\textsc{',
  nocase: '{',
};

function latexOf(nodes: RichNode[]): string {
  return nodes.map((n) => (typeof n === 'string' ? escapeLatex(n) : `${LATEX_OPEN[n.kind]}${latexOf(n.children)}}`)).join('');
}

/** A CSL rich-text value as LaTeX: specials escaped, formatting as commands, case protection as braces. */
export function richToLatex(s: string): string {
  return latexOf(parseRich(s));
}

// ---------------------------------------------------------------------------------------------
// LaTeX to rich text
// ---------------------------------------------------------------------------------------------

const ACCENT_MARKS: Record<string, string> = {
  "'": '́',
  '`': '̀',
  '"': '̈',
  '^': '̂',
  '~': '̃',
  '=': '̄',
  '.': '̇',
  u: '̆',
  v: '̌',
  H: '̋',
  c: '̧',
  k: '̨',
  r: '̊',
  d: '̣',
  b: '̱',
};

const SYMBOLS: Record<string, string> = {
  ss: 'ß', SS: 'SS', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', l: 'ł', L: 'Ł',
  i: 'ı', j: 'ȷ', dh: 'ð', DH: 'Ð', th: 'þ', TH: 'Þ', ng: 'ŋ', NG: 'Ŋ',
  textendash: '–', textemdash: '—', textbackslash: '\\', textasciitilde: '~', textasciicircum: '^', textunderscore: '_',
  textdollar: '$', textbraceleft: '{', textbraceright: '}', textless: '<', textgreater: '>', textbar: '|',
  textquoteleft: '‘', textquoteright: '’', textquotedblleft: '“', textquotedblright: '”',
  ldots: '…', dots: '…', textellipsis: '…', textdegree: '°', copyright: '©', textcopyright: '©', textregistered: '®',
  texttrademark: '™', S: '§', textsection: '§', P: '¶', textparagraph: '¶', euro: '€', texteuro: '€', pounds: '£', textsterling: '£',
  LaTeX: 'LaTeX', TeX: 'TeX',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ',
  omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  times: '×', pm: '±', infty: '∞', leq: '≤', le: '≤', geq: '≥', ge: '≥',
  relax: '', protect: '', nobreak: '', xspace: '', '/': '', '@': '', '-': '', quad: ' ', qquad: ' ', space: ' ',
};

const FORMAT_COMMANDS: Record<string, RichKind> = {
  textit: 'i', emph: 'i', mkbibemph: 'i', textsl: 'i', mathit: 'i',
  textbf: 'b', mkbibbold: 'b', mathbf: 'b',
  textsc: 'sc',
  textsuperscript: 'sup', mkbibsuperscript: 'sup',
  textsubscript: 'sub', mkbibsubscript: 'sub',
};

const DECLARATIONS: Record<string, RichKind> = {
  em: 'i', it: 'i', itshape: 'i', sl: 'i', slshape: 'i', bf: 'b', bfseries: 'b', sc: 'sc', scshape: 'sc',
};

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

class LatexReader {
  i = 0;
  private readonly s: string;
  private readonly protect: boolean;
  /** Brace depths at which a plain group is case protection: the top level, and the argument of formatting at the top level (\textit{a {B} c}). */
  private readonly protectAt = new Set<number>([0]);
  constructor(s: string, protect: boolean) {
    this.s = s;
    this.protect = protect;
  }

  private skipSpaces(): void {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }

  /** Nodes up to the closing brace of the current group (or the end). */
  seq(depth: number, mathIn: boolean): RichNode[] {
    const out: RichNode[] = [];
    let math = mathIn;
    const add = (nodes: RichNode[]) => {
      for (const n of nodes) {
        if (typeof n === 'string' && typeof out[out.length - 1] === 'string') out[out.length - 1] += n;
        else out.push(n);
      }
    };
    const s = this.s;
    while (this.i < s.length) {
      const ch = s[this.i];
      if (ch === '}') {
        this.i++;
        if (depth > 0) break;
      } else if (ch === '{') {
        this.i++;
        add(this.group(depth, math));
      } else if (ch === '\\') add(this.command(depth, math));
      else if (ch === '$') {
        this.i++;
        math = !math;
      } else if ((ch === '^' || ch === '_') && math) {
        this.i++;
        add([{ kind: ch === '^' ? 'sup' : 'sub', children: this.argument(depth, math) }]);
      } else if (ch === '~' && !math) {
        this.i++;
        add([' ']);
      } else if (ch === '-' && !math) {
        let n = 0;
        while (s[this.i + n] === '-') n++;
        this.i += n;
        add([n === 2 ? '–' : n === 3 ? '—' : '-'.repeat(n)]);
      } else if ((ch === '`' || ch === "'") && s[this.i + 1] === ch) {
        this.i += 2;
        add([ch === '`' ? '“' : '”']);
      } else if (/\s/.test(ch)) {
        this.skipSpaces();
        add([' ']);
      } else {
        this.i++;
        add([ch]);
      }
    }
    return out;
  }

  /** A brace group (opening brace read): a declaration group, a command or accent group ({\"o}, text), case protection at the top level of a title, or plain grouping. */
  private group(depth: number, math: boolean): RichNode[] {
    const startsWithCommand = this.s[this.i] === '\\';
    if (startsWithCommand) {
      const save = this.i;
      this.i++;
      const name = this.commandName();
      const kind = DECLARATIONS[name];
      if (kind && has(DECLARATIONS, name)) {
        this.skipSpaces();
        return [{ kind, children: this.formatted(depth, () => this.seq(depth + 1, math)) }];
      }
      this.i = save;
    }
    const inner = this.seq(depth + 1, math);
    return this.protect && this.protectAt.has(depth) && !startsWithCommand && !math ? [{ kind: 'nocase', children: inner }] : inner;
  }

  /** Reads formatted text one brace level down; at a protecting level its brace groups protect case too. */
  private formatted(depth: number, read: () => RichNode[]): RichNode[] {
    const nested = this.protectAt.has(depth) && !this.protectAt.has(depth + 1);
    if (nested) this.protectAt.add(depth + 1);
    try {
      return read();
    } finally {
      if (nested) this.protectAt.delete(depth + 1);
    }
  }

  private commandName(): string {
    const m = /^[A-Za-z]+/.exec(this.s.slice(this.i));
    if (m) {
      this.i += m[0].length;
      return m[0];
    }
    const c = this.s[this.i] ?? '';
    if (c) this.i++;
    return c;
  }

  /** One argument: a brace group's contents or a single token. */
  private argument(depth: number, math: boolean): RichNode[] {
    this.skipSpaces();
    const c = this.s[this.i];
    if (c === undefined) return [];
    if (c === '{') {
      this.i++;
      return this.seq(depth + 1, math);
    }
    if (c === '\\') return this.command(depth, math);
    this.i++;
    return [c];
  }

  /** A command (at its backslash). */
  private command(depth: number, math: boolean): RichNode[] {
    this.i++;
    const name = this.commandName();
    if (/^[A-Za-z]+$/.test(name)) this.skipSpaces(); // Spaces after a control word only end it.
    if (!name || name === '!') return [];
    if ('&%$#_{}'.includes(name)) return [name];
    if (['\\', ' ', '\n', '\r', '\t', ',', ';', ':'].includes(name)) return [' '];
    if (has(FORMAT_COMMANDS, name)) return [{ kind: FORMAT_COMMANDS[name], children: this.formatted(depth, () => this.argument(depth, math)) }];
    if (name === 'mkbibquote' || name === 'enquote') return ['“', ...this.formatted(depth, () => this.argument(depth, math)), '”'];
    if (has(ACCENT_MARKS, name)) {
      const base = plainOf(this.argument(depth, math));
      // \~{} and \^{} are the characters themselves.
      if (!base) return [name];
      const first = base[0] === 'ı' ? 'i' : base[0] === 'ȷ' ? 'j' : base[0];
      return [(first + ACCENT_MARKS[name]).normalize('NFC') + base.slice(1)];
    }
    if (name === 'noopsort') {
      this.argument(depth, math); // A sorting hint: its argument is not printed.
      return [];
    }
    if (has(SYMBOLS, name)) {
      if (this.s.startsWith('{}', this.i)) this.i += 2; // \ss{}: the empty group only ends the command.
      return [SYMBOLS[name]];
    }
    if (this.s[this.i] === '{') {
      // Any other command with an argument (\url{…}, \textrm{…}): its text.
      this.i++;
      return this.seq(depth + 1, math);
    }
    return [name]; // An unknown command on its own keeps its name, so no text is lost.
  }
}

const RICH_TAGS: Record<RichKind, [string, string]> = {
  i: ['<i>', '</i>'],
  b: ['<b>', '</b>'],
  sup: ['<sup>', '</sup>'],
  sub: ['<sub>', '</sub>'],
  // CSL-JSON's own small-caps markup (item data, never put into the page as is).
  sc: ['<span style="font-variant:small-caps;">', '</span>'],
  nocase: ['<span class="nocase">', '</span>'],
};

function richOf(nodes: RichNode[], inNocase: boolean): string {
  return nodes
    .map((n) => {
      if (typeof n === 'string') return n;
      if (!n.children.length || (n.kind === 'nocase' && inNocase)) return richOf(n.children, inNocase);
      const [open, close] = RICH_TAGS[n.kind];
      return open + richOf(n.children, inNocase || n.kind === 'nocase') + close;
    })
    .join('');
}

/** Reads a LaTeX field value as CSL rich text. With `protect` (title-like fields), a top-level brace group that is not a command or accent group becomes nocase. */
export function latexToRich(raw: string, protect = false): string {
  return richOf(new LatexReader(raw, protect).seq(0, false), false).replace(/\s+/g, ' ').trim();
}

/** Reads a LaTeX field value as plain Unicode text. */
export function latexToPlain(raw: string): string {
  return richToPlain(latexToRich(raw, false));
}

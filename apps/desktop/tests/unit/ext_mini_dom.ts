// A very small HTML parser and CSS selector engine, just enough to run the browser
// extension's site adapters against synthetic pages in Node (no DOM library is installed).
// Supports: elements, attributes, text, comments, void and raw-text elements, entities;
// selectors with tag, #id, .class, [attr], [attr=v], ^=, $=, *=, ~=, and the descendant,
// child (>) and adjacent (+) combinators, comma lists.

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);

function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export class MiniNode {
  parentElement: MiniElement | null = null;
  readonly text: string | null;
  constructor(text: string | null) {
    this.text = text;
  }
  get textContent(): string {
    return this.text ?? '';
  }
}

export class MiniElement extends MiniNode {
  childNodes: MiniNode[] = [];
  readonly tagName: string;
  readonly localName: string;
  readonly attrs: Map<string, string>;
  constructor(localName: string, attrs: Map<string, string>) {
    super(null);
    this.localName = localName;
    this.attrs = attrs;
    this.tagName = localName.toUpperCase();
  }
  get children(): MiniElement[] {
    return this.childNodes.filter((n): n is MiniElement => n instanceof MiniElement);
  }
  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join('');
  }
  get nextElementSibling(): MiniElement | null {
    const p = this.parentElement;
    if (!p) return null;
    const sibs = p.children;
    return sibs[sibs.indexOf(this) + 1] ?? null;
  }
  get previousElementSibling(): MiniElement | null {
    const p = this.parentElement;
    if (!p) return null;
    const sibs = p.children;
    return sibs[sibs.indexOf(this) - 1] ?? null;
  }
  getAttribute(name: string): string | null {
    return this.attrs.has(name.toLowerCase()) ? this.attrs.get(name.toLowerCase())! : null;
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }
  getAttributeNames(): string[] {
    return [...this.attrs.keys()];
  }
  contains(other: MiniNode | null): boolean {
    for (let n: MiniNode | null = other; n; n = n.parentElement) if (n === this) return true;
    return false;
  }
  descendants(): MiniElement[] {
    const out: MiniElement[] = [];
    const walk = (e: MiniElement) => {
      for (const c of e.children) {
        out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelectorAll(sel: string): MiniElement[] {
    const groups = parseSelector(sel);
    return this.descendants().filter((e) => groups.some((g) => matchChain(e, g, this)));
  }
  querySelector(sel: string): MiniElement | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

export class MiniDocument extends MiniElement {
  constructor() {
    super('#document', new Map());
  }
  get documentElement(): MiniElement | null {
    return this.children[0] ?? null;
  }
  get body(): MiniElement | null {
    return this.querySelector('body');
  }
}

/** Parses an HTML string into a MiniDocument. */
export function parseHtml(html: string): MiniDocument {
  const doc = new MiniDocument();
  const stack: MiniElement[] = [doc];
  const top = () => stack[stack.length - 1];
  const append = (n: MiniNode) => {
    n.parentElement = top();
    top().childNodes.push(n);
  };
  let i = 0;
  const s = String(html);
  while (i < s.length) {
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      i = end < 0 ? s.length : end + 3;
      continue;
    }
    if (s.startsWith('<!', i) || s.startsWith('<?', i)) {
      const end = s.indexOf('>', i);
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    if (s.startsWith('</', i)) {
      const end = s.indexOf('>', i);
      const name = s.slice(i + 2, end < 0 ? s.length : end).trim().toLowerCase();
      i = end < 0 ? s.length : end + 1;
      for (let k = stack.length - 1; k > 0; k -= 1) {
        if (stack[k].localName === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    if (s[i] === '<' && /[a-zA-Z]/.test(s[i + 1] ?? '')) {
      const m = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(s.slice(i))!;
      const name = m[1].toLowerCase();
      let j = i + m[0].length;
      const attrs = new Map<string, string>();
      for (;;) {
        while (/\s/.test(s[j] ?? '')) j += 1;
        if (s[j] === '>' || s.startsWith('/>', j) || j >= s.length) break;
        const an = /^[^\s=>/]+/.exec(s.slice(j));
        if (!an) {
          j += 1;
          continue;
        }
        j += an[0].length;
        while (/\s/.test(s[j] ?? '')) j += 1;
        let val = '';
        if (s[j] === '=') {
          j += 1;
          while (/\s/.test(s[j] ?? '')) j += 1;
          const q = s[j];
          if (q === '"' || q === "'") {
            const end = s.indexOf(q, j + 1);
            val = s.slice(j + 1, end < 0 ? s.length : end);
            j = end < 0 ? s.length : end + 1;
          } else {
            const uv = /^[^\s>]+/.exec(s.slice(j));
            val = uv ? uv[0] : '';
            j += val.length;
          }
        }
        attrs.set(an[0].toLowerCase(), decode(val));
      }
      const selfClose = s.startsWith('/>', j);
      i = j + (selfClose ? 2 : 1);
      const el = new MiniElement(name, attrs);
      append(el);
      if (RAW.has(name)) {
        const end = s.toLowerCase().indexOf(`</${name}`, i);
        const body = s.slice(i, end < 0 ? s.length : end);
        const t = new MiniNode(name === 'script' || name === 'style' ? body : decode(body));
        t.parentElement = el;
        el.childNodes.push(t);
        const close = end < 0 ? s.length : s.indexOf('>', end);
        i = close < 0 ? s.length : close + 1;
        continue;
      }
      if (!VOID.has(name) && !selfClose) stack.push(el);
      continue;
    }
    const next = s.indexOf('<', i + 1);
    const text = s.slice(i, next < 0 ? s.length : next);
    append(new MiniNode(decode(text)));
    i = next < 0 ? s.length : next;
  }
  return doc;
}

// ---------------------------------------------------------------- selectors

interface Compound {
  tag: string | null;
  id: string | null;
  classes: string[];
  attrs: { name: string; op: string; value: string }[];
}
type Chain = { compound: Compound; combinator: ' ' | '>' | '+' | null }[];

function parseCompound(s: string): Compound {
  const c: Compound = { tag: null, id: null, classes: [], attrs: [] };
  const re = /^([a-zA-Z*][a-zA-Z0-9-]*)|#([\w-]+)|\.([\w-]+)|\[\s*([\w:-]+)\s*(?:([~^$*|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+)))?\s*\]/g;
  let m: RegExpExecArray | null;
  let pos = 0;
  while ((m = re.exec(s))) {
    if (m.index !== pos) throw new Error(`mini_dom: unsupported selector "${s}"`);
    pos = re.lastIndex;
    if (m[1]) c.tag = m[1] === '*' ? null : m[1].toLowerCase();
    else if (m[2]) c.id = m[2];
    else if (m[3]) c.classes.push(m[3]);
    else c.attrs.push({ name: m[4].toLowerCase(), op: m[5] ?? '', value: m[6] ?? m[7] ?? m[8] ?? '' });
  }
  if (pos !== s.length) throw new Error(`mini_dom: unsupported selector "${s}"`);
  return c;
}

function parseSelector(sel: string): Chain[] {
  return sel.split(',').map((group) => {
    const tokens = group
      .trim()
      .replace(/\s*([>+])\s*/g, ' $1 ')
      .split(/\s+/)
      .filter(Boolean);
    const chain: Chain = [];
    let comb: ' ' | '>' | '+' | null = null;
    for (const t of tokens) {
      if (t === '>' || t === '+') {
        comb = t;
        continue;
      }
      chain.push({ compound: parseCompound(t), combinator: chain.length ? (comb ?? ' ') : null });
      comb = null;
    }
    return chain;
  });
}

function matchCompound(e: MiniElement, c: Compound): boolean {
  if (c.tag && e.localName !== c.tag) return false;
  if (c.id && e.getAttribute('id') !== c.id) return false;
  const cls = (e.getAttribute('class') ?? '').split(/\s+/);
  if (c.classes.some((k) => !cls.includes(k))) return false;
  for (const a of c.attrs) {
    const v = e.getAttribute(a.name);
    if (v === null) return false;
    if (a.op === '=' && v !== a.value) return false;
    if (a.op === '^=' && !v.startsWith(a.value)) return false;
    if (a.op === '$=' && !v.endsWith(a.value)) return false;
    if (a.op === '*=' && !v.includes(a.value)) return false;
    if (a.op === '~=' && !v.split(/\s+/).includes(a.value)) return false;
  }
  return true;
}

function matchChain(e: MiniElement, chain: Chain, _scope: MiniElement): boolean {
  const match = (el: MiniElement | null, idx: number): boolean => {
    if (!el || !matchCompound(el, chain[idx].compound)) return false;
    if (idx === 0) return true;
    const comb = chain[idx].combinator;
    if (comb === '>') return match(el.parentElement, idx - 1);
    if (comb === '+') return match(el.previousElementSibling, idx - 1);
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (match(p, idx - 1)) return true;
    }
    return false;
  };
  return match(e, chain.length - 1);
}

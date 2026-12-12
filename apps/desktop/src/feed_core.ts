// RSS / Atom feeds for Journal Radar (pure, unit-tested): a small XML reader (no DTDs, no entity
// expansion beyond the five XML entities and character references), RSS 2.0, Atom 1.0 and
// RDF / RSS 1.0 parsing with DOIs from prism:doi, dc:identifier, ids and links, read state, and
// OPML import and export.

export interface XmlNode {
  /** Qualified name as written (`dc:creator`). */
  name: string;
  /** Local name, lower-cased (`creator`). */
  local: string;
  /** Prefix, lower-cased (`dc`), or ''. */
  prefix: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decodes the five XML entities and numeric character references; others are left as written. */
export function decodeXmlEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function makeNode(name: string, attrs: Record<string, string>): XmlNode {
  const i = name.indexOf(':');
  return { name, local: (i >= 0 ? name.slice(i + 1) : name).toLowerCase(), prefix: i >= 0 ? name.slice(0, i).toLowerCase() : '', attrs, children: [], text: '' };
}

/** Parses XML into a tree. Forgiving: unclosed elements are closed at the end; never throws. */
export function parseXml(src: string): XmlNode {
  const root = makeNode('#document', {});
  const stack: XmlNode[] = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) {
      top().text += decodeXmlEntities(src.slice(i));
      break;
    }
    if (lt > i) top().text += decodeXmlEntities(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9);
      top().text += src.slice(lt + 9, end < 0 ? n : end);
      i = end < 0 ? n : end + 3;
    } else if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt + 2);
      i = end < 0 ? n : end + 2;
    } else if (src.startsWith('<!', lt)) {
      // DOCTYPE and other declarations: skipped (internal subsets included), never expanded.
      let depth = 0;
      let j = lt + 2;
      for (; j < n; j++) {
        if (src[j] === '[') depth++;
        else if (src[j] === ']') depth--;
        else if (src[j] === '>' && depth <= 0) break;
      }
      i = j + 1;
    } else if (src[lt + 1] === '/') {
      const end = src.indexOf('>', lt);
      const name = src.slice(lt + 2, end < 0 ? n : end).trim();
      // Close up to the matching element (tolerates missing end tags).
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      i = end < 0 ? n : end + 1;
    } else {
      // Start tag: name, then attributes (quoted values may hold '>').
      let j = lt + 1;
      while (j < n && !/[\s/>]/.test(src[j])) j++;
      const name = src.slice(lt + 1, j);
      const attrs: Record<string, string> = {};
      let selfClosing = false;
      while (j < n) {
        while (j < n && /\s/.test(src[j])) j++;
        if (src[j] === '>') {
          j++;
          break;
        }
        if (src[j] === '/' && src[j + 1] === '>') {
          selfClosing = true;
          j += 2;
          break;
        }
        let k = j;
        while (k < n && !/[\s=/>]/.test(src[k])) k++;
        const an = src.slice(j, k);
        j = k;
        while (j < n && /\s/.test(src[j])) j++;
        let val = '';
        if (src[j] === '=') {
          j++;
          while (j < n && /\s/.test(src[j])) j++;
          const q = src[j];
          if (q === '"' || q === "'") {
            const end = src.indexOf(q, j + 1);
            val = src.slice(j + 1, end < 0 ? n : end);
            j = end < 0 ? n : end + 1;
          } else {
            let e = j;
            while (e < n && !/[\s>]/.test(src[e])) e++;
            val = src.slice(j, e);
            j = e;
          }
        }
        if (an) attrs[an] = decodeXmlEntities(val);
        if (k === j && !an) j++;
      }
      if (!name) {
        i = j;
        continue;
      }
      const node = makeNode(name, attrs);
      top().children.push(node);
      if (!selfClosing) stack.push(node);
      i = j;
    }
  }
  return root;
}

/** First child with this local name (and prefix, if given). */
export function child(node: XmlNode | undefined, local: string, prefix?: string): XmlNode | undefined {
  return node?.children.find((c) => c.local === local && (prefix === undefined || c.prefix === prefix));
}

export function childrenNamed(node: XmlNode | undefined, local: string, prefix?: string): XmlNode[] {
  return node?.children.filter((c) => c.local === local && (prefix === undefined || c.prefix === prefix)) ?? [];
}

/** All text in a node, including its children's (XHTML content in Atom). */
export function deepText(node: XmlNode | undefined): string {
  if (!node) return '';
  return node.text + node.children.map(deepText).join('');
}

/** Plain text from HTML (tags removed, entities decoded, spaces collapsed). */
export function htmlToText(s: string): string {
  return decodeXmlEntities(
    s
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>|<\/p>/gi, ' ')
      .replace(/<[^>]*>/g, '')
  )
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>]+)/;

/** A DOI from text that names one (`doi:`, `info:doi/`, a doi.org link or a publisher /doi/ path). */
export function doiFromIdentifier(raw: string | undefined): string {
  if (!raw) return '';
  let s = raw.trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // Not percent-encoded text; use it as it is.
  }
  const m = DOI_RE.exec(s);
  if (!m) return '';
  // Trailing punctuation and publisher suffixes (/abstract, /full, /pdf, query strings) are not part of the DOI.
  return m[1]
    .replace(/[?#].*$/, '')
    .replace(/\/(abstract|full|pdf|epdf|html|meta|suppl)(\/.*)?$/i, '')
    .replace(/[.,;:)\]]+$/, '')
    .toLowerCase();
}

/** A DOI found in a link: doi.org links, and publisher addresses with `/doi/` in their path. */
export function doiFromLink(url: string | undefined): string {
  if (!url) return '';
  if (/^https?:\/\/(dx\.)?doi\.org\//i.test(url) || /\/doi\/(abs\/|full\/|pdf\/|epdf\/|epub\/)?10\./i.test(url)) return doiFromIdentifier(url);
  return '';
}

export interface ParsedFeedItem {
  /** Stable key within the feed: guid / id, else link, else DOI, else title. */
  key: string;
  title: string;
  link: string;
  doi: string;
  authors: string[];
  /** YYYY-MM-DD when the feed dates the entry, else ''. */
  published: string;
  summary: string;
  journal: string;
}

export interface ParsedFeed {
  format: 'rss' | 'atom' | 'rdf';
  title: string;
  link: string;
  items: ParsedFeedItem[];
}

function isoDay(raw: string | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : /^\d{4}$/.test(s) ? s : '';
}

function textOf(node: XmlNode | undefined): string {
  return htmlToText(deepText(node));
}

/** Authors from dc:creator, RSS author ("mail (Name)") and Atom author/name. */
function authorsOf(item: XmlNode): string[] {
  const out: string[] = [];
  for (const c of item.children) {
    if (c.local === 'creator' || c.local === 'contributor') {
      // Some feeds put every author in one dc:creator, separated by commas or semicolons.
      const t = textOf(c);
      const parts = t.includes(';') ? t.split(';') : t.split(/,\s*(?=[^,]+\s[^,]+)|\band\b/);
      for (const p of parts) if (p.trim()) out.push(p.trim());
    } else if (c.local === 'author') {
      const name = child(c, 'name');
      const t = name ? textOf(name) : textOf(c).replace(/^\S+@\S+\s*\((.*)\)$/, '$1');
      if (t && !/^\S+@\S+$/.test(t)) out.push(t);
    }
  }
  return [...new Set(out)].slice(0, 50);
}

function itemDoi(item: XmlNode, link: string, extraLinks: string[]): string {
  for (const c of item.children) {
    if (c.local === 'doi') {
      const d = doiFromIdentifier(textOf(c));
      if (d) return d;
    }
  }
  for (const c of item.children) {
    if (c.local === 'identifier' || c.local === 'guid' || c.local === 'id') {
      const t = textOf(c);
      const d = /^(doi:|info:doi\/|https?:\/\/(dx\.)?doi\.org\/)/i.test(t) || c.local === 'identifier' ? doiFromIdentifier(t) : doiFromLink(t);
      if (d) return d;
    }
  }
  for (const l of [link, ...extraLinks]) {
    const d = doiFromLink(l);
    if (d) return d;
  }
  // A description that spells out "DOI: 10…" or links doi.org.
  const desc = deepText(child(item, 'description') ?? child(item, 'summary') ?? child(item, 'content'));
  const m = /(?:\bdoi:\s*|doi\.org\/)(10\.\d{4,9}\/[^\s"'<>]+)/i.exec(decodeXmlEntities(desc));
  return m ? doiFromIdentifier(m[1]) : '';
}

function itemOf(item: XmlNode, format: ParsedFeed['format'], feedTitle: string): ParsedFeedItem {
  let link = '';
  const extraLinks: string[] = [];
  if (format === 'atom') {
    for (const l of childrenNamed(item, 'link')) {
      const rel = (l.attrs.rel ?? 'alternate').toLowerCase();
      if (rel === 'alternate' && !link) link = l.attrs.href ?? '';
      else if (l.attrs.href) extraLinks.push(l.attrs.href);
    }
  } else {
    link = textOf(child(item, 'link', '')) || item.attrs['rdf:about'] || '';
  }
  const guid = textOf(child(item, 'guid') ?? child(item, 'id'));
  const doi = itemDoi(item, link, extraLinks);
  const title = textOf(child(item, 'title')) || '(untitled)';
  const summaryNode = child(item, 'summary') ?? child(item, 'description') ?? child(item, 'content') ?? child(item, 'encoded');
  const date = textOf(child(item, 'pubdate')) || textOf(child(item, 'date', 'dc')) || textOf(child(item, 'published')) || textOf(child(item, 'updated')) || textOf(child(item, 'coverdate')) || textOf(child(item, 'publicationdate'));
  const journal = textOf(child(item, 'publicationname')) || textOf(child(item, 'source', 'dc')) || feedTitle;
  return {
    key: (guid || link || (doi ? `doi:${doi}` : '') || title).slice(0, 500),
    title,
    link: /^https?:\/\//i.test(link) ? link : '',
    doi,
    authors: authorsOf(item),
    published: isoDay(date),
    summary: textOf(summaryNode).slice(0, 800),
    journal,
  };
}

/** Parses an RSS 2.0, Atom 1.0 or RDF / RSS 1.0 document; throws a plain-words error otherwise. */
export function parseFeed(xml: string): ParsedFeed {
  const doc = parseXml(xml.replace(/^﻿/, ''));
  const rootEl = doc.children.find((c) => c.local === 'rss' || c.local === 'feed' || c.local === 'rdf');
  if (!rootEl) {
    if (/<html[\s>]/i.test(xml.slice(0, 2000))) throw new Error('this address is a web page, not a feed; look on the page for an RSS or Atom link');
    throw new Error('this is not an RSS, Atom or RDF feed');
  }
  if (rootEl.local === 'feed') {
    const title = textOf(child(rootEl, 'title'));
    const link = childrenNamed(rootEl, 'link').find((l) => (l.attrs.rel ?? 'alternate') === 'alternate')?.attrs.href ?? '';
    return { format: 'atom', title, link, items: childrenNamed(rootEl, 'entry').map((e) => itemOf(e, 'atom', title)) };
  }
  if (rootEl.local === 'rss') {
    const channel = child(rootEl, 'channel');
    const title = textOf(child(channel, 'title'));
    return { format: 'rss', title, link: textOf(child(channel, 'link')), items: childrenNamed(channel, 'item').map((e) => itemOf(e, 'rss', title)) };
  }
  // RDF: items are siblings of the channel.
  const channel = child(rootEl, 'channel');
  const title = textOf(child(channel, 'title'));
  return { format: 'rdf', title, link: textOf(child(channel, 'link')), items: childrenNamed(rootEl, 'item').map((e) => itemOf(e, 'rdf', title)) };
}

// ------------------------------------------------------------------------------------------
// Subscriptions, items and read state
// ------------------------------------------------------------------------------------------

export interface FeedSubscription {
  id: string;
  url: string;
  title: string;
  addedAtMs: number;
  lastFetchedAtMs: number;
  lastError: string;
  /** Refresh every N hours while the app is open; 0 = only when you press Refresh. */
  refreshHours: number;
}

export interface StoredFeedItem extends ParsedFeedItem {
  feedId: string;
  firstSeenMs: number;
}

export interface FeedState {
  feeds: FeedSubscription[];
  items: StoredFeedItem[];
  /** Keys (`feedId|key`) of entries marked read. */
  read: string[];
}

/** Most entries kept per feed (newest first). */
export const MAX_ITEMS_PER_FEED = 200;

export function emptyFeedState(): FeedState {
  return { feeds: [], items: [], read: [] };
}

export function itemId(it: Pick<StoredFeedItem, 'feedId' | 'key'>): string {
  return `${it.feedId}|${it.key}`;
}

/** Normalises a typed feed address: trims, adds https://, upgrades http:// (downloads are https only). */
export function normalizeFeedUrl(raw: string): { url: string; upgraded: boolean } | { error: string } {
  let s = raw.trim();
  if (!s) return { error: 'Type or paste the address of an RSS or Atom feed.' };
  if (/^feed:\/\//i.test(s)) s = s.replace(/^feed:\/\//i, 'https://');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  let upgraded = false;
  if (/^http:\/\//i.test(s)) {
    s = s.replace(/^http:\/\//i, 'https://');
    upgraded = true;
  }
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { error: 'That is not a web address.' };
  }
  if (u.protocol !== 'https:') return { error: 'Feeds are downloaded over https:// only.' };
  if (u.username || u.password) return { error: 'Feed addresses may not hold a user name or password.' };
  if (u.port) return { error: 'Feed addresses may not name a port.' };
  return { url: u.toString(), upgraded };
}

export function feedHostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Merges a fetched feed into the state: new entries are added, known ones keep their read state. */
export function mergeFetchedItems(st: FeedState, feedId: string, parsed: ParsedFeed, now = Date.now()): { added: number } {
  const known = new Map(st.items.filter((i) => i.feedId === feedId).map((i) => [i.key, i]));
  let added = 0;
  const fresh: StoredFeedItem[] = [];
  for (const p of parsed.items) {
    const prev = known.get(p.key);
    if (prev) {
      Object.assign(prev, { ...p, feedId, firstSeenMs: prev.firstSeenMs });
      continue;
    }
    if (fresh.some((f) => f.key === p.key)) continue;
    fresh.push({ ...p, feedId, firstSeenMs: now });
    added++;
  }
  const mine = [...fresh, ...st.items.filter((i) => i.feedId === feedId)]
    .sort((a, b) => (b.published || '').localeCompare(a.published || '') || b.firstSeenMs - a.firstSeenMs)
    .slice(0, MAX_ITEMS_PER_FEED);
  const keep = new Set(mine.map(itemId));
  st.items = [...st.items.filter((i) => i.feedId !== feedId), ...mine];
  // Read marks for entries that dropped off the end are forgotten.
  st.read = st.read.filter((k) => !k.startsWith(`${feedId}|`) || keep.has(k));
  const feed = st.feeds.find((f) => f.id === feedId);
  if (feed) {
    if (!feed.title && parsed.title) feed.title = parsed.title;
    feed.lastFetchedAtMs = now;
    feed.lastError = '';
  }
  return { added };
}

export function isRead(st: FeedState, it: StoredFeedItem): boolean {
  return st.read.includes(itemId(it));
}

export function setRead(st: FeedState, items: StoredFeedItem[], read: boolean): void {
  const ids = new Set(items.map(itemId));
  st.read = read ? [...new Set([...st.read, ...ids])] : st.read.filter((k) => !ids.has(k));
}

export function unreadCount(st: FeedState, feedId?: string): number {
  const read = new Set(st.read);
  return st.items.filter((i) => (!feedId || i.feedId === feedId) && !read.has(itemId(i))).length;
}

/** Feeds due for an automatic refresh (those with an interval whose time has come). */
export function feedsDue(st: FeedState, now = Date.now()): FeedSubscription[] {
  return st.feeds.filter((f) => f.refreshHours > 0 && now - f.lastFetchedAtMs >= f.refreshHours * 3600_000);
}

export function removeFeed(st: FeedState, feedId: string): void {
  st.feeds = st.feeds.filter((f) => f.id !== feedId);
  st.items = st.items.filter((i) => i.feedId !== feedId);
  st.read = st.read.filter((k) => !k.startsWith(`${feedId}|`));
}

/** Keeps well-formed parts of saved state. */
export function normalizeFeedState(raw: unknown): FeedState {
  const o = (raw ?? {}) as Partial<FeedState>;
  const feeds = (Array.isArray(o.feeds) ? o.feeds : [])
    .filter((f): f is FeedSubscription => Boolean(f && typeof f.id === 'string' && typeof f.url === 'string' && /^https:\/\//.test(f.url)))
    .map((f) => ({ ...f, title: String(f.title ?? ''), lastError: String(f.lastError ?? ''), lastFetchedAtMs: Number(f.lastFetchedAtMs) || 0, addedAtMs: Number(f.addedAtMs) || 0, refreshHours: [0, 1, 6, 24].includes(Number(f.refreshHours)) ? Number(f.refreshHours) : 0 }));
  const ids = new Set(feeds.map((f) => f.id));
  const items = (Array.isArray(o.items) ? o.items : []).filter((i): i is StoredFeedItem => Boolean(i && ids.has(i.feedId) && typeof i.key === 'string' && typeof i.title === 'string'));
  const read = (Array.isArray(o.read) ? o.read : []).filter((k): k is string => typeof k === 'string');
  return { feeds, items, read };
}

// ------------------------------------------------------------------------------------------
// OPML
// ------------------------------------------------------------------------------------------

/** Feed subscriptions listed in an OPML file (nested outlines included). */
export function parseOpml(xml: string): { url: string; title: string }[] {
  const doc = parseXml(xml);
  const out: { url: string; title: string }[] = [];
  const walk = (n: XmlNode) => {
    for (const c of n.children) {
      if (c.local === 'outline') {
        const url = c.attrs.xmlUrl ?? c.attrs.xmlurl ?? c.attrs.url ?? '';
        if (url && /^(https?|feed):\/\//i.test(url)) out.push({ url, title: c.attrs.title ?? c.attrs.text ?? '' });
      }
      walk(c);
    }
  };
  walk(doc);
  if (!doc.children.some((c) => c.local === 'opml')) throw new Error('this is not an OPML file');
  return out;
}

function xmlAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** An OPML 2.0 file listing the subscriptions (XML text, built by joining escaped parts). */
export function toOpml(feeds: FeedSubscription[], now = new Date()): string {
  const outline = (f: FeedSubscription) => {
    const name = xmlAttr(f.title || f.url);
    return ['    <outline type="rss" text="', name, '" title="', name, '" xmlUrl="', xmlAttr(f.url), '"/>'].join('');
  };
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    '    <title>Folio Studio feeds</title>',
    ['    <dateCreated>', xmlAttr(now.toUTCString()), '</dateCreated>'].join(''),
    '  </head>',
    '  <body>',
    ...feeds.map(outline),
    '  </body>',
    '</opml>',
  ];
  return lines.join('\n') + '\n';
}

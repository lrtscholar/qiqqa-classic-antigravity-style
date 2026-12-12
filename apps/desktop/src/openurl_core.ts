// OpenURL "Library lookup" (pure, unit-tested): the user's library link resolver and an OpenURL
// 1.0 (Z39.88-2004, key/encoded-value) link built from an item's metadata, so the library's
// resolver can show its holdings and full-text links for the item.

import { loadLocalJson, saveLocalJson } from './local_store';
import { creatorsOf, fieldText, formatItemDate, type CslItem } from './csl_item';

const KEY = 'folio_openurl_v1';

export interface OpenUrlPrefs {
  /** Base address of the library's link resolver, e.g. https://resolver.example.edu/openurl. */
  resolver: string;
  /** Open the link through the library proxy learned by the browser extension, when there is one. */
  useProxy: boolean;
}

export function loadOpenUrlPrefs(): OpenUrlPrefs {
  return loadLocalJson<OpenUrlPrefs>(
    KEY,
    'the library lookup setting',
    (v) => {
      const o = v as Partial<OpenUrlPrefs> | null;
      return o && typeof o.resolver === 'string' ? { resolver: o.resolver, useProxy: o.useProxy !== false } : null;
    },
    () => ({ resolver: '', useProxy: true })
  );
}

export function saveOpenUrlPrefs(p: OpenUrlPrefs): void {
  saveLocalJson(KEY, p, 'the library lookup setting');
}

/** Checks a resolver address; returns it tidied, or an error in plain words. */
export function checkResolverUrl(raw: string): { url: string } | { error: string } {
  const s = raw.trim();
  if (!s) return { url: '' };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { error: 'That is not a web address. Ask your library for its OpenURL (link resolver) address.' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'The resolver address must start with https:// or http://.' };
  if (u.username || u.password) return { error: 'The resolver address may not hold a user name or password.' };
  return { url: u.toString() };
}

const GENRE: Record<string, { fmt: 'journal' | 'book'; genre: string }> = {
  'article-journal': { fmt: 'journal', genre: 'article' },
  'article-magazine': { fmt: 'journal', genre: 'article' },
  'article-newspaper': { fmt: 'journal', genre: 'article' },
  article: { fmt: 'journal', genre: 'article' },
  review: { fmt: 'journal', genre: 'article' },
  'review-book': { fmt: 'journal', genre: 'article' },
  'paper-conference': { fmt: 'book', genre: 'proceeding' },
  book: { fmt: 'book', genre: 'book' },
  chapter: { fmt: 'book', genre: 'bookitem' },
  report: { fmt: 'book', genre: 'report' },
  thesis: { fmt: 'book', genre: 'document' },
};

function pagesOf(p: string): { spage: string; epage: string } {
  const m = /^\s*([A-Za-z]?\d+)\s*[-–—]+\s*([A-Za-z]?\d+)\s*$/.exec(p);
  return m ? { spage: m[1], epage: m[2] } : { spage: p.trim(), epage: '' };
}

/** OpenURL 1.0 KEV pairs for an item (only fields it has). */
export function openUrlPairs(item: CslItem): [string, string][] {
  const g = GENRE[item.type] ?? { fmt: 'book', genre: 'document' };
  const pairs: [string, string][] = [
    ['url_ver', 'Z39.88-2004'],
    ['ctx_ver', 'Z39.88-2004'],
    ['rfr_id', 'info:sid/folio-studio'],
    ['rft_val_fmt', `info:ofi/fmt:kev:mtx:${g.fmt}`],
    ['rft.genre', g.genre],
  ];
  const add = (k: string, v: string) => {
    const t = v.trim();
    if (t) pairs.push([k, t]);
  };
  const doi = fieldText(item, 'DOI').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  if (doi) pairs.splice(3, 0, ['rft_id', `info:doi/${doi}`]);
  const pmid = fieldText(item, 'PMID');
  if (pmid) pairs.splice(3, 0, ['rft_id', `info:pmid/${pmid}`]);
  const title = fieldText(item, 'title');
  const container = fieldText(item, 'container-title');
  if (g.fmt === 'journal') {
    add('rft.atitle', title);
    add('rft.jtitle', container);
    add('rft.stitle', fieldText(item, 'container-title-short') || fieldText(item, 'journalAbbreviation'));
    add('rft.volume', fieldText(item, 'volume'));
    add('rft.issue', fieldText(item, 'issue'));
    add('rft.issn', fieldText(item, 'ISSN').split(/[,;\s]+/)[0] ?? '');
  } else {
    if (g.genre === 'bookitem' || g.genre === 'proceeding') {
      add('rft.atitle', title);
      add('rft.btitle', container);
    } else add('rft.btitle', title);
    add('rft.pub', fieldText(item, 'publisher'));
    add('rft.place', fieldText(item, 'publisher-place'));
    add('rft.edition', fieldText(item, 'edition'));
    add('rft.series', fieldText(item, 'collection-title'));
    add('rft.isbn', fieldText(item, 'ISBN').split(/[,;\s]+/)[0] ?? '');
  }
  const page = fieldText(item, 'page');
  if (page) {
    const { spage, epage } = pagesOf(page);
    add('rft.spage', spage);
    add('rft.epage', epage);
    add('rft.pages', page);
  }
  add('rft.date', formatItemDate(item.issued));
  const creators = creatorsOf(item).filter((c) => c.role === 'author' || c.role === 'editor');
  const first = creators[0];
  if (first) {
    if (first.literal) add('rft.aucorp', first.literal);
    else {
      add('rft.aulast', first.family);
      add('rft.aufirst', first.given);
    }
  }
  for (const c of creators.slice(0, 20)) add('rft.au', c.literal || [c.family, c.given].filter(Boolean).join(', '));
  return pairs;
}

/** The resolver link for an item, or null when no resolver is set. */
export function buildOpenUrl(resolver: string, item: CslItem): string | null {
  const base = resolver.trim();
  if (!base) return null;
  const query = openUrlPairs(item)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const sep = base.includes('?') ? (/[?&]$/.test(base) ? '' : '&') : '?';
  return `${base}${sep}${query}`;
}

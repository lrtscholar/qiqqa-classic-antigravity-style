// Cite-as-you-write formatting (pure, unit-tested): turns picked references into the citation
// syntax an editor plugin asks for over GET /folio/cayw (Pandoc, LaTeX, BibLaTeX, natbib, Typst,
// MultiMarkdown and scannable cites), and plans the rendered answers (a formatted citation or
// bibliography in a CSL style, or CSL-JSON) that cayw_answer.ts produces.

import type { DocRecord } from './bridge';
import { citeIdOf } from './csl_items_core';

/** Formats written from the picks alone. */
export type CaywTextFormat = 'pandoc' | 'latex' | 'biblatex' | 'natbib' | 'typst' | 'mmd' | 'scannable-cite';
/** Formats that need the library records (rendered by the CSL engine, or CSL-JSON). */
export type CaywRenderedFormat = 'formatted-citation' | 'formatted-bibliography' | 'json';
export type CaywFormat = CaywTextFormat | CaywRenderedFormat;

export function isRenderedCayw(format: CaywFormat): format is CaywRenderedFormat {
  return format === 'formatted-citation' || format === 'formatted-bibliography' || format === 'json';
}

export const CAYW_FORMATS: { id: CaywFormat; label: string }[] = [
  { id: 'pandoc', label: 'Pandoc Markdown ([@key])' },
  { id: 'latex', label: 'LaTeX (\\cite{key})' },
  { id: 'biblatex', label: 'BibLaTeX (\\autocite{key})' },
  { id: 'natbib', label: 'natbib (\\citep{key})' },
  { id: 'typst', label: 'Typst (@key)' },
  { id: 'mmd', label: 'MultiMarkdown ([#key][])' },
  { id: 'scannable-cite', label: 'Scannable cite ({ | Author, Year | | |folio:key})' },
  { id: 'formatted-citation', label: 'Formatted citation (your default citation style)' },
  { id: 'formatted-bibliography', label: 'Formatted bibliography (your default citation style)' },
  { id: 'json', label: 'CSL-JSON' },
];

export const LOCATOR_LABELS: { id: string; short: string }[] = [
  { id: 'page', short: 'p.' },
  { id: 'chapter', short: 'chap.' },
  { id: 'section', short: 'sec.' },
  { id: 'paragraph', short: 'para.' },
  { id: 'figure', short: 'fig.' },
  { id: 'table', short: 'tbl.' },
  { id: 'volume', short: 'vol.' },
  { id: 'line', short: 'l.' },
  { id: 'note', short: 'n.' },
];

export interface CaywPick {
  /** Picker identity. The citekey is the external editor label. */
  docId?: string;
  citekey: string;
  /** "Smith", "Smith & Jones" or "Smith et al." for scannable cites. */
  shortAuthor?: string;
  year?: string;
  locator?: string;
  /** Locator label id (default page). */
  label?: string;
  prefix?: string;
  suffix?: string;
  suppressAuthor?: boolean;
}

export interface CaywOptions {
  /** Pandoc: wrap the citation in [ ] (default true). */
  brackets?: boolean;
  /** LaTeX family: the command name (cite, citep, parencite, autocite…). */
  command?: string;
}

/** "p. 12" / "pp. 12–14" / "chap. 3" for a locator. */
export function locatorText(locator: string, label = 'page'): string {
  const loc = locator.trim();
  if (!loc) return '';
  const l = LOCATOR_LABELS.find((x) => x.id === label) ?? LOCATOR_LABELS[0];
  const plural = l.id === 'page' && /[-–,&]/.test(loc);
  return `${plural ? 'pp.' : l.short} ${loc.replace(/--?/g, '–')}`;
}

function latexLocator(p: CaywPick): string {
  return locatorText(p.locator ?? '', p.label).replace(/ /, '~');
}

const has = (s?: string) => !!(s && s.trim());

function pandocItem(p: CaywPick): string {
  const parts = [`${has(p.prefix) ? `${p.prefix!.trim()} ` : ''}${p.suppressAuthor ? '-' : ''}@${p.citekey}`];
  const tail = [locatorText(p.locator ?? '', p.label), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
  return tail ? `${parts[0]}, ${tail}` : parts[0];
}

function latexOptional(p: CaywPick): string {
  const loc = [latexLocator(p), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
  if (has(p.prefix)) return `[${p.prefix!.trim()}][${loc}]`;
  return loc ? `[${loc}]` : '';
}

function typstLabel(key: string): string {
  return /^[A-Za-z0-9_][A-Za-z0-9_:.-]*$/.test(key) && !/[.:]$/.test(key) ? `@${key}` : `#cite(label("${key.replace(/["\\]/g, '')}"))`;
}

/**
 * Formats the picks for an editor. Returns '' when nothing was picked. For the rendered formats
 * this is only the list of citekeys (the picker's preview); cayw_answer.ts writes the answer.
 */
export function formatCayw(picks: CaywPick[], format: CaywFormat, opts: CaywOptions = {}): string {
  const items = picks.filter((p) => has(p.citekey));
  if (items.length === 0) return '';
  if (isRenderedCayw(format)) return items.map((p) => `@${p.citekey}`).join('; ');
  const command = (opts.command ?? '').replace(/[^A-Za-z*]/g, '');
  const anyExtras = items.some((p) => has(p.locator) || has(p.prefix) || has(p.suffix));
  switch (format) {
    case 'pandoc': {
      const body = items.map(pandocItem).join('; ');
      return opts.brackets === false ? body : `[${body}]`;
    }
    case 'latex':
    case 'natbib': {
      const cmd = command || (format === 'natbib' ? 'citep' : 'cite');
      if (!anyExtras) return `\\${cmd}{${items.map((p) => p.citekey).join(',')}}`;
      return items.map((p) => `\\${cmd}${latexOptional(p)}{${p.citekey}}`).join('; ');
    }
    case 'biblatex': {
      const cmd = command || 'autocite';
      if (!anyExtras) return `\\${cmd}{${items.map((p) => p.citekey).join(',')}}`;
      if (items.length === 1) return `\\${cmd}${latexOptional(items[0])}{${items[0].citekey}}`;
      // Multicite form: each key keeps its own pre- and postnote.
      const multi = /s$/.test(cmd) ? cmd : `${cmd}s`;
      return `\\${multi}${items
        .map((p) => {
          const post = [latexLocator(p), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
          return `[${(p.prefix ?? '').trim()}][${post}]{${p.citekey}}`;
        })
        .join('')}`;
    }
    case 'typst':
      return items
        .map((p) => {
          const supplement = [locatorText(p.locator ?? '', p.label), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
          const ref = typstLabel(p.citekey);
          const core = supplement ? (ref.startsWith('@') ? `${ref}[${supplement}]` : `#cite(label("${p.citekey}"), supplement: [${supplement}])`) : ref;
          return has(p.prefix) ? `${p.prefix!.trim()} ${core}` : core;
        })
        .join(' ');
    case 'mmd':
      return items
        .map((p) => {
          const loc = [locatorText(p.locator ?? '', p.label), (p.suffix ?? '').trim()].filter(Boolean).join(' ');
          return `[${loc}][#${p.citekey}]`;
        })
        .join('');
    case 'scannable-cite':
      return items
        .map((p) => {
          const who = `${p.suppressAuthor ? '-' : ''}${p.shortAuthor || p.citekey}, ${p.year || 'n.d.'}`;
          return `{ ${(p.prefix ?? '').trim()} | ${who} | ${locatorText(p.locator ?? '', p.label)} | ${(p.suffix ?? '').trim()} |folio:${p.citekey}}`;
        })
        .join('');
  }
}

/**
 * What the CSL engine renders for a rendered format: one citation cluster of the picks (with
 * their locators), or a bibliography of them. Prefixes, suffixes and "omit author" are not part
 * of a CSL render and are left out. `null` for CSL-JSON and the text formats.
 */
export function caywRenderPlan(
  picks: CaywPick[], format: CaywFormat, itemIds?: ReadonlyMap<string, string>,
): { clusters: { id: string; locator?: string; label?: string }[][]; bibliography: boolean } | null {
  const items = picks.filter((p) => has(p.citekey));
  if (format === 'formatted-citation') {
    return {
      clusters: [items.map((p) => {
        const id = (p.docId && itemIds?.get(p.docId)) || p.citekey;
        const locator = p.locator?.trim();
        return locator ? { id, locator, label: p.label || 'page' } : { id };
      })],
      bibliography: false,
    };
  }
  if (format === 'formatted-bibliography') return { clusters: [], bibliography: true };
  return null;
}

/** The picks' citekeys, each once, in order (a bibliography lists a paper once). */
export function uniquePickKeys(picks: CaywPick[]): string[] {
  return [...new Set(picks.map((p) => p.citekey.trim()).filter(Boolean))];
}

/** The library records for the picks, in pick order, each once. */
export function docsForPicks(docs: DocRecord[], picks: CaywPick[]): DocRecord[] {
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  const byKey = new Map<string, DocRecord | null>();
  for (const doc of docs) {
    const key = citeIdOf(doc);
    byKey.set(key, byKey.has(key) ? null : doc);
  }
  const picked = new Map<string, DocRecord>();
  for (const pick of picks) {
    const doc = pick.docId ? byId.get(pick.docId) : byKey.get(pick.citekey.trim());
    if (doc) picked.set(doc.id, doc);
  }
  return [...picked.values()];
}

export function caywKeyCounts(docs: DocRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const doc of docs) {
    const key = citeIdOf(doc);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function caywKeyConflict(picks: CaywPick[], counts: ReadonlyMap<string, number>): string | null {
  const conflicts = uniquePickKeys(picks).filter((key) => (counts.get(key) ?? 0) > 1);
  if (!conflicts.length) return null;
  const keys = conflicts.map((key) => `“${key}”`).join(', ');
  return `Multiple papers share the citation key ${keys}. Assign and pin unique citation keys in the library, then try again.`;
}

/** CSL can identify each exact paper even when the user's external editor keys collide. */
export function caywCslIds(docs: DocRecord[], counts: ReadonlyMap<string, number>): Map<string, string> {
  const reserved = new Set(counts.keys());
  const ids = new Map<string, string>();
  for (const doc of docs) {
    const key = citeIdOf(doc);
    let id = key;
    if ((counts.get(key) ?? 0) > 1) {
      id = `folio:${doc.id}`;
      while (reserved.has(id)) id = `folio:${id}`;
      reserved.add(id);
    }
    ids.set(doc.id, id);
  }
  return ids;
}

export const CONNECTOR_BASE = 'http://127.0.0.1:23119';

/** What a pull URL exports: the library, a collection (by id; optionally with its subcollections), a smart collection or a tag. */
export type PullScope = { kind: 'library' } | { kind: 'collection'; id: string; subcollections: boolean } | { kind: 'smart'; id: string } | { kind: 'tag'; tag: string };

/**
 * The /folio/export address for a scope and format. Without `token` the address is meant for a
 * client that sends the X-Folio-Token header; with it, for tools that can only fetch a URL
 * (biber's `location=remote`), which puts the token in the file.
 */
export function pullExportUrl(scope: PullScope, format: string, token?: string | null, library?: string): string {
  const q = new URLSearchParams({ format });
  if (library) q.set('library', library);
  if (scope.kind === 'collection' || scope.kind === 'smart') q.set('collection', scope.id);
  if (scope.kind === 'collection' && scope.subcollections) q.set('subcollections', '1');
  if (scope.kind === 'tag') q.set('tag', scope.tag);
  if (token) q.set('token', token);
  return `${CONNECTOR_BASE}/folio/export?${q.toString()}`;
}

/** A curl command for a pull URL that reads the token from an environment variable, so the command can be shared or committed. */
export function pullCurlCommand(scope: PullScope, format: string, outFile: string, library?: string): string {
  return `curl -sf -H "X-Folio-Token: $FOLIO_TOKEN" "${pullExportUrl(scope, format, null, library)}" -o ${/^[\w.\/-]+$/.test(outFile) ? outFile : `'${outFile.replace(/'/g, '')}'`}`;
}

/** Ready-to-copy curl lines for the Settings help text. */
export function caywCurlExamples(token: string, library?: string): string[] {
  const t = token || '<token>';
  return [
    `curl -s -H "X-Folio-Token: ${t}" "http://127.0.0.1:23119/folio/cayw?format=pandoc"`,
    `curl -s "http://127.0.0.1:23119/folio/cayw?format=biblatex&token=${t}"`,
    `curl -s -H "X-Folio-Token: ${t}" "${pullExportUrl({ kind: 'library' }, 'bibtex', null, library)}" -o library.bib`,
    `curl -s -H "X-Folio-Token: ${t}" "${pullExportUrl({ kind: 'collection', id: 'Thesis', subcollections: false }, 'csljson', null, library)}" -o thesis.json`,
    `curl -s -H "X-Folio-Token: ${t}" "${pullExportUrl({ kind: 'collection', id: 'Thesis', subcollections: true }, 'biblatex', null, library)}" -o thesis.bib`,
  ];
}

/**
 * How long the picker stays open. The desktop gives up on the editor's request 120 seconds
 * after the picker is shown (cmd_cite.rs CAYW_SHOWN_LIMIT); the picker closes a little earlier
 * so the editor gets a clear answer instead of a timeout.
 */
export const CAYW_PICKER_MS = 115_000;

/**
 * What to tell the user after a picker closes. `delivered` is whether the editor was still
 * waiting for the answer; when it was not, the citation goes to the clipboard instead.
 */
export function caywOutcome(text: string, delivered: boolean, reason: 'done' | 'expired' = 'done'): { copy: boolean; message: string | null } {
  if (!text) return { copy: false, message: reason === 'expired' ? 'The citation picker closed: your editor stops waiting after two minutes.' : null };
  if (reason === 'expired') return { copy: true, message: 'The citation picker closed after two minutes; the citation was copied to the clipboard.' };
  if (!delivered) return { copy: true, message: 'Your editor stopped waiting; the citation was copied to the clipboard.' };
  return { copy: false, message: 'Sent the citation to your editor.' };
}

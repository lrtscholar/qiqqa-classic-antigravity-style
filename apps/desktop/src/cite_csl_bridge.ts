// Installed CSL styles for the InCite popup and the Word (.docx) export of the Academic Writer.
// Both render through renderCitations (csl_render.ts), the path Create Bibliography uses, so a
// citation looks the same everywhere. Desktop only: the browser build has no CSL engine, and
// these callers then keep their built-in formatters.

import type { DocRecord } from './bridge';
import { citeIdOf, distinctCslItems } from './csl_items_core';
import { cslEngineAvailable, renderCitations, type RenderedEntry, type RenderedPiece } from './csl_render';
import { loadCitePrefs, loadCslLibrary, type CslLibrary } from './csl_style_store';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';

export interface CslStyleChoice {
  key: string;
  title: string;
}

export class AmbiguousCitationKeyError extends Error {}

let libMemo: Promise<CslLibrary> | null = null;

function library(): Promise<CslLibrary> {
  libMemo ??= loadCslLibrary().catch((e) => {
    libMemo = null;
    throw e;
  });
  return libMemo;
}

/** Forgets the cached style list (after installing or removing a style). */
export function forgetCslStyleList(): void {
  libMemo = null;
}

/** Installed styles and the default one, or null in the browser build. */
export async function cslStyleChoices(): Promise<{ choices: CslStyleChoice[]; defaultKey: string } | null> {
  if (!cslEngineAvailable()) return null;
  const lib = await library();
  const choices = lib.styles.map((s) => ({ key: s.key, title: s.meta.title }));
  const want = loadCitePrefs().defaultStyle;
  return { choices, defaultKey: choices.some((c) => c.key === want) ? want : (choices[0]?.key ?? '') };
}

export interface CslClusterResult {
  styleTitle: string;
  /** One piece per cluster, in order. */
  citations: RenderedPiece[];
  entries: RenderedEntry[];
  hangingIndent: boolean;
  /** Citekeys no library record has. */
  unknownKeys: string[];
}

/** The library records cited by `keys` (by citekey, else by record id). */
export function docsForKeys(keys: string[], docs: DocRecord[]): { found: DocRecord[]; unknown: string[]; ambiguous: string[] } {
  const byKey = new Map<string, DocRecord | null>();
  const byId = new Map(docs.map((doc) => [doc.id, doc]));
  for (const doc of docs) {
    const key = citeIdOf(doc);
    byKey.set(key, byKey.has(key) ? null : doc);
  }
  const found: DocRecord[] = [];
  const unknown: string[] = [];
  const ambiguous: string[] = [];
  for (const k of new Set(keys)) {
    const exact = byKey.get(k);
    if (exact === null) {
      ambiguous.push(k);
      continue;
    }
    const d = exact ?? byId.get(k);
    if (!d) {
      unknown.push(k);
    } else if (!found.includes(d)) found.push(d);
  }
  return { found, unknown, ambiguous };
}

/**
 * Renders citation clusters (lists of citekeys) and, when asked, the bibliography with an
 * installed CSL style. Keys without a record are left out of their cluster and reported.
 */
export async function renderKeyClustersWithCsl(
  clusters: string[][],
  docs: DocRecord[],
  getExtra: (d: DocRecord) => DocExtraUserMeta | null,
  styleKey: string,
  bibliography: boolean
): Promise<CslClusterResult> {
  const { found, unknown, ambiguous } = docsForKeys(clusters.flat(), docs);
  if (ambiguous.length) throw new AmbiguousCitationKeyError(`Multiple papers use these citation keys: ${ambiguous.join(', ')}. Assign unique citekeys and update the manuscript before exporting.`);
  const items = distinctCslItems(found.map((doc) => ({ doc, extra: getExtra(doc) })));
  const ids = new Map(items.map(({ doc, cslId }) => [doc.id, cslId]));
  const idOf = (k: string) => {
    const d = docsForKeys([k], found).found[0];
    return d ? ids.get(d.id) ?? null : null;
  };
  const refClusters = clusters.map((c) => c.map(idOf).filter((x): x is string => !!x).map((id) => ({ id })));
  const lib = await library();
  const prefs = loadCitePrefs();
  const r = await renderCitations({ items, styleKey, locale: prefs.locale, clusters: refClusters.filter((c) => c.length), bibliography }, lib.styles, lib.locales, prefs);
  // Re-insert empty pieces for clusters that had no known key, so indexes keep matching.
  const citations: RenderedPiece[] = [];
  let i = 0;
  for (const c of refClusters) citations.push(c.length ? r.citations[i++] ?? { html: '', text: '' } : { html: '', text: '' });
  return { styleTitle: r.styleTitle, citations, entries: r.entries, hangingIndent: r.hangingIndent, unknownKeys: unknown };
}

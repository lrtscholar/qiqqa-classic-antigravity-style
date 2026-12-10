// The rendered answers to GET /folio/cayw: format=formatted-citation and formatted-bibliography
// (the picked papers in a CSL style: the user's default, or `style=`), and format=json
// (CSL-JSON). Plain text by default; `html=1` gives the HTML a word processor pastes.

import { caywCslIds, caywKeyConflict, caywKeyCounts, caywRenderPlan, formatCayw, type CaywOptions, type CaywPick, type CaywRenderedFormat, type CaywTextFormat } from './cayw_core';
import { exportDocs, type DocWithExtra } from './csl_items_core';
import { loadCitePrefs, loadCslLibrary } from './csl_style_store';
import { clipboardHtml, renderCitations } from './csl_render';

export interface CaywAnswer {
  status: number;
  body: string;
  contentType: string;
}

export function textCaywAnswer(
  picks: CaywPick[], format: CaywTextFormat, options: CaywOptions, keyCounts: ReadonlyMap<string, number>,
): CaywAnswer {
  const conflict = caywKeyConflict(picks, keyCounts);
  return {
    status: conflict ? 409 : 200,
    body: conflict ?? formatCayw(picks, format, options),
    contentType: 'text/plain; charset=utf-8',
  };
}

export async function renderedCaywAnswer(
  items: DocWithExtra[],
  picks: CaywPick[],
  format: CaywRenderedFormat,
  opts: { style?: string | null; html?: boolean; keyCounts?: ReadonlyMap<string, number> },
): Promise<CaywAnswer> {
  const docs = items.map((i) => i.doc);
  const counts = opts.keyCounts ?? caywKeyCounts(docs);
  const itemIds = caywCslIds(docs, counts);
  const conflict = caywKeyConflict(picks.filter((p) => !p.docId), counts);
  if (conflict) return { status: 409, body: conflict, contentType: 'text/plain; charset=utf-8' };
  if (picks.some((p) => p.docId && !itemIds.has(p.docId))) {
    return { status: 404, body: 'A picked paper is unavailable in this citation library.', contentType: 'text/plain; charset=utf-8' };
  }
  const scopedItems = items.map((item) => ({ ...item, cslId: itemIds.get(item.doc.id) }));
  if (format === 'json') return { status: 200, body: exportDocs(scopedItems, 'csljson'), contentType: 'application/json; charset=utf-8' };
  const plan = caywRenderPlan(picks, format, itemIds);
  if (!plan) return { status: 400, body: `Unknown format ${format}`, contentType: 'text/plain; charset=utf-8' };
  const prefs = loadCitePrefs();
  const lib = await loadCslLibrary();
  let styleKey = prefs.defaultStyle;
  const want = (opts.style ?? '').trim();
  if (want) {
    const hit = lib.styles.find((s) => s.key === want || s.meta.id === want);
    if (!hit) return { status: 404, body: `No installed citation style "${want}". Use the key or id of a style installed in Folio Studio.`, contentType: 'text/plain; charset=utf-8' };
    styleKey = hit.key;
  }
  const res = await renderCitations({ items: scopedItems, styleKey, locale: prefs.locale, clusters: plan.clusters, bibliography: plan.bibliography }, lib.styles, lib.locales, prefs);
  const pieces = plan.bibliography ? res.entries : res.citations;
  if (opts.html) return { status: 200, body: clipboardHtml(pieces), contentType: 'text/html; charset=utf-8' };
  return { status: 200, body: pieces.map((p) => p.text).join('\n'), contentType: 'text/plain; charset=utf-8' };
}

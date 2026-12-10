// The rendered answers to GET /folio/cayw: format=formatted-citation and formatted-bibliography
// (the picked papers in a CSL style: the user's default, or `style=`), and format=json
// (CSL-JSON). Plain text by default; `html=1` gives the HTML a word processor pastes.

import { caywRenderPlan, type CaywPick, type CaywRenderedFormat } from './cayw_core';
import { exportDocs, type DocWithExtra } from './csl_items_core';
import { loadCitePrefs, loadCslLibrary } from './csl_style_store';
import { clipboardHtml, renderCitations } from './csl_render';

export interface CaywAnswer {
  status: number;
  body: string;
  contentType: string;
}

export async function renderedCaywAnswer(
  items: DocWithExtra[],
  picks: CaywPick[],
  format: CaywRenderedFormat,
  opts: { style?: string | null; html?: boolean }
): Promise<CaywAnswer> {
  if (format === 'json') return { status: 200, body: exportDocs(items, 'csljson'), contentType: 'application/json; charset=utf-8' };
  const plan = caywRenderPlan(picks, format);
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
  const res = await renderCitations({ items, styleKey, locale: prefs.locale, clusters: plan.clusters, bibliography: plan.bibliography }, lib.styles, lib.locales, prefs);
  const pieces = plan.bibliography ? res.entries : res.citations;
  if (opts.html) return { status: 200, body: clipboardHtml(pieces), contentType: 'text/html; charset=utf-8' };
  return { status: 200, body: pieces.map((p) => p.text).join('\n'), contentType: 'text/plain; charset=utf-8' };
}

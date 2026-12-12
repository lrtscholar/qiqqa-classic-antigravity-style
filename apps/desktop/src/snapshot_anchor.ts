// Text-quote anchors for snapshot highlights (the W3C TextQuoteSelector idea): the quoted text
// plus a little text before and after it, so a highlight is found again in the page text even
// when the same words appear more than once.

import { html, rawHtml } from './html_util';
export interface TextQuote {
  exact: string;
  prefix: string;
  suffix: string;
}

export const QUOTE_CONTEXT = 32;

/** The quote for the characters [start, end) of `text`. */
export function quoteFromOffsets(text: string, start: number, end: number, context = QUOTE_CONTEXT): TextQuote {
  const s = Math.max(0, Math.min(start, end));
  const e = Math.min(text.length, Math.max(start, end));
  return { exact: text.slice(s, e), prefix: text.slice(Math.max(0, s - context), s), suffix: text.slice(e, e + context) };
}

function commonSuffixLen(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefixLen(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * Where the quote is in `text`: the occurrence of `exact` whose surroundings best match the
 * stored prefix and suffix. Null when the quoted text is not there any more.
 */
export function locateQuote(text: string, q: TextQuote): { start: number; end: number } | null {
  if (!q.exact) return null;
  let best: { start: number; score: number } | null = null;
  for (let at = text.indexOf(q.exact); at >= 0; at = text.indexOf(q.exact, at + 1)) {
    const before = text.slice(Math.max(0, at - q.prefix.length), at);
    const after = text.slice(at + q.exact.length, at + q.exact.length + q.suffix.length);
    const score = commonSuffixLen(before, q.prefix) + commonPrefixLen(after, q.suffix);
    if (!best || score > best.score) best = { start: at, score };
    if (score === q.prefix.length + q.suffix.length) break;
  }
  return best ? { start: best.start, end: best.start + q.exact.length } : null;
}

/** Text segments [nodeIndex, from, to) covering [start, end) over consecutive text nodes. */
export function segmentsFor(nodeLengths: number[], start: number, end: number): { node: number; from: number; to: number }[] {
  const out: { node: number; from: number; to: number }[] = [];
  let pos = 0;
  for (let i = 0; i < nodeLengths.length; i++) {
    const len = nodeLengths[i];
    const a = Math.max(start, pos);
    const b = Math.min(end, pos + len);
    if (a < b) out.push({ node: i, from: a - pos, to: b - pos });
    pos += len;
    if (pos >= end) break;
  }
  return out;
}

/** What a snapshot frame may do: nothing active, no network; inline styles and data: images. */
/** The parts of a DOM Range that offset counting needs (a real Range fits). */
export interface RangeLike<N> {
  startContainer: unknown;
  startOffset: number;
  endContainer: unknown;
  endOffset: number;
  intersectsNode(node: N): boolean;
}

/**
 * Character offsets of a selection in the page text (the text nodes in document order, marks
 * of earlier highlights included, since they hold text like any other element). A boundary on
 * an element rather than in a text node falls back to the text nodes the range touches.
 */
export function rangeTextOffsets<N extends { data: string }>(nodes: N[], range: RangeLike<N>): { start: number; end: number; text: string } | null {
  let pos = 0;
  let start = -1;
  let end = -1;
  for (const n of nodes) {
    if (n === range.startContainer) start = pos + range.startOffset;
    if (n === range.endContainer) end = pos + range.endOffset;
    pos += n.data.length;
  }
  if (start < 0 || end < 0) {
    pos = 0;
    let s = -1;
    let e = -1;
    for (const n of nodes) {
      if (range.intersectsNode(n)) {
        if (s < 0) s = pos + (n === range.startContainer ? range.startOffset : 0);
        e = pos + (n === range.endContainer ? range.endOffset : n.data.length);
      }
      pos += n.data.length;
    }
    if (start < 0) start = s;
    if (end < 0) end = e;
  }
  const text = nodes.map((n) => n.data).join('');
  if (start < 0 || end <= start) return null;
  return { start, end, text };
}

export const SNAPSHOT_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; media-src data:; form-action 'none'; base-uri 'none'";
/** The frame's sandbox: same origin only so Folio can read the selection; never allow-scripts. */
export const SNAPSHOT_SANDBOX = 'allow-same-origin';

/** The stored page with Folio's content policy and highlight style put at the top of <head>. */
export function snapshotSrcdoc(page: string): string {
  const head = `<meta http-equiv="Content-Security-Policy" content="${SNAPSHOT_CSP}"><meta name="referrer" content="no-referrer">`;
  const m = /<head(\s[^>]*)?>/i.exec(page);
  if (m) return page.slice(0, m.index + m[0].length) + head + page.slice(m.index + m[0].length);
  const h = /<html(\s[^>]*)?>/i.exec(page);
  if (h) return page.slice(0, h.index + h[0].length) + `<head>${head}</head>` + page.slice(h.index + h[0].length);
  // The page was cleaned by the store (no scripts, handlers or active URLs) and is shown only
  // in a frame with no scripts, so it goes in as markup on purpose.
  return html`<!DOCTYPE html><html><head>${rawHtml(head)}</head><body>${rawHtml(page)}</body></html>`.toString();
}

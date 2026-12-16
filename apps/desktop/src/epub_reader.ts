import { escapeHtml, html } from './html_util';
// Clean-sheet EPUB 2/3 Reflowable Reader & Canonical EPUB CFI 1.1 Selection Anchoring

export interface EpubChapterPayload {
  spine_index: number;
  href: string;
  title: string;
  plain_text: string;
  cfi_prefix: string;
}

export interface EpubTypographyState {
  fontFamily: 'serif' | 'sans' | 'mono';
  fontSizePx: number;
  lineHeight: number;
}

export interface ComputedEpubAnchor {
  cfi: string;
  exact: string;
  prefix: string;
  suffix: string;
  spineIndex: number;
}


// Keep each historical CFI text node's contents and index intact. Real book
// paragraphs live inside that anchor with one literal space between them.
// A DOM Range and old highlights therefore count exactly the same offsets.
function renderAnchor(text: string, index: number) {
  const fragments = text.split(/\u2029/);
  if (fragments.length === 1) {
    return html`<p data-para-idx="${index}" class="is-c2aae43">${text}</p>`;
  }
  const blocks = fragments.map((part, i) =>
    html`${i ? ' ' : ''}<p class="is-c2aae43">${part}</p>`);
  return html`<div data-para-idx="${index}">${blocks}</div>`;
}

/// Renders an EPUB spine chapter as clean, reflowable, typographically styled HTML paragraphs
/// tagged with deterministic paragraph indices (`data-para-idx`) for durable EPUB CFI generation.
export function renderEpubChapterHtml(
  chapter: EpubChapterPayload,
  typo: EpubTypographyState
): string {
  const family =
    typo.fontFamily === 'serif'
      ? 'var(--font-serif)'
      : typo.fontFamily === 'mono'
        ? 'var(--ui-font-mono, monospace)'
        : 'var(--font-sans)';
  const paras = chapter.plain_text
    .split(/\n{2,}|(?<=[.!?])\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  return `
    <div class="epub-flow-content"
      data-spine-index="${chapter.spine_index}"
      data-cfi-prefix="${escapeHtml(chapter.cfi_prefix)}"
      style="font-family:${family};font-size:${typo.fontSizePx}px;line-height:${typo.lineHeight};">
      <h2 class="is-d462248">${escapeHtml(chapter.title)}</h2>
      ${paras.map(renderAnchor).join('\n')}
    </div>
  `;
}

/// Computes a durable canonical **EPUB CFI 1.1** (`epubcfi(...)`) + W3C `TextQuoteSelector`
/// from the user's current DOM text selection inside `.epub-flow-content` so highlights and
/// FSRS cards survive font-size, theme, and viewport reflows cleanly.
export function computeEpubCfiFromSelection(
  container: HTMLElement,
  sel: Selection | null
): ComputedEpubAnchor | null {
  if (!sel || sel.rangeCount === 0) return null;
  const exact = sel.toString().trim();
  if (exact.length < 2) return null;

  const flow = container.querySelector<HTMLElement>('.epub-flow-content');
  if (!flow) return null;

  const spineIndex = Number(flow.dataset.spineIndex);
  if (!Number.isSafeInteger(spineIndex) || spineIndex < 0 || spineIndex >= 0xffffffff) return null;
  const cfiPrefix = flow.dataset.cfiPrefix || `/6/${(spineIndex + 1) * 2}!`;

  const range = sel.getRangeAt(0);
  if (!flow.contains(range.commonAncestorContainer)) return null;
  // Count text before each endpoint, including any previously painted
  // highlights. Searching by quote alone jumps to the first repeated phrase.
  const endpoint = (node: Node, offset: number) => {
    const para = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-para-idx]');
    if (!para || !flow.contains(para)) return;
    const before = range.cloneRange();
    before.selectNodeContents(para);
    before.setEnd(node, offset);
    return { step: (Number(para.dataset.paraIdx) + 1) * 2, pos: before.toString().length, text: para.textContent ?? '' };
  };
  const start = endpoint(range.startContainer, range.startOffset);
  const end = endpoint(range.endContainer, range.endOffset);
  if (!start || !end) return null;
  const raw = sel.toString();
  start.pos += raw.length - raw.trimStart().length;
  end.pos -= raw.length - raw.trimEnd().length;
  const prefix = start.text.slice(Math.max(0, start.pos - 28), start.pos);
  const suffix = end.text.slice(end.pos, end.pos + 28);
  const path = start.step === end.step
    ? `/${start.step},/1:${start.pos},/1:${end.pos}`
    : `,/${start.step}/1:${start.pos},/${end.step}/1:${end.pos}`;
  const cfi = `epubcfi(${cfiPrefix}/4${path})`;

  return { cfi, exact, prefix, suffix, spineIndex };
}

export interface EpubTextRun {
  paragraph: number;
  start: number;
  end: number;
}

/** Resolve the two CFI forms emitted above against the unmodified paragraph
 * text. Positions are UTF-16 offsets, just like DOM Range endpoints. */
export function epubHighlightRuns(
  paragraphs: string[], spineIndex: number, prefix: string | undefined,
  mark: { cfi?: string; epubSpineIndex?: number; text: string; page: number },
): EpubTextRun[] {
  if (!Number.isSafeInteger(spineIndex) || spineIndex < 0 ||
      (mark.epubSpineIndex !== undefined && mark.epubSpineIndex !== spineIndex)) return [];
  const quote = mark.text.trim();
  if (!quote) return [];
  const cfi = mark.cfi;
  if (!cfi || cfi === `ch.${mark.page}`) {
    // Older toolbar marks only carried a chapter and a quote. Ambiguous
    // matches must remain unplaced rather than pointing to another passage.
    let match: EpubTextRun | undefined;
    for (const [paragraph, text] of paragraphs.entries()) {
      const start = text.indexOf(quote);
      if (start < 0) continue;
      if (match || text.indexOf(quote, start + 1) >= 0) return [];
      match = { paragraph, start, end: start + quote.length };
    }
    return match ? [match] : [];
  }
  const base = `epubcfi(${prefix || `/6/${(spineIndex + 1) * 2}!`}/4`;
  if (!cfi.startsWith(base)) return [];
  const tail = cfi.slice(base.length);
  const single = /^\/(\d+),\/1:(\d+),\/1:(\d+)\)$/.exec(tail);
  const multiple = /^,\/(\d+)\/1:(\d+),\/(\d+)\/1:(\d+)\)$/.exec(tail);
  const found = single ?? multiple;
  if (!found) return [];
  const first = Number(found[1]) / 2 - 1;
  const last = multiple ? Number(multiple[3]) / 2 - 1 : first;
  const start = Number(found[2]), end = Number(found[multiple ? 4 : 3]);
  if (![first, last, start, end].every(Number.isSafeInteger) || first < 0 || last < first || last >= paragraphs.length ||
      start > paragraphs[first].length || end > paragraphs[last].length || (first === last && end <= start)) return [];
  const runs: EpubTextRun[] = [];
  const selected: string[] = [];
  for (let paragraph = first; paragraph <= last; paragraph++) {
    const from = paragraph === first ? start : 0;
    const to = paragraph === last ? end : paragraphs[paragraph].length;
    if (to <= from) continue;
    runs.push({ paragraph, start: from, end: to });
    selected.push(paragraphs[paragraph].slice(from, to));
  }
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ');
  return normalize(selected.join(' ')) === normalize(quote) ? runs : [];
}

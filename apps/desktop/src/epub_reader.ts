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

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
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
      <h2 style="margin-top:0;">${escapeHtml(chapter.title)}</h2>
      ${paras
        .map(
          (p, idx) =>
            `<p data-para-idx="${idx}" style="margin:0 0 1em;text-align:justify;">${escapeHtml(p)}</p>`
        )
        .join('\n')}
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

  const spineIndex = Number(flow.dataset.spineIndex ?? '0');
  const cfiPrefix = flow.dataset.cfiPrefix || `/6/${(spineIndex + 1) * 2}!`;

  const range = sel.getRangeAt(0);
  let node: Node | null = range.startContainer;
  let paraEl: HTMLElement | null = null;
  while (node && node !== flow) {
    if (node instanceof HTMLElement && node.dataset.paraIdx !== undefined) {
      paraEl = node;
      break;
    }
    node = node.parentNode;
  }
  const paraIdx = paraEl ? Number(paraEl.dataset.paraIdx) : 0;
  const paraText = paraEl?.textContent ?? flow.textContent ?? '';
  const matchPos = Math.max(0, paraText.indexOf(exact));
  const endPos = matchPos + exact.length;
  const prefix = paraText.slice(Math.max(0, matchPos - 28), matchPos);
  const suffix = paraText.slice(endPos, Math.min(paraText.length, endPos + 28));

  // Even step numbers represent element children per EPUB CFI 1.1 specification
  const elemStep = (paraIdx + 1) * 2;
  const cfi = `epubcfi(${cfiPrefix}/4/${elemStep},/1:${matchPos},/1:${endPos})`;

  return { cfi, exact, prefix, suffix, spineIndex };
}

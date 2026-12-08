// In-PDF full-text + OCR search: match painting on page sheets, the hits drawer and the search box.
import { escapeHtml } from './qiqqa_widgets';
import { computeNormalizedRectsOnSheet } from './qiqqa_reader_interactions';
import { scrollReaderToPage } from './qiqqa_reader_nav';
import type { InPdfMatchItem, ReaderSession } from './qiqqa_reader_types';
import { html, rawHtml, setHtml } from './html_util';

export function paintSearchHighlightsOnSheet(rv: ReaderSession, sheet: HTMLElement, pageNum: number) {
  const { rs } = rv;
  const layer = sheet.querySelector<HTMLElement>(`[data-pdf-search-layer="${pageNum}"]`);
  if (!layer) return;
  const cleanQ = rs.inPdfQuery.trim().toLowerCase();
  if (!cleanQ || rs.inPdfHits.length === 0) {
    layer.innerHTML = '';
    return;
  }
  const activeHit = rs.inPdfHits[rs.inPdfActiveIdx];
  const spans = Array.from(sheet.querySelectorAll<HTMLElement>(`[data-pdf-text-layer="${pageNum}"] span`));
  if (spans.length === 0) {
    layer.innerHTML = '';
    return;
  }

  // Build concatenated page text map -> span character ranges so multi-span or single-span matches map to exact Range rects!
  const segs: { span: HTMLElement; textNode: Text; start: number; end: number }[] = [];
  let fullText = '';
  for (const sp of spans) {
    const tn = Array.from(sp.childNodes).find((n): n is Text => n.nodeType === Node.TEXT_NODE);
    if (!tn || !tn.nodeValue) continue;
    const s = fullText.length;
    fullText += tn.nodeValue;
    segs.push({ span: sp, textNode: tn, start: s, end: fullText.length });
    if (!fullText.endsWith(' ')) fullText += ' ';
  }

  const lowerFull = fullText.toLowerCase();
  const rectsHtml: string[] = [];
  let from = 0;
  let matchCounterOnPage = 0;
  while (from <= lowerFull.length - cleanQ.length) {
    const hitPos = lowerFull.indexOf(cleanQ, from);
    if (hitPos < 0) break;
    const hitEnd = hitPos + cleanQ.length;
    from = hitPos + Math.max(1, cleanQ.length);

    const startSeg = segs.find((sg) => sg.end > hitPos);
    const endSeg = [...segs].reverse().find((sg) => sg.start < hitEnd);
    if (startSeg && endSeg) {
      try {
        const rng = document.createRange();
        const sOff = Math.max(0, Math.min(startSeg.textNode.length, hitPos - startSeg.start));
        const eOff = Math.max(0, Math.min(endSeg.textNode.length, hitEnd - endSeg.start));
        rng.setStart(startSeg.textNode, sOff);
        rng.setEnd(endSeg.textNode, eOff);
        const nRects = computeNormalizedRectsOnSheet(rng, sheet);
        const isActive =
          Boolean(activeHit) &&
          activeHit.page === pageNum &&
          activeHit.matchIdxOnPage === matchCounterOnPage;
        for (const nr of nRects) {
          rectsHtml.push(
            `<div class="pdf-search-hit-rect ${isActive ? 'active' : ''}" style="left:${(nr.left * 100).toFixed(2)}%;top:${(nr.top * 100).toFixed(2)}%;width:${(nr.width * 100).toFixed(2)}%;height:${(nr.height * 100).toFixed(2)}%;"></div>`
          );
        }
      } catch {
        // ignore malformed text node offset
      }
    }
    matchCounterOnPage += 1;
  }
  layer.innerHTML = rectsHtml.join('');
}

export function paintAllVisibleSearchHighlights(rv: ReaderSession) {
  const { container } = rv;
  container.querySelectorAll<HTMLElement>('#pr-stage [data-page-sheet]').forEach((sh) => {
    const pNum = Number(sh.dataset.pageSheet) || 1;
    paintSearchHighlightsOnSheet(rv, sh, pNum);
  });
}

export function updateSearchUiInPlace(rv: ReaderSession, jumpToActive = false) {
  const { container, rs } = rv;
  const cntBadge = container.querySelector<HTMLElement>('#pr-search-cnt-badge');
  const prevBtn = container.querySelector<HTMLElement>('#pr-search-prev');
  const nextBtn = container.querySelector<HTMLElement>('#pr-search-next');
  const clrBtn = container.querySelector<HTMLElement>('#pr-clear-search');
  const drawer = container.querySelector<HTMLElement>('#pr-search-hits-drawer');

  const hasHits = rs.inPdfHits.length > 0;
  if (cntBadge) {
    cntBadge.style.display = hasHits ? '' : 'none';
    cntBadge.textContent = hasHits ? `${rs.inPdfActiveIdx + 1}/${rs.inPdfHits.length}` : '';
  }
  if (prevBtn) prevBtn.style.display = hasHits ? '' : 'none';
  if (nextBtn) nextBtn.style.display = hasHits ? '' : 'none';
  if (clrBtn) clrBtn.style.display = hasHits || rs.inPdfQuery ? '' : 'none';

  if (drawer) {
    if (!hasHits) {
      drawer.style.display = 'none';
      drawer.innerHTML = '';
    } else {
      drawer.style.display = 'flex';
      setHtml(drawer, html`
        <div style="padding:4px 10px;background:var(--q-base);border-bottom:1px solid var(--q-verydark);font-weight:700;display:flex;justify-content:space-between;align-items:center;">
          <span>Search Matches for "${rs.inPdfQuery}" (${rs.inPdfHits.length} total — click any row or press Enter / Shift+Enter)</span>
          <button class="aug-small-btn" id="pr-close-hits" style="padding:0 5px;" aria-label="Close search results" title="Close search results">✕</button>
        </div>
        <div style="flex:1;overflow-y:auto;">
          ${rs.inPdfHits
            .map(
              (h, idx) => html`
            <div class="explorer-item ${idx === rs.inPdfActiveIdx ? 'selected' : ''}" data-hit-idx="${idx}" style="border-bottom:1px solid var(--q-light);padding:4px 10px;">
              <span><strong>p.${h.page} (#${h.matchIdxOnPage + 1}):</strong> ${rawHtml(highlightTermHtml(h.snippet, rs.inPdfQuery))}</span>
            </div>`
            )
            }
        </div>
      `);
      drawer.querySelector('#pr-close-hits')?.addEventListener('click', () => {
        rs.inPdfHits = [];
        rs.inPdfQuery = '';
        const inp = container.querySelector<HTMLInputElement>('#pr-pdf-search');
        if (inp) inp.value = '';
        updateSearchUiInPlace(rv, false);
        paintAllVisibleSearchHighlights(rv);
      });
      drawer.querySelectorAll<HTMLElement>('[data-hit-idx]').forEach((row) =>
        row.addEventListener('click', () => {
          rs.inPdfActiveIdx = Number(row.dataset.hitIdx) || 0;
          updateSearchUiInPlace(rv, true);
        })
      );
    }
  }

  paintAllVisibleSearchHighlights(rv);
  if (jumpToActive && hasHits) {
    const active = rs.inPdfHits[rs.inPdfActiveIdx];
    if (active) {
      scrollReaderToPage(rv, active.page, 'primary');
      window.setTimeout(() => {
        paintAllVisibleSearchHighlights(rv);
        const activeRect = container.querySelector<HTMLElement>('#pr-stage .pdf-search-hit-rect.active');
        activeRect?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 140);
    }
  }
}

export async function runInPdfSearch(rv: ReaderSession, q: string, stepDirection: 0 | 1 | -1 = 0) {
  const { ctx, rs, extra, isEpub, epubChapters } = rv;
  const clean = q.trim().toLowerCase();
  if (stepDirection !== 0 && clean === rs.inPdfQuery.trim().toLowerCase() && rs.inPdfHits.length > 0) {
    rs.inPdfActiveIdx =
      (rs.inPdfActiveIdx + stepDirection + rs.inPdfHits.length) % rs.inPdfHits.length;
    updateSearchUiInPlace(rv, true);
    return;
  }

  rs.inPdfQuery = q;
  rs.inPdfActiveIdx = 0;
  if (!clean) {
    rs.inPdfHits = [];
    updateSearchUiInPlace(rv, false);
    return;
  }

  const hits: InPdfMatchItem[] = [];
  if (rv.loadedPdfProxy) {
    for (let p = 1; p <= rv.loadedPdfProxy.numPages; p++) {
      let pageStr = '';
      try {
        const pageObj = await rv.loadedPdfProxy.getPage(p);
        const tc = await pageObj.getTextContent();
        pageStr = tc.items
          .map((it) => ('str' in it ? it.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
      } catch {
        // ignore
      }
      if (!pageStr && extra.ocrPages?.[p]?.text) {
        pageStr = extra.ocrPages[p].text.replace(/\s+/g, ' ').trim();
      }
      if (!pageStr) continue;

      const lower = pageStr.toLowerCase();
      let pos = 0;
      let matchIdxOnPage = 0;
      while (pos <= lower.length - clean.length) {
        const idx = lower.indexOf(clean, pos);
        if (idx < 0) break;
        const start = Math.max(0, idx - 44);
        const end = Math.min(pageStr.length, idx + clean.length + 64);
        hits.push({
          page: p,
          matchIdxOnPage,
          snippet: `${start > 0 ? '…' : ''}${pageStr.slice(start, end)}${end < pageStr.length ? '…' : ''}`,
        });
        matchIdxOnPage += 1;
        pos = idx + Math.max(1, clean.length);
      }
    }
  } else if (isEpub) {
    epubChapters.forEach((ch, chIdx) => {
      const lower = ch.plain_text.toLowerCase();
      const idx = lower.indexOf(clean);
      if (idx >= 0) {
        hits.push({
          page: chIdx + 1,
          matchIdxOnPage: 0,
          snippet: ch.plain_text.slice(Math.max(0, idx - 40), idx + clean.length + 60),
        });
      }
    });
  }

  if (hits.length === 0) {
    ctx.onToast(`No occurrences of "${q}" found in this document`);
  }
  rs.inPdfHits = hits;
  rs.inPdfActiveIdx = 0;
  updateSearchUiInPlace(rv, hits.length > 0);
}

export function wireSearchBox(rv: ReaderSession) {
  const { container } = rv;
  const pdfS = container.querySelector<HTMLInputElement>('#pr-pdf-search');
  let searchDebounceTimer = 0;
  pdfS?.addEventListener('input', (ev) => {
    if ((ev as InputEvent).isComposing) return;
    if (searchDebounceTimer) window.clearTimeout(searchDebounceTimer);
    const val = pdfS.value;
    if (!val.trim()) {
      void runInPdfSearch(rv, '', 0);
      return;
    }
    searchDebounceTimer = window.setTimeout(() => {
      void runInPdfSearch(rv, val, 0);
    }, 150);
  });
  pdfS?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchDebounceTimer) window.clearTimeout(searchDebounceTimer);
      void runInPdfSearch(rv, pdfS.value, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (searchDebounceTimer) window.clearTimeout(searchDebounceTimer);
      pdfS.value = '';
      void runInPdfSearch(rv, '', 0);
      container.querySelector<HTMLElement>('#pr-stage')?.focus({ preventScroll: true });
    }
  });
  container.querySelector('#pr-search-prev')?.addEventListener('click', () => {
    if (pdfS) void runInPdfSearch(rv, pdfS.value, -1);
  });
  container.querySelector('#pr-search-next')?.addEventListener('click', () => {
    if (pdfS) void runInPdfSearch(rv, pdfS.value, 1);
  });
  container.querySelector('#pr-clear-search')?.addEventListener('click', () => {
    if (pdfS) pdfS.value = '';
    void runInPdfSearch(rv, '', 0);
  });
}

function highlightTermHtml(snippet: string, term: string): string {
  const clean = term.trim();
  if (!clean) return escapeHtml(snippet);
  const rx = new RegExp(`(${clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i');
  // Split the raw text and escape each piece, so the term never matches inside an entity.
  return snippet
    .split(rx)
    .map((part, i) =>
      i % 2 === 0
        ? escapeHtml(part)
        : `<strong style="color:var(--accent-danger, #dc2626);background:rgba(250,204,21,0.32);padding:0 2px;border-radius:2px;">${escapeHtml(part)}</strong>`
    )
    .join('');
}

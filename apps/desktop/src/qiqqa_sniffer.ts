// Clean-sheet port of Classic Qiqqa BibTeX Sniffer (`GoogleBibTexSnifferControl.xaml`, Ctrl+B).

import { fetchScholarlyJson } from './scholarly_fetch';
import { crossrefItemToCandidate, type ScholarlySniffCandidate } from './crossref_core';
import { isTauriRuntime, studioCasUrl, type DocRecord } from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { escapeHtml, formatDocBibtex, renderToolbarButtonHtml, type DocExtraUserMeta } from './qiqqa_widgets';
import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';
import { html, setHtml } from './html_util';
import { markRawBibtexEdit } from './native_document_writes';

// ============================================================================
// 2. QIQQA BIBTEX SNIFFER (`GoogleBibTexSnifferControl.xaml`, Ctrl+B)
// ============================================================================

export interface QiqqaSnifferState {
  libraryId?: string;
  currentDocId: string;
  /** Keep an explicitly opened Library item until the user navigates or edits the pool. */
  libraryTargetId?: string;
  pdfPage: number;
  rawMode: boolean;
  wizardAutoForward: boolean;
  poolMissing: boolean;
  poolSkipped: boolean;
  poolValidated: boolean;
  poolHasPdfOnly: boolean;
  skippedDocIds: Set<string>;
  validatedDocIds: Set<string>;
  query: string;
  /** Object identity distinguishes repeated searches for the same terms on the same paper. */
  request?: { libraryId: string; docId: string; query: string };
  loading: boolean;
  candidates: ScholarlySniffCandidate[];
}

export function createDefaultSnifferState(firstDocId: string, initialQuery = ''): QiqqaSnifferState {
  return {
    currentDocId: firstDocId,
    pdfPage: 1,
    rawMode: false,
    wizardAutoForward: true,
    poolMissing: true,
    poolSkipped: false,
    poolValidated: true,
    poolHasPdfOnly: false,
    skippedDocIds: new Set<string>(),
    validatedDocIds: new Set<string>(),
    query: initialQuery,
    loading: false,
    candidates: [],
  };
}

/** Searches Crossref. `error` is set when Crossref could not be reached, so callers can tell "offline" from "no results". */
export async function searchCrossref(
  query: string,
  existingCitekeys: Iterable<string> = []
): Promise<{ candidates: ScholarlySniffCandidate[]; error: string | null }> {
  const q = query.trim();
  if (!q) return { candidates: [], error: null };
  try {
    const url = `https://api.crossref.org/works?query=${encodeURIComponent(q)}&rows=6`;
    const data = await fetchScholarlyJson<{ message?: { items?: Parameters<typeof crossrefItemToCandidate>[0][] } }>(url, {
      timeoutMs: 8000,
    });
    const used = new Set(existingCitekeys);
    return { candidates: (data.message?.items ?? []).map((it) => crossrefItemToCandidate(it, used)), error: null };
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    // Say what actually went wrong: offline, a timeout, rate limiting and an error answer need different next steps.
    const error = /^HTTP \d+/.test(why)
      ? `Crossref answered with ${why}`
      : /could not be reached|offline|fetch/i.test(why) || !why
        ? 'Crossref could not be reached (offline or blocked)'
        : `Crossref: ${why}`;
    return { candidates: [], error };
  }
}

export async function queryCrossrefCandidates(query: string): Promise<ScholarlySniffCandidate[]> {
  return (await searchCrossref(query)).candidates;
}

export interface QiqqaSnifferCtx {
  snState: QiqqaSnifferState;
  libraryId: string;
  isActive: (session: QiqqaSnifferState, docId: string) => boolean;
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onRerender: () => void;
  onMutateDoc: (doc: DocRecord) => void;
  onAutoEnrichDoi: (doc: DocRecord, identifier: string) => void;
  onOpenDocTab: (docId: string) => void;
  onToast: (msg: string) => void;
}

function invalidateResults(st: QiqqaSnifferState) {
  st.request = undefined;
  st.loading = false;
  st.candidates = [];
}

export function renderQiqqaBibTexSnifferView(container: HTMLElement, ctx: QiqqaSnifferCtx) {
  const st = ctx.snState;
  if (st.libraryId !== undefined && st.libraryId !== ctx.libraryId) {
    invalidateResults(st);
    setHtml(container, html`<div class="is-010cbaa" role="status">This session belongs to another library. Choose a paper from the active Library.</div>`);
    return;
  }
  st.libraryId = ctx.libraryId;
  if (st.request && (st.request.libraryId !== ctx.libraryId || st.request.docId !== st.currentDocId ||
    st.request.query !== st.query)) invalidateResults(st);
  const pool = ctx.docs.filter((d) => {
    if (st.poolHasPdfOnly && d.doc_kind !== 'pdf') return false;
    const isSkipped = st.skippedDocIds.has(d.id);
    const isValidated = st.validatedDocIds.has(d.id);
    const isMissing = !d.citekey || !d.year || (d.authors_display === 'Unknown Author' || !d.authors_display.trim());
    if (isSkipped) return st.poolSkipped;
    if (isMissing) return st.poolMissing;
    return st.poolValidated || isValidated;
  });
  const requested = st.libraryTargetId === st.currentDocId ? st.libraryTargetId : undefined;
  const selected = requested ? ctx.docs.find((d) => d.id === requested) : null;
  if (requested && !selected) {
    setHtml(container, html`<div class="is-010cbaa">This item is no longer available. Choose another paper from the Library.</div>`);
    return;
  }
  const direct = selected && !pool.includes(selected) ? selected : null;
  const effectivePool = direct ? [direct, ...pool] : pool.length > 0 ? pool : ctx.docs;
  let poolIdx = effectivePool.findIndex((d) => d.id === st.currentDocId);
  if (poolIdx < 0) {
    poolIdx = 0;
    if (effectivePool[0]) st.currentDocId = effectivePool[0].id;
    st.query = '';
    invalidateResults(st);
  }
  const doc = effectivePool[poolIdx] ?? ctx.docs[0] ?? null;
  if (!doc) {
    setHtml(container, html`<div class="is-010cbaa">No documents in library to sniff.</div>`);
    return;
  }

  if (!st.query) {
    st.query = `${doc.title} ${doc.authors_display.split(';')[0] ?? ''}`.trim();
  }
  const extra = ctx.getExtra(doc);
  const rawBib = extra.rawBibtexOverride || formatDocBibtex(doc, extra);
  const bibComplete = Boolean(doc.title && doc.authors_display && doc.year && doc.citekey);

  const advanceNext = () => {
    const nextDoc = effectivePool[(poolIdx + 1) % effectivePool.length];
    if (nextDoc) {
      st.libraryTargetId = undefined;
      st.currentDocId = nextDoc.id;
      st.pdfPage = 1;
      st.query = `${nextDoc.title} ${nextDoc.authors_display.split(';')[0] ?? ''}`.trim();
      invalidateResults(st);
    }
    ctx.onRerender();
  };

  container.innerHTML = `
    <div class="is-e259c91">
      <!-- Top Sniffer Wizard Bar -->
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${renderToolbarButtonHtml({
            id: 'snf-prev',
            iconName: 'arrow_left',
            caption: 'Prev\nDoc',
            tooltip: 'Previous document in Sniffer pool.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-next',
            iconName: 'arrow_right',
            caption: 'Next\nDoc',
            tooltip: 'Next document in Sniffer pool.',
          })}
          <div class="is-f187c2d">
            <div class="is-e3ec02a">${direct ? 'Library item outside current filters' : `Document ${poolIdx + 1} of ${effectivePool.length} in Sniffer Pool`}</div>
            <div class="is-775ec20">Select any title/author text on the left to auto-sniff BibTeX below!</div>
          </div>
          <span class="aug-spacer"></span>
          ${renderToolbarButtonHtml({
            id: 'snf-wizard-toggle',
            iconName: 'wizard',
            caption: 'Wizard\nAuto-Next',
            checked: st.wizardAutoForward,
            tooltip: 'Automatically advance to the next paper as soon as you import or validate BibTeX.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-validate',
            iconName: 'review',
            caption: 'Validate &\nNext (Num5)',
            tooltip: 'Mark BibTeX validated and advance (Shortcut: Numpad 5 or Alt+Right).',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-skip',
            iconName: 'close',
            caption: 'Skip\nForever (#)',
            tooltip: 'Mark BibTeX skipped (#) so Sniffer skips this PDF on future passes.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-clear',
            iconName: 'trash',
            caption: 'Clear\nBibTeX',
            tooltip: 'Clear current BibTeX fields.',
          })}
          ${renderToolbarButtonHtml({
            id: 'snf-open-doc',
            iconName: 'pdf',
            caption: 'Open Full\nReader',
            tooltip: 'Open this document in full PDF/EPUB Reading Control.',
          })}
        </div>

        <div class="is-5e98d40 aug-toolbar-right">
          <label><input type="checkbox" id="snf-f-missing" ${st.poolMissing ? 'checked' : ''} /> Missing</label>
          <label><input type="checkbox" id="snf-f-valid" ${st.poolValidated ? 'checked' : ''} /> Populated</label>
          <label><input type="checkbox" id="snf-f-skip" ${st.poolSkipped ? 'checked' : ''} /> Skipped (#)</label>
          <label><input type="checkbox" id="snf-f-pdf" ${st.poolHasPdfOnly ? 'checked' : ''} /> Has PDF</label>
        </div>
      </div>

      <!-- Upper Half: PDF Header/Text Selector with Surname Goodness-of-Fit Highlights (Left) | Green BibTeX Editor (Right) -->
      <div class="is-df5cc8e" id="snf-focus-zone" tabindex="0">
        <!-- Upper-Left: PDF Page + Selectable Text (Selecting text auto-queries Sniffer!) -->
        <div class="is-4f6e92a">
          <div class="is-df54b14">
            <span><strong>Step 1:</strong> Select title/author text to query · <span class="is-e3ff45f">Author Surnames</span> highlight when BibTeX matches!</span>
            <span class="is-000f955">
              <button class="aug-small-btn" id="snf-pg-prev" aria-label="Previous page" title="Previous page">◀</button>
              <span class="is-86abdab">p.&nbsp;${st.pdfPage}</span>
              <button class="aug-small-btn" id="snf-pg-next" aria-label="Next page" title="Next page">▶</button>
            </span>
          </div>
          <div class="is-8df7fb1 snf-page-and-text">
            <canvas id="snf-pdf-canvas" class="is-16fe636 snf-pdf-canvas"></canvas>
            <div id="snf-selectable-text" class="is-a0bd138 qiqqa-selectable">
              <div class="is-df12ea9">${highlightGoodnessOfFitHtml(doc.title, doc)}</div>
              <div class="is-a14d158">${highlightGoodnessOfFitHtml(doc.authors_display, doc)} (${doc.year ? `<span class="is-c2167a0">${doc.year}</span>` : 'n.d.'}) — <em>${escapeHtml(doc.venue)}</em></div>
              ${doc.doi ? `<div class="is-2f8208f">DOI: ${escapeHtml(doc.doi)}</div>` : ''}
              <p class="is-1169661">${highlightGoodnessOfFitHtml(doc.abstract_text, doc)}</p>
            </div>
          </div>
        </div>

        <!-- Upper-Right: Goodness-of-Fit Green BibTeXEditorControl -->
        <div class="is-d259657">
          <div class="is-4ec05c6">
            <strong class="is-86abdab">Step 2: BibTeX ${bibComplete ? '✓ complete' : '· fields missing'}</strong>
            <button class="aug-small-btn" id="snf-toggle-raw">${st.rawMode ? 'Switch to Form Grid' : '⇄ Raw BibTeX'}</button>
          </div>
          <div class="is-ab3f1e3 bibtex-editor-box ${bibComplete ? '' : 'missing'}">
            ${
              st.rawMode
                ? `<textarea id="snf-raw-bib" spellcheck="false" class="is-5ceb26f">${escapeHtml(rawBib)}</textarea>`
                : `
              <div class="bibtex-grid-row"><label for="snf-f-key"><strong>CiteKey</strong></label><input id="snf-f-key" value="${escapeHtml(doc.citekey)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-title"><strong>Title</strong></label><input id="snf-f-title" value="${escapeHtml(doc.title)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-author"><strong>Author</strong></label><input id="snf-f-author" value="${escapeHtml(doc.authors_display)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-year"><strong>Year</strong></label><input id="snf-f-year" value="${doc.year ?? ''}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-venue">Publication</label><input id="snf-f-venue" value="${escapeHtml(doc.venue)}" /></div>
              <div class="bibtex-grid-row"><label for="snf-f-doi">DOI</label><input id="snf-f-doi" value="${escapeHtml(doc.doi ?? '')}" /></div>`
            }
          </div>
        </div>
      </div>

      <!-- Bottom Half: Live Crossref / OpenAlex / DOI Scholarly BibTeX Search & 1-Click Import -->
      <div class="is-1da754b">
        <div class="is-07373b3">
          <strong class="is-86abdab">Crossref search:</strong>
          <input id="snf-query-input" type="text" aria-label="Crossref search terms" value="${escapeHtml(st.query)}" class="is-b1d899f" placeholder="Title, authors, DOI, or arXiv ID..." />
          <button class="is-6ee0661 aug-small-btn primary" id="snf-run-search">${st.loading ? 'Searching Crossref…' : 'Search Crossref'}</button>
          <button class="is-6ee0661 aug-small-btn" id="snf-enrich-doi" title="Run Rust TLS Crossref/OpenAlex/S2/arXiv identifier resolver">Resolve Exact DOI/arXiv</button>
        </div>

        <div id="snf-results" class="is-3deebe9">
          ${
            st.candidates.length === 0
              ? `<div class="is-1da94c8">
                  Click <strong>Search Crossref</strong> (or select text on the PDF above) to fetch live BibTeX candidates for <em>${escapeHtml(doc.title)}</em>.
                </div>`
              : st.candidates
                  .map(
                    (c, idx) => `
                <div class="is-1fef72b">
                  <div>
                    <div class="is-30e789c">${escapeHtml(c.title)} (${c.year ?? 'n.d.'}) <span class="is-e62a7e1">[${escapeHtml(c.source)}]</span></div>
                    <div class="is-c09e3f6">${escapeHtml(c.authors)} — <em>${escapeHtml(c.venue)}</em> ${c.doi ? `· DOI: ${escapeHtml(c.doi)}` : ''}</div>
                    <pre class="is-70f8721">${escapeHtml(c.bibtex)}</pre>
                  </div>
                  <button class="is-7aab68d aug-small-btn primary" data-snf-import="${idx}">Import into BibTeX ↑</button>
                </div>`
                  )
                  .join('')
          }
        </div>
      </div>
    </div>
  `;

  // Render Real PDF Page thumbnail for ALL PDFs (including synthetic PDFs for seed seed docs!)
  const canvas = container.querySelector<HTMLCanvasElement>('#snf-pdf-canvas');
  if (canvas && doc.doc_kind === 'pdf') {
    const src = doc.localPdfBytes
      ? { data: doc.localPdfBytes }
      : isTauriRuntime() && doc.content_blake3
        ? { url: studioCasUrl(doc.content_blake3, 'pdf'), blake3: doc.content_blake3 }
        : doc.id.startsWith('doc-')
          ? { data: getOrBuildSyntheticPdfBytes(doc) }
          : null;
    if (src) {
      void (async () => {
        try {
          const handle = await loadPdfDocument(`snf-${doc.id}`, src);
          const pg = Math.min(handle.numPages, Math.max(1, st.pdfPage));
          // Render the page large enough to read titles and authors (Sniffer's Step 1), within the pane width.
          const avail = canvas.parentElement?.clientWidth ?? 600;
          const scale = Math.max(0.44, Math.min(1.1, (avail >= 520 ? avail * 0.55 : avail - 20) / 612));
          await renderPdfPageToCanvas(handle.doc, pg, canvas, { scale });
        } catch {
          // Fallback placeholder
        }
      })();
    }
  } else if (canvas) {
    const g = canvas.getContext('2d');
    canvas.width = 210;
    canvas.height = 270;
    if (g) {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, 210, 270);
      g.fillStyle = '#1e3a8a';
      g.font = 'bold 12px sans-serif';
      g.fillText(doc.doc_kind.toUpperCase(), 14, 26);
      g.fillStyle = '#111827';
      g.font = '11px serif';
      const words = doc.title.split(' ');
      let line = '';
      let y = 52;
      for (const w of words) {
        if ((line + w).length > 26) {
          g.fillText(line, 14, y);
          line = `${w} `;
          y += 16;
        } else {
          line += `${w} `;
        }
      }
      if (line) g.fillText(line, 14, y);
    }
  }

  // Selecting text in Upper-Left automatically triggers query update + search!
  const isCurrent = (request: QiqqaSnifferState['request']) => !!request && st.request === request &&
    request.docId === doc.id && request.docId === st.currentDocId && request.query === st.query &&
    request.libraryId === ctx.libraryId && ctx.isActive(st, doc.id);
  const runSniffQuery = async () => {
    if (!ctx.isActive(st, doc.id) || doc.id !== st.currentDocId || !st.query.trim()) return;
    const request = { libraryId: ctx.libraryId, docId: doc.id, query: st.query };
    st.request = request;
    st.loading = true;
    st.candidates = [];
    ctx.onRerender();
    const { candidates: remote, error } = await searchCrossref(request.query, ctx.docs.map((d) => d.citekey));
    if (!isCurrent(request)) return;
    st.loading = false;
    st.candidates = remote;
    if (error) {
      ctx.onToast(`${error}. Your library is unchanged; try again when you are online.`);
    } else if (remote.length === 0) {
      ctx.onToast('Crossref found no matches. Try a shorter title phrase or the exact DOI.');
    }
    ctx.onRerender();
  };

  container.querySelector('#snf-selectable-text')?.addEventListener('mouseup', () => {
    const sel = window.getSelection()?.toString().trim() ?? '';
    if (sel.length >= 4) {
      st.query = sel.slice(0, 140);
      void runSniffQuery();
    }
  });

  container.querySelector('#snf-prev')?.addEventListener('click', () => {
    const prev = effectivePool[(poolIdx - 1 + effectivePool.length) % effectivePool.length];
    if (prev) {
      st.libraryTargetId = undefined;
      st.currentDocId = prev.id;
      st.query = `${prev.title} ${prev.authors_display.split(';')[0] ?? ''}`.trim();
      invalidateResults(st);
      ctx.onRerender();
    }
  });
  container.querySelector('#snf-next')?.addEventListener('click', advanceNext);
  container.querySelector('#snf-pg-prev')?.addEventListener('click', () => {
    st.pdfPage = Math.max(1, st.pdfPage - 1);
    ctx.onRerender();
  });
  container.querySelector('#snf-pg-next')?.addEventListener('click', () => {
    st.pdfPage += 1;
    ctx.onRerender();
  });

  const validateAndAdvance = () => {
    st.validatedDocIds.add(doc.id);
    ctx.onMutateDoc(doc);
    ctx.onToast(`Validated BibTeX for @${doc.citekey}`);
    advanceNext();
  };

  container.querySelector('#snf-wizard-toggle')?.addEventListener('click', () => {
    st.wizardAutoForward = !st.wizardAutoForward;
    ctx.onRerender();
  });
  container.querySelector('#snf-validate')?.addEventListener('click', validateAndAdvance);
  // Bind on #snf-focus-zone (freshly created each render) so listeners never accumulate on container!
  container.querySelector<HTMLElement>('#snf-focus-zone')?.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.code === 'Numpad5' || (e.altKey && e.key === 'ArrowRight')) {
      e.preventDefault();
      validateAndAdvance();
    }
  });

  container.querySelector('#snf-skip')?.addEventListener('click', () => {
    st.skippedDocIds.add(doc.id);
    ctx.onToast(`Marked "${doc.title.slice(0, 30)}" skipped (#) in BibTeX Sniffer`);
    advanceNext();
  });
  container.querySelector('#snf-clear')?.addEventListener('click', () => {
    doc.citekey = '';
    doc.venue = '';
    doc.doi = null;
    extra.rawBibtexOverride = '';
    ctx.onMutateDoc(doc);
    ctx.onRerender();
  });
  container.querySelector('#snf-open-doc')?.addEventListener('click', () => ctx.onOpenDocTab(doc.id));
  container.querySelector('#snf-toggle-raw')?.addEventListener('click', () => {
    st.rawMode = !st.rawMode;
    ctx.onRerender();
  });

  // Pool checkboxes
  const bindPoolChk = (id: string, key: 'poolMissing' | 'poolValidated' | 'poolSkipped' | 'poolHasPdfOnly') => {
    container.querySelector<HTMLInputElement>(id)?.addEventListener('change', (e) => {
      st.libraryTargetId = undefined;
      st[key] = (e.target as HTMLInputElement).checked;
      invalidateResults(st);
      ctx.onRerender();
    });
  };
  bindPoolChk('#snf-f-missing', 'poolMissing');
  bindPoolChk('#snf-f-valid', 'poolValidated');
  bindPoolChk('#snf-f-skip', 'poolSkipped');
  bindPoolChk('#snf-f-pdf', 'poolHasPdfOnly');

  // Form edits
  const bindField = (id: string, apply: (v: string) => void) => {
    container.querySelector<HTMLInputElement>(id)?.addEventListener('change', (e) => {
      apply((e.target as HTMLInputElement).value.trim());
      ctx.onMutateDoc(doc);
      ctx.onRerender();
    });
  };
  bindField('#snf-f-key', (v) => (doc.citekey = v));
  bindField('#snf-f-title', (v) => (doc.title = v || doc.title));
  bindField('#snf-f-author', (v) => (doc.authors_display = v));
  bindField('#snf-f-year', (v) => (doc.year = Number(v) || null));
  bindField('#snf-f-venue', (v) => (doc.venue = v));
  bindField('#snf-f-doi', (v) => (doc.doi = v || null));

  container.querySelector<HTMLTextAreaElement>('#snf-raw-bib')?.addEventListener('change', (e) => {
    const raw = (e.target as HTMLTextAreaElement).value;
    extra.rawBibtexOverride = raw;
    markRawBibtexEdit(doc);
    const hdr = raw.match(/@\s*([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,/);
    if (hdr?.[2]) doc.citekey = hdr[2].trim();
    const fieldRx = /\b([a-zA-Z_]+)\s*=\s*(?:\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}|"([^"]*)")/g;
    for (const m of raw.matchAll(fieldRx)) {
      const k = m[1].toLowerCase();
      const val = (m[2] ?? m[3] ?? '').trim();
      if (!val) continue;
      if (k === 'title') doc.title = val.replace(/^\{+|\}+$/g, '');
      else if (k === 'author') doc.authors_display = val.replace(/\s+and\s+/gi, '; ');
      else if (k === 'year') doc.year = Number(val.match(/\d{4}/)?.[0] ?? '') || doc.year;
      else if (k === 'journal' || k === 'booktitle') doc.venue = val;
      else if (k === 'doi') doc.doi = val;
    }
    ctx.onMutateDoc(doc);
  });

  const qInp = container.querySelector<HTMLInputElement>('#snf-query-input');
  qInp?.addEventListener('input', () => {
    if (st.query === qInp.value) return;
    st.query = qInp.value;
    invalidateResults(st);
    container.querySelector('#snf-results')?.replaceChildren();
    const button = container.querySelector('#snf-run-search');
    if (button) button.textContent = 'Search Crossref';
  });
  qInp?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void runSniffQuery();
  });
  container.querySelector('#snf-run-search')?.addEventListener('click', () => void runSniffQuery());
  container.querySelector('#snf-enrich-doi')?.addEventListener('click', () => {
    ctx.onAutoEnrichDoi(doc, doc.doi || st.query);
  });

  const renderedRequest = st.request;
  container.querySelectorAll<HTMLButtonElement>('[data-snf-import]').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (!btn.isConnected || st.loading || !isCurrent(renderedRequest)) return;
      const c = st.candidates[Number(btn.dataset.snfImport)];
      if (!c) return;
      doc.title = c.title;
      doc.authors_display = c.authors;
      doc.year = c.year;
      doc.venue = c.venue;
      doc.doi = c.doi;
      doc.citekey = c.citekey;
      extra.rawBibtexOverride = c.bibtex;
      markRawBibtexEdit(doc);
      st.validatedDocIds.add(doc.id);
      ctx.onMutateDoc(doc);
      ctx.onToast(`Imported BibTeX @${c.citekey} from ${c.source}.`);
      if (st.wizardAutoForward) advanceNext();
      else ctx.onRerender();
    })
  );
}

// Qiqqa Exhibit image020 #7: Highlight matched author surnames in warm coral/amber on PDF preview!
function highlightGoodnessOfFitHtml(raw: string, doc: DocRecord): string {
  const surnames = doc.authors_display
    .split(/;| and /i)
    .map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return '';
      return trimmed.includes(',') ? trimmed.split(',')[0].trim() : trimmed.split(/\s+/).pop() || '';
    })
    .filter((s) => s.length >= 2);
  if (!surnames.length) return escapeHtml(raw);

  // Match on the raw text and escape each piece, so a surname can never match inside an
  // entity or inside markup added for an earlier surname.
  const palette = ['#fecdd3', '#fde68a', '#bae6fd', '#bbf7d0'];
  const lower = surnames.map((s) => s.toLowerCase());
  const pattern = surnames.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return raw
    .split(new RegExp(`\\b(${pattern})\\b`, 'i'))
    .map((part, i) => {
      if (i % 2 === 0) return escapeHtml(part);
      const col = palette[Math.max(0, lower.indexOf(part.toLowerCase())) % palette.length];
      return `<span style="background:${col};padding:0 3px;border-radius:2px;color:#0f172a;font-weight:600;">${escapeHtml(part)}</span>`;
    })
    .join('');
}

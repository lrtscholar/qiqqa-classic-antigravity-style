// Clean-sheet port of Classic Qiqqa BibTeX Sniffer (`GoogleBibTexSnifferControl.xaml`, Ctrl+B).

import { fetchScholarlyJson } from './scholarly_fetch';
import { crossrefItemToCandidate, type ScholarlySniffCandidate } from './crossref_core';
import { isTauriRuntime, studioCasUrl, type DocRecord } from './bridge';
import { loadPdfDocument, renderPdfPageToCanvas } from './pdf_reader';
import { escapeHtml, formatDocBibtex, renderToolbarButtonHtml, type DocExtraUserMeta } from './qiqqa_widgets';
import { getOrBuildSyntheticPdfBytes } from './synthetic_pdf';

// ============================================================================
// 2. QIQQA BIBTEX SNIFFER (`GoogleBibTexSnifferControl.xaml`, Ctrl+B)
// ============================================================================

export interface QiqqaSnifferState {
  currentDocId: string;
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
    const data = await fetchScholarlyJson<{ message?: { items?: Parameters<typeof crossrefItemToCandidate>[0][] } }>(url);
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
  docs: DocRecord[];
  getExtra: (d: DocRecord) => DocExtraUserMeta;
  onRerender: () => void;
  onMutateDoc: (doc: DocRecord) => void;
  onAutoEnrichDoi: (doc: DocRecord, identifier: string) => void;
  onOpenDocTab: (docId: string) => void;
  onToast: (msg: string) => void;
}

export function renderQiqqaBibTexSnifferView(container: HTMLElement, ctx: QiqqaSnifferCtx) {
  const st = ctx.snState;
  const pool = ctx.docs.filter((d) => {
    if (st.poolHasPdfOnly && d.doc_kind !== 'pdf') return false;
    const isSkipped = st.skippedDocIds.has(d.id);
    const isValidated = st.validatedDocIds.has(d.id);
    const isMissing = !d.citekey || !d.year || (d.authors_display === 'Unknown Author' || !d.authors_display.trim());
    if (isSkipped) return st.poolSkipped;
    if (isMissing) return st.poolMissing;
    return st.poolValidated || isValidated;
  });
  const effectivePool = pool.length > 0 ? pool : ctx.docs;
  let poolIdx = effectivePool.findIndex((d) => d.id === st.currentDocId);
  if (poolIdx < 0) {
    poolIdx = 0;
    if (effectivePool[0]) st.currentDocId = effectivePool[0].id;
  }
  const doc = effectivePool[poolIdx] ?? ctx.docs[0] ?? null;
  if (!doc) {
    container.innerHTML = `<div style="padding:32px;text-align:center;color:var(--q-muted);">No documents in library to sniff.</div>`;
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
      st.currentDocId = nextDoc.id;
      st.pdfPage = 1;
      st.query = `${nextDoc.title} ${nextDoc.authors_display.split(';')[0] ?? ''}`.trim();
      st.candidates = [];
    }
    ctx.onRerender();
  };

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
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
          <div style="padding:0 10px;display:flex;flex-direction:column;justify-content:center;">
            <div style="font-weight:700;">Document ${poolIdx + 1} of ${effectivePool.length} in Sniffer Pool</div>
            <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">Select any title/author text on the left to auto-sniff BibTeX below!</div>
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

        <div class="aug-toolbar-right" style="gap:8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
          <label><input type="checkbox" id="snf-f-missing" ${st.poolMissing ? 'checked' : ''} /> Missing</label>
          <label><input type="checkbox" id="snf-f-valid" ${st.poolValidated ? 'checked' : ''} /> Populated</label>
          <label><input type="checkbox" id="snf-f-skip" ${st.poolSkipped ? 'checked' : ''} /> Skipped (#)</label>
          <label><input type="checkbox" id="snf-f-pdf" ${st.poolHasPdfOnly ? 'checked' : ''} /> Has PDF</label>
        </div>
      </div>

      <!-- Upper Half: PDF Header/Text Selector with Surname Goodness-of-Fit Highlights (Left) | Green BibTeX Editor (Right) -->
      <div style="flex:1.15;min-height:0;display:grid;grid-template-columns:1.1fr 0.9fr;border-bottom:2px solid var(--q-veryverydark);overflow:hidden;" id="snf-focus-zone" tabindex="0">
        <!-- Upper-Left: PDF Page + Selectable Text (Selecting text auto-queries Sniffer!) -->
        <div style="display:flex;flex-direction:column;border-right:1px solid var(--q-veryverydark);overflow:hidden;background:var(--q-base);">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 8px;background:var(--q-light);border-bottom:1px solid var(--q-verydark);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
            <span><strong>Step 1:</strong> Select title/author text to query · <span style="background:#fecdd3;padding:0 4px;border-radius:2px;color:#4c0519;">Author Surnames</span> highlight when BibTeX matches!</span>
            <span style="display:inline-flex;gap:4px;align-items:center;flex:0 0 auto;white-space:nowrap;">
              <button class="aug-small-btn" id="snf-pg-prev" aria-label="Previous page" title="Previous page">◀</button>
              <span style="white-space:nowrap;">p.&nbsp;${st.pdfPage}</span>
              <button class="aug-small-btn" id="snf-pg-next" aria-label="Next page" title="Next page">▶</button>
            </span>
          </div>
          <div class="snf-page-and-text" style="flex:1;overflow:auto;padding:8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px;align-items:start;">
            <canvas id="snf-pdf-canvas" class="snf-pdf-canvas" style="background:#fff;border:1px solid #64748b;max-width:100%;height:auto;box-shadow:0 2px 6px rgba(0,0,0,0.18);"></canvas>
            <div id="snf-selectable-text" class="qiqqa-selectable" style="min-width:0;overflow-wrap:anywhere;padding:10px;background:var(--q-surface);border:1px solid var(--q-veryverydark);line-height:1.55;font-size:max(12.5px, calc(12.5px * var(--q-fs, 1)));">
              <div style="font-size:15px;font-weight:700;margin-bottom:4px;">${highlightGoodnessOfFitHtml(doc.title, doc)}</div>
              <div style="color:var(--q-link);margin-bottom:6px;">${highlightGoodnessOfFitHtml(doc.authors_display, doc)} (${doc.year ? `<span style="background:#fef08a;padding:0 3px;border-radius:2px;color:#713f12;">${doc.year}</span>` : 'n.d.'}) — <em>${escapeHtml(doc.venue)}</em></div>
              ${doc.doi ? `<div style="font-family:Consolas,monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:6px;">DOI: ${escapeHtml(doc.doi)}</div>` : ''}
              <p style="margin:0;">${highlightGoodnessOfFitHtml(doc.abstract_text, doc)}</p>
            </div>
          </div>
        </div>

        <!-- Upper-Right: Goodness-of-Fit Green BibTeXEditorControl -->
        <div style="display:flex;flex-direction:column;overflow:auto;padding:8px;background:var(--q-surface);">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px 8px;margin-bottom:4px;">
            <strong style="white-space:nowrap;">Step 2: BibTeX ${bibComplete ? '✓ complete' : '· fields missing'}</strong>
            <button class="aug-small-btn" id="snf-toggle-raw">${st.rawMode ? 'Switch to Form Grid' : '⇄ Raw BibTeX'}</button>
          </div>
          <div class="bibtex-editor-box ${bibComplete ? '' : 'missing'}" style="flex:1;display:flex;flex-direction:column;">
            ${
              st.rawMode
                ? `<textarea id="snf-raw-bib" spellcheck="false" style="flex:1;width:100%;font-family:Consolas,monospace;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));background:transparent;color:var(--q-text);border:none;resize:none;">${escapeHtml(rawBib)}</textarea>`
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
      <div style="flex:0.95;min-height:0;display:flex;flex-direction:column;background:var(--q-verylight);overflow:hidden;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;background:var(--q-base);border-bottom:1px solid var(--q-veryverydark);">
          <strong style="white-space:nowrap;">Crossref search:</strong>
          <input id="snf-query-input" type="text" aria-label="Crossref search terms" value="${escapeHtml(st.query)}" style="flex:1 1 220px;min-width:0;padding:4px 7px;border:1px solid var(--q-veryverydark);background:var(--q-surface);" placeholder="Title, authors, DOI, or arXiv ID..." />
          <button class="aug-small-btn primary" id="snf-run-search" style="flex-shrink:0;">${st.loading ? 'Searching Crossref…' : 'Search Crossref'}</button>
          <button class="aug-small-btn" id="snf-enrich-doi" style="flex-shrink:0;" title="Run Rust TLS Crossref/OpenAlex/S2/arXiv identifier resolver">Resolve Exact DOI/arXiv</button>
        </div>

        <div style="flex:1;overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:6px;">
          ${
            st.candidates.length === 0
              ? `<div style="padding:18px;text-align:center;color:var(--q-muted);">
                  Click <strong>Search Crossref</strong> (or select text on the PDF above) to fetch live BibTeX candidates for <em>${escapeHtml(doc.title)}</em>.
                </div>`
              : st.candidates
                  .map(
                    (c, idx) => `
                <div style="display:grid;grid-template-columns:1fr auto;gap:10px;padding:8px 10px;border:1px solid var(--q-veryverydark);background:var(--q-surface);align-items:start;">
                  <div>
                    <div style="font-weight:700;font-size:12.5px;">${escapeHtml(c.title)} (${c.year ?? 'n.d.'}) <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-link);">[${escapeHtml(c.source)}]</span></div>
                    <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:4px;">${escapeHtml(c.authors)} — <em>${escapeHtml(c.venue)}</em> ${c.doi ? `· DOI: ${escapeHtml(c.doi)}` : ''}</div>
                    <pre style="margin:0;padding:5px;background:var(--q-light);border:1px solid var(--q-verydark);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));white-space:pre-wrap;">${escapeHtml(c.bibtex)}</pre>
                  </div>
                  <button class="aug-small-btn primary" data-snf-import="${idx}" style="padding:6px 10px;">Import into BibTeX ↑</button>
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
  const runSniffQuery = async () => {
    st.loading = true;
    ctx.onRerender();
    const { candidates: remote, error } = await searchCrossref(
      st.query,
      ctx.docs.map((d) => d.citekey)
    );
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
      st.currentDocId = prev.id;
      st.query = `${prev.title} ${prev.authors_display.split(';')[0] ?? ''}`.trim();
      st.candidates = [];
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
      st[key] = (e.target as HTMLInputElement).checked;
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
    st.query = qInp.value;
  });
  qInp?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void runSniffQuery();
  });
  container.querySelector('#snf-run-search')?.addEventListener('click', () => void runSniffQuery());
  container.querySelector('#snf-enrich-doi')?.addEventListener('click', () => {
    ctx.onAutoEnrichDoi(doc, doc.doi || st.query);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-snf-import]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const c = st.candidates[Number(btn.dataset.snfImport)];
      if (!c) return;
      doc.title = c.title;
      doc.authors_display = c.authors;
      doc.year = c.year;
      doc.venue = c.venue;
      doc.doi = c.doi;
      doc.citekey = c.citekey;
      extra.rawBibtexOverride = c.bibtex;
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

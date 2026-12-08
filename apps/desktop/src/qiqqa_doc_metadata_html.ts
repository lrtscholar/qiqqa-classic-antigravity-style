// DocumentMetadataControlsPanel markup: tab strip, Properties, Annotations and Preview tab bodies.

import { escapeHtml, safeUrl } from './html_util';
import { hexToRgba, QIQQA_BIBTEX_TYPES, QIQQA_READING_STAGES } from './qiqqa_widgets_core';
import type { DmPanelCtx } from './qiqqa_doc_metadata_panel';

export function renderDmPanelHtml(dc: DmPanelCtx): string {
  const { doc, pState, previewCols, extra, rawBib, hasBib, parseErr, totalAnnCount, annotatedPageSet, estTotalPages, allowedTabs, tabLabels, docHighlights, docNotes } = dc;
  return `
    <div class="doc-meta-panel">
      <div class="q-sub-tabs">
        ${allowedTabs
          .map(
            (tid) =>
              `<button class="q-sub-tab ${pState.activeTab === tid ? 'active' : ''}" data-dm-tab="${tid}">${tabLabels[tid]}</button>`
          )
          .join('')}
      </div>

      <div class="infobar-scroll ${pState.activeTab === 'preview' ? 'preview-tab-active' : ''}">
        ${
          pState.activeTab === 'properties'
            ? `
          <div class="infobar-item">
            <div class="infobar-header"><span>Reference Summary</span></div>
            <div class="infobar-body">
              <input class="qm-title-input" id="dm-title" value="${escapeHtml(doc.title)}" placeholder="Title" title="TitleCombined (click to edit)" />
              <input class="qm-sub-input" id="dm-authors" value="${escapeHtml(doc.authors_display)}" placeholder="Authors (Surname, Given; ...)" title="AuthorsCombined" />
              <input class="qm-sub-input" id="dm-year" value="${doc.year ?? ''}" placeholder="Year" title="YearCombined" />
              ${
                doc.doc_kind === 'vanilla'
                  ? `<div style="margin-top:6px;"><button class="aug-small-btn primary" id="dm-attach-vanilla" style="width:100%;">Attach PDF / EPUB to Vanilla Reference</button></div>`
                  : ''
              }
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Reference Details (BibTeX)</span></div>
            <div class="infobar-body">
              <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(72px, 1fr));gap:3px;">
                <button class="aug-small-btn" id="dm-bib-find" title="Look up this record in Crossref and OpenAlex (by its DOI, a DOI printed in the PDF, or its title) and review the details before applying them">Find</button>
                <button class="aug-small-btn primary" id="dm-bib-sniffer" title="Fire up the Qiqqa BibTeX Sniffer (Ctrl+B)">Sniffer</button>
                <button class="aug-small-btn" id="dm-bib-summary" title="Populate BibTeX from Reference Summary above">Summary</button>
                <button class="aug-small-btn" id="dm-bib-scholar" title="Search Google Scholar for this title in your browser (opens a new tab)">Scholar</button>
              </div>

              <div class="bibtex-editor-box ${parseErr ? 'error' : !hasBib ? 'missing' : ''}">
                ${
                  pState.bibtexRawMode
                    ? `<textarea id="dm-bib-raw" style="width:100%;min-height:175px;border:none;background:transparent;color:var(--q-text);font-family:Consolas,monospace;font-size:max(11px, calc(11px * var(--q-fs, 1)));resize:vertical;outline:none;">${escapeHtml(rawBib)}</textarea>`
                    : `
                  <div class="bibtex-grid-row">
                    <label><strong>Type</strong></label>
                    <select id="dm-bib-type">
                      ${QIQQA_BIBTEX_TYPES.map((t) => `<option value="${t}" ${extra.bibType === t ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-key"><strong>Key</strong></label>
                    <input id="dm-bib-key" value="${escapeHtml(doc.citekey)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-title"><strong>title</strong></label>
                    <input id="dm-bib-f-title" value="${escapeHtml(doc.title)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-author"><strong>author</strong></label>
                    <input id="dm-bib-f-author" value="${escapeHtml(doc.authors_display)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-year"><strong>year</strong></label>
                    <input id="dm-bib-f-year" value="${doc.year ?? ''}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-venue">${extra.bibType === 'article' || extra.bibType === 'inproceedings' ? `<strong>${extra.bibType === 'inproceedings' ? 'booktitle' : 'journal'}</strong>` : extra.bibType === 'inproceedings' ? 'booktitle' : 'journal'}</label>
                    <input id="dm-bib-f-venue" value="${escapeHtml(doc.venue)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-vol">volume</label>
                    <input id="dm-bib-f-vol" value="${escapeHtml(extra.volume)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-num">number</label>
                    <input id="dm-bib-f-num" value="${escapeHtml(extra.number)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-pages">pages</label>
                    <input id="dm-bib-f-pages" value="${escapeHtml(extra.pages)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-pub">${extra.bibType === 'book' || extra.bibType === 'incollection' ? '<strong>publisher</strong>' : 'publisher'}</label>
                    <input id="dm-bib-f-pub" value="${escapeHtml(extra.publisher)}" />
                  </div>
                  <div class="bibtex-grid-row">
                    <label for="dm-bib-f-doi">doi</label>
                    <input id="dm-bib-f-doi" value="${escapeHtml(doc.doi ?? '')}" />
                  </div>
                  ${(extra.customBibFields ?? [])
                    .map(
                      (cf, cIdx) => `
                  <div class="bibtex-grid-row" style="grid-template-columns:74px minmax(0,1fr) 18px;">
                    <input data-dm-cf-key="${cIdx}" value="${escapeHtml(cf.key)}" placeholder="field" title="Custom BibTeX field name (searchable via field:value)" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));padding:1px 3px;" />
                    <input data-dm-cf-val="${cIdx}" value="${escapeHtml(cf.value)}" placeholder="value" aria-label="Value for ${escapeHtml(cf.key || 'custom field')}" />
                    <button aria-label="Remove custom field" data-dm-cf-del="${cIdx}" title="Remove custom field" style="border:none;background:none;cursor:pointer;color:var(--q-muted);padding:0;">×</button>
                  </div>`
                    )
                    .join('')}
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">
                    <button class="aug-small-btn" id="dm-bib-add-custom" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:1px 6px;" title="Add custom BibTeX field (e.g. jurisdiction, url, archivePrefix)">+ Custom Field</button>
                    <button class="q-hyperlink" id="dm-bib-inline-swap" title="Switch between Structured Grid and Raw BibTeX" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:inherit;text-decoration:underline;">⇄ Raw BibTeX</button>
                  </div>`
                }
                ${
                  !hasBib
                    ? `<div style="margin-top:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">Qiqqa has not yet associated full BibTeX with this document. Use <strong>Sniffer</strong> or <strong>Find</strong> above.</div>`
                    : ''
                }
              </div>

              <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:2px;">
                <button class="aug-small-btn" id="dm-bib-popup" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" title="Open the BibTeX editor in a larger window">Open</button>
                <button class="aug-small-btn" id="dm-bib-toggle" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" title="Toggle Grid / Raw BibTeX">${pState.bibtexRawMode ? 'Grid' : 'Toggle'}</button>
                <button class="aug-small-btn" id="dm-bib-err" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));" title="Check this BibTeX entry for missing or malformed fields">Check</button>
                <button class="aug-small-btn" id="dm-bib-copy" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Copy</button>
                <button class="aug-small-btn" id="dm-bib-clear" style="padding:2px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Clear</button>
              </div>
            </div>
          </div>

          <div class="infobar-item">
            <button class="infobar-header" id="dm-pwd-hdr">
              <span>Unlock encrypted PDF</span>
              <span>${pState.collapsedPassword ? '+' : '−'}</span>
            </button>
            ${
              pState.collapsedPassword
                ? ''
                : `<div class="infobar-body" style="display:flex;gap:4px;">
                    <input type="password" id="dm-pwd-in" placeholder="Encrypted PDF password" style="flex:1;padding:2px 5px;border:1px solid var(--q-veryverydark);" />
                    <button class="aug-small-btn" id="dm-pwd-set">Set</button>
                    <button class="aug-small-btn" id="dm-pwd-clr">Clear</button>
                  </div>`
            }
          </div>
        `
            : pState.activeTab === 'annotations'
              ? `
          <div class="infobar-item">
            <div class="infobar-header"><span>Review</span></div>
            <div class="infobar-body">
              <div class="bibtex-grid-row">
                <label>Stage</label>
                <select id="dm-rev-stage">
                  <option value="" ${!doc.reading_stage ? 'selected' : ''}></option>
                  ${Array.from(new Set([...QIQQA_READING_STAGES, doc.reading_stage].filter(Boolean)))
                    .map((st) => `<option value="${escapeHtml(st)}" ${doc.reading_stage === st ? 'selected' : ''}>${escapeHtml(st)}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="bibtex-grid-row">
                <label>Rating</label>
                <select id="dm-rev-rating">
                  <option value="0" ${doc.rating === 0 ? 'selected' : ''}>(unrated)</option>
                  ${[1, 2, 3, 4, 5]
                    .map((r) => `<option value="${r}" ${doc.rating === r ? 'selected' : ''}>${r} (${'★'.repeat(r)})</option>`)
                    .join('')}
                </select>
              </div>
              <div class="bibtex-grid-row">
                <label>Favourite</label>
                <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
                  <input type="checkbox" id="dm-rev-fav" ${doc.is_favourite ? 'checked' : ''} />
                  <span>Favourite paper</span>
                </label>
              </div>
              <div class="bibtex-grid-row">
                <label>Colour</label>
                <div style="display:flex;gap:4px;align-items:center;">
                  <input type="color" id="dm-rev-col" aria-label="Document colour" title="Document colour" value="${extra.colour || '#ffffff'}" style="width:28px;height:20px;padding:0;border:1px solid var(--q-veryverydark);" />
                  <button class="aug-small-btn" id="dm-rev-col-clr" aria-label="Clear document colour" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));">Clear</button>
                </div>
              </div>
              <div style="margin-top:6px;padding-top:5px;border-top:1px solid var(--q-verydark);font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">
                <div>Last Read: <strong style="color:var(--q-text);">${escapeHtml(extra.dateLastRead || 'Today')}</strong></div>
                <div>Added: <strong style="color:var(--q-text);">${escapeHtml(extra.dateAdded)}</strong></div>
                <div>Cited: <strong style="color:var(--q-text);">${escapeHtml(extra.dateLastCited || 'Never')}</strong></div>
              </div>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Tags</span></div>
            <div class="infobar-body">
              <div style="display:flex;flex-wrap:wrap;gap:3px;margin-bottom:5px;">
                ${doc.tags
                  .map(
                    (t) =>
                      `<span style="display:inline-flex;align-items:center;gap:3px;padding:1px 5px;background:var(--q-light);border:1px solid var(--q-veryverydark);border-radius:3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(t)} <button data-rm-tag="${escapeHtml(t)}" aria-label="Remove tag ${escapeHtml(t)}" title="Remove tag ${escapeHtml(t)}" style="border:none;background:none;cursor:pointer;padding:0;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">×</button></span>`
                  )
                  .join('')}
                ${doc.tags.length === 0 ? `<span style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">No manual tags</span>` : ''}
              </div>
              <div style="display:flex;gap:3px;">
                <input id="dm-tag-input" aria-label="Add a tag" placeholder="Add tag (Enter)..." style="flex:1;padding:2px 5px;border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" />
                <button class="aug-small-btn" id="dm-tag-add" aria-label="Add tag" title="Add tag">+</button>
              </div>
              ${
                doc.auto_tags.length > 0
                  ? `<div style="margin-top:6px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">AutoTags: ${doc.auto_tags.map((a) => escapeHtml(a)).join('; ')}</div>`
                  : ''
              }
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Comments</span></div>
            <div class="infobar-body">
              <textarea id="dm-comments" aria-label="Personal review comments" style="width:100%;min-height:72px;border:1px solid var(--q-veryverydark);padding:4px;font-family:inherit;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));" placeholder="Personal review comments &amp; reading notes...">${escapeHtml(extra.comments)}</textarea>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Annotation Report (${totalAnnCount})</span></div>
            <div class="infobar-body">
              <div style="display:flex;gap:4px;margin-bottom:6px;">
                <button class="aug-small-btn" id="dm-ann-refresh" style="flex:1;">Refresh</button>
                <button class="aug-small-btn primary" id="dm-ann-popup" style="flex:1;">Full Report</button>
              </div>
              ${
                totalAnnCount === 0
                  ? `<div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">No highlights or box annotations yet. Open paper and use <strong>Highlighter (Ctrl+H)</strong> or <strong>Box Annotation (Ctrl+A)</strong>!</div>`
                  : [
                      ...extra.boxAnnotations.map(
                        (ba) => `
                        <div class="q-ann-mini" data-jump-p="${ba.page}" style="padding:5px 7px;margin-bottom:5px;border:1px solid var(--q-verydark);border-left:4px solid ${escapeHtml(ba.color)};background:var(--q-verylight);cursor:pointer;font-size:max(11px, calc(11px * var(--q-fs, 1)));border-radius:2px;">
                          <div style="display:flex;justify-content:space-between;font-weight:700;">
                            <span>■ Page ${ba.page} ■</span>
                            ${ba.rating ? `<span style="color:var(--q-star);">${'★'.repeat(ba.rating)}</span>` : ''}
                          </div>
                          ${ba.text ? `<div style="margin-top:2px;">${escapeHtml(ba.text)}</div>` : ''}
                          ${ba.tags.length > 0 ? `<div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-link);margin-top:2px;">#${ba.tags.map(escapeHtml).join(' #')}</div>` : ''}
                          ${ba.imageDataUrl && !ba.suppressImage ? `<img src="${escapeHtml(safeUrl(ba.imageDataUrl, true))}" alt="Box snapshot" style="max-width:100%;max-height:56px;margin-top:4px;border:1px solid #cbd5e1;" />` : ''}
                        </div>`
                      ),
                      ...docHighlights.map(
                        (hl) => `
                        <div class="q-ann-mini" data-jump-p="${hl.page}" style="padding:4px 7px;margin-bottom:4px;border-left:4px solid ${escapeHtml(hl.color)};background:${hexToRgba(hl.color, 0.16)};cursor:pointer;font-size:max(11px, calc(11px * var(--q-fs, 1)));border-radius:2px;">
                          <div style="font-weight:700;font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">Page ${hl.page} · ${escapeHtml(hl.semanticLabel || 'Highlight')}</div>
                          <div>"${escapeHtml(hl.text.slice(0, 125))}${hl.text.length > 125 ? '…' : ''}"</div>
                          ${hl.comment ? `<div style="font-style:italic;margin-top:2px;">Note: ${escapeHtml(hl.comment)}</div>` : ''}
                        </div>`
                      ),
                      ...docNotes.map(
                        (n) =>
                          `<div style="padding:4px 6px;margin-bottom:4px;border-left:3px solid #eab308;background:var(--q-verylight);font-size:max(11px, calc(11px * var(--q-fs, 1)));">${escapeHtml(n)}</div>`
                      ),
                    ].join('')
              }
            </div>
          </div>
        `
              : `
          <div class="dm-preview-panel-fill">
            <details class="dm-abstract-details" id="dm-abstract-details" ${pState.abstractExpanded ? 'open' : ''}>
              <summary>
                <span>Abstract &amp; Summary</span>
                <span style="font-size:max(11px, calc(10px * var(--q-fs, 1)));font-weight:400;color:var(--q-muted);">${doc.abstract_text ? `${Math.min(999, doc.abstract_text.trim().split(/\s+/).length)} words` : 'Empty'}</span>
              </summary>
              <div style="padding:5px;">
                <textarea id="dm-abstract" style="width:100%;min-height:76px;border:1px solid var(--q-veryverydark);padding:4px;font-family:inherit;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.42;">${escapeHtml(doc.abstract_text)}</textarea>
              </div>
            </details>

            <div class="dm-preview-shell">
              <div class="dm-preview-toolbar" id="dm-preview-toolbar">
                <div class="dm-preview-col-seg" role="group" aria-label="Preview pages per row">
                  <button
                    class="aug-small-btn ${previewCols === 1 ? 'primary' : ''}"
                    id="dm-prev-cols-1"
                    data-dm-prev-cols="1"
                    title="1-Up: Scroll continuously down through full-width pages"
                  >1-Up</button>
                  <button
                    class="aug-small-btn ${previewCols === 2 ? 'primary' : ''}"
                    id="dm-prev-cols-2"
                    data-dm-prev-cols="2"
                    title="2-Up: Show 2 pages side-by-side per row"
                  >2-Up</button>
                  <button
                    class="aug-small-btn ${previewCols === 4 ? 'primary' : ''}"
                    id="dm-prev-cols-4"
                    data-dm-prev-cols="4"
                    title="4-Up: Show 4 pages side-by-side contact sheet"
                  >4-Up</button>
                  ${
                    annotatedPageSet.size > 0
                      ? `<button
                          class="aug-small-btn ${pState.previewFilterAnnotated ? 'primary' : ''}"
                          id="dm-prev-filter-ann"
                          title="Filter preview to pages with highlights, box notes, or ink (${annotatedPageSet.size} annotated)"
                        >★ ${annotatedPageSet.size}</button>`
                      : ''
                  }
                </div>
                <div style="display:inline-flex;align-items:center;gap:4px;">
                  <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">p.</span>
                  <input
                    id="dm-prev-jump"
                    value="${Math.max(1, Math.min(estTotalPages, pState.previewPage || 1))}"
                    title="Type page number and press Enter to scroll preview"
                    style="width:32px;text-align:center;padding:1px 3px;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-variant-numeric:tabular-nums;"
                  />
                  <span id="dm-prev-total-lbl" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);font-variant-numeric:tabular-nums;">/ ${estTotalPages}</span>
                  <button class="aug-small-btn primary" id="dm-open-full" title="Open document in full Reader at selected page">Open Tab</button>
                </div>
              </div>
              <div
                class="dm-preview-scroll-grid cols-${previewCols}"
                id="dm-preview-scroll-grid"
                data-preview-cols="${previewCols}"
              ></div>
            </div>
          </div>
        `
        }
      </div>
    </div>
  `;
}

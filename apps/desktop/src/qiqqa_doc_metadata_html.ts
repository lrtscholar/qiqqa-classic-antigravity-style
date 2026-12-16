// DocumentMetadataControlsPanel markup: tab strip, Properties, Annotations and Preview tab bodies.

import { escapeHtml, safeUrl } from './html_util';
import { hexToRgba, QIQQA_BIBTEX_TYPES, QIQQA_READING_STAGES } from './qiqqa_widgets_core';
import { isChapterSource } from './source_metadata';
import type { DmPanelCtx } from './qiqqa_doc_metadata_panel';

export function renderDmPanelHtml(dc: DmPanelCtx): string {
  const { doc, pState, previewCols, extra, rawBib, hasBib, parseErr, totalAnnCount, annotatedPageSet, estTotalPages, allowedTabs, tabLabels, docHighlights, docNotes } = dc;
  const locator = isChapterSource(doc) ? 'Chapter' : 'Page';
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
                  ? `<div class="is-fe7b497"><button class="is-0466783 aug-small-btn primary" id="dm-attach-vanilla">Attach PDF / EPUB to Vanilla Reference</button></div>`
                  : ''
              }
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Reference Details (BibTeX)</span></div>
            <div class="infobar-body">
              <div class="is-d64cdc1">
                <button class="aug-small-btn" id="dm-bib-find" title="Look up this record in Crossref and OpenAlex (by its DOI, a DOI printed in the PDF, or its title) and review the details before applying them">Find</button>
                <button class="aug-small-btn primary" id="dm-bib-sniffer" title="Fire up the Qiqqa BibTeX Sniffer (Ctrl+B)">Sniffer</button>
                <button class="aug-small-btn" id="dm-bib-summary" title="Populate BibTeX from Reference Summary above">Summary</button>
                <button class="aug-small-btn" id="dm-bib-scholar" title="Search Google Scholar for this title in your browser (opens a new tab)">Scholar</button>
              </div>

              <div class="bibtex-editor-box ${parseErr ? 'error' : !hasBib ? 'missing' : ''}">
                ${
                  pState.bibtexRawMode
                    ? `<textarea id="dm-bib-raw" class="is-28451ab">${escapeHtml(rawBib)}</textarea>`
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
                  <div class="is-9f3bbe3 bibtex-grid-row">
                    <input data-dm-cf-key="${cIdx}" value="${escapeHtml(cf.key)}" placeholder="field" title="Custom BibTeX field name (searchable via field:value)" class="is-5357fb6" />
                    <input data-dm-cf-val="${cIdx}" value="${escapeHtml(cf.value)}" placeholder="value" aria-label="Value for ${escapeHtml(cf.key || 'custom field')}" />
                    <button aria-label="Remove custom field" data-dm-cf-del="${cIdx}" title="Remove custom field" class="is-55e7d98">×</button>
                  </div>`
                    )
                    .join('')}
                  <div class="is-05795e2">
                    <button class="is-095bc71 aug-small-btn" id="dm-bib-add-custom" title="Add custom BibTeX field (e.g. jurisdiction, url, archivePrefix)">+ Custom Field</button>
                    <button class="is-e3c8880 q-hyperlink" id="dm-bib-inline-swap" title="Switch between Structured Grid and Raw BibTeX">⇄ Raw BibTeX</button>
                  </div>`
                }
                ${
                  !hasBib
                    ? `<div class="is-bf4d61e">Qiqqa has not yet associated full BibTeX with this document. Use <strong>Sniffer</strong> or <strong>Find</strong> above.</div>`
                    : ''
                }
              </div>

              <div class="is-583c501">
                <button class="is-73135f8 aug-small-btn" id="dm-bib-popup" title="Open the BibTeX editor in a larger window">Open</button>
                <button class="is-73135f8 aug-small-btn" id="dm-bib-toggle" title="Toggle Grid / Raw BibTeX">${pState.bibtexRawMode ? 'Grid' : 'Toggle'}</button>
                <button class="is-73135f8 aug-small-btn" id="dm-bib-err" title="Check this BibTeX entry for missing or malformed fields">Check</button>
                <button class="is-73135f8 aug-small-btn" id="dm-bib-copy">Copy</button>
                <button class="is-73135f8 aug-small-btn" id="dm-bib-clear">Clear</button>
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
                : `<div class="is-74cac98 infobar-body">
                    <input type="password" id="dm-pwd-in" placeholder="Encrypted PDF password" class="is-bade84b" />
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
                <label class="is-e678fe8">
                  <input type="checkbox" id="dm-rev-fav" ${doc.is_favourite ? 'checked' : ''} />
                  <span>Favourite paper</span>
                </label>
              </div>
              <div class="bibtex-grid-row">
                <label>Colour</label>
                <div class="is-c8a2088">
                  <input type="color" id="dm-rev-col" aria-label="Document colour" title="Document colour" value="${extra.colour || '#ffffff'}" class="is-5b58114" />
                  <button class="is-cfcb41c aug-small-btn" id="dm-rev-col-clr" aria-label="Clear document colour">Clear</button>
                </div>
              </div>
              <div class="is-b426d78">
                <div>Last Read: <strong class="is-a3066b1">${escapeHtml(extra.dateLastRead || 'Today')}</strong></div>
                <div>Added: <strong class="is-a3066b1">${escapeHtml(extra.dateAdded)}</strong></div>
                <div>Cited: <strong class="is-a3066b1">${escapeHtml(extra.dateLastCited || 'Never')}</strong></div>
              </div>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Tags</span></div>
            <div class="infobar-body">
              <div class="is-6f1c018">
                ${doc.tags
                  .map(
                    (t) =>
                      `<span class="is-43a7dbb">${escapeHtml(t)} <button data-rm-tag="${escapeHtml(t)}" aria-label="Remove tag ${escapeHtml(t)}" title="Remove tag ${escapeHtml(t)}" class="is-5179f97">×</button></span>`
                  )
                  .join('')}
                ${doc.tags.length === 0 ? `<span class="is-8159b37">No manual tags</span>` : ''}
              </div>
              <div class="is-6264d03">
                <input id="dm-tag-input" data-catalog-doc="${escapeHtml(doc.id)}" aria-label="Add a tag" placeholder="Add tag (Enter)..." class="is-c193a8d" />
                <button class="aug-small-btn" id="dm-tag-add" aria-label="Add tag" title="Add tag">+</button>
              </div>
              ${
                doc.auto_tags.length > 0
                  ? `<div class="is-bf4d61e">AutoTags: ${doc.auto_tags.map((a) => escapeHtml(a)).join('; ')}</div>`
                  : ''
              }
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Comments</span></div>
            <div class="infobar-body">
              <textarea id="dm-comments" aria-label="Personal review comments" class="is-c57c25b" placeholder="Personal review comments &amp; reading notes...">${escapeHtml(extra.comments)}</textarea>
            </div>
          </div>

          <div class="infobar-item">
            <div class="infobar-header"><span>Annotation Report (${totalAnnCount})</span></div>
            <div class="infobar-body">
              <div class="is-a638f50">
                <button class="is-97445a8 aug-small-btn" id="dm-ann-refresh">Refresh</button>
                <button class="is-97445a8 aug-small-btn primary" id="dm-ann-popup">Full Report</button>
              </div>
              ${
                totalAnnCount === 0
                  ? `<div class="is-775ec20">No highlights or box annotations yet. Open paper and use <strong>Highlighter (Ctrl+H)</strong> or <strong>Box Annotation (Ctrl+A)</strong>!</div>`
                  : [
                      ...extra.boxAnnotations.map(
                        (ba) => `
                        <div class="q-ann-mini" data-jump-p="${ba.page}" style="padding:5px 7px;margin-bottom:5px;border:1px solid var(--q-verydark);border-left:4px solid ${escapeHtml(ba.color)};background:var(--q-verylight);cursor:pointer;font-size:max(11px, calc(11px * var(--q-fs, 1)));border-radius:2px;">
                          <div class="is-6b5c768">
                            <span>■ ${locator} ${ba.page} ■</span>
                            ${ba.rating ? `<span class="is-f826386">${'★'.repeat(ba.rating)}</span>` : ''}
                          </div>
                          ${ba.text ? `<div class="is-7a21c6a">${escapeHtml(ba.text)}</div>` : ''}
                          ${ba.tags.length > 0 ? `<div class="is-f3db633">#${ba.tags.map(escapeHtml).join(' #')}</div>` : ''}
                          ${ba.imageDataUrl && !ba.suppressImage ? `<img src="${escapeHtml(safeUrl(ba.imageDataUrl, true))}" alt="Box snapshot" class="is-ffe63e5" />` : ''}
                        </div>`
                      ),
                      ...docHighlights.map(
                        (hl) => `
                        <div class="q-ann-mini" data-jump-p="${hl.page}" style="padding:4px 7px;margin-bottom:4px;border-left:4px solid ${escapeHtml(hl.color)};background:${hexToRgba(hl.color, 0.16)};cursor:pointer;font-size:max(11px, calc(11px * var(--q-fs, 1)));border-radius:2px;">
                          <div class="is-9ad033f">${locator} ${hl.page} · ${escapeHtml(hl.semanticLabel || 'Highlight')}</div>
                          <div>"${escapeHtml(hl.text.slice(0, 125))}${hl.text.length > 125 ? '…' : ''}"</div>
                          ${hl.comment ? `<div class="is-03388c9">Note: ${escapeHtml(hl.comment)}</div>` : ''}
                        </div>`
                      ),
                      ...docNotes.map(
                        (n) =>
                          `<div class="is-b9027d7">${escapeHtml(n)}</div>`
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
                <span class="is-a8431cd">${doc.abstract_text ? `${Math.min(999, doc.abstract_text.trim().split(/\s+/).length)} words` : 'Empty'}</span>
              </summary>
              <div class="is-beab848">
                <textarea id="dm-abstract" class="is-1f407b1">${escapeHtml(doc.abstract_text)}</textarea>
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
                <div class="is-122b3a0">
                  <span class="is-bffffa7">p.</span>
                  <input
                    id="dm-prev-jump"
                    value="${Math.max(1, Math.min(estTotalPages, pState.previewPage || 1))}"
                    title="Type page number and press Enter to scroll preview"
                    class="is-2e529d5"
                  />
                  <span id="dm-prev-total-lbl" class="is-ee401d2">/ ${estTotalPages}</span>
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

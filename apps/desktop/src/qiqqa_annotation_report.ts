// Clean-sheet port of Classic Qiqqa Annotation Report Options & Viewer (`AnnotationReportOptionsWindow.xaml`).

import { html, rawHtml, safeUrl, setHtml } from './html_util';
import { type DocRecord, type WordDocumentModelDto } from './bridge';
import { icon } from './icons';
import { ensureDocExtraNormalized, formatDocBibtex, hexToRgba, QIQQA_READING_STAGES, renderToolbarButtonHtml, type DocExtraUserMeta } from './qiqqa_widgets';
import { formatSingleAuthorShort } from './qiqqa_incite';
import { copyTextReporting } from './copy_text';
import type { AnnotationReportSource, ReportHighlight } from './reader_annotation_changes';

// ============================================================================
// 4. QIQQA ANNOTATION REPORT OPTIONS MODAL & VIEWER TAB
// ============================================================================

export interface AnnotationReportConfig {
  source?: AnnotationReportSource;
  includeHighlights: boolean;
  includeBoxNotes: boolean;
  includeInks?: boolean;
  includeComments: boolean;
  includeAbstract: boolean;
  includeBibtex: boolean;
  includeAllDocs?: boolean;
  onlyFavourites: boolean;
  minRating: number;
  stageFilter: string;
  followUpAfter?: string;
  imageOverride?: 'respect' | 'show_all' | 'hide_all';
  textOverride?: 'respect' | 'show_all' | 'hide_all';
  selectedTags: Set<string>;
}

export function openAnnotationReportOptionsModal(
  docs: DocRecord[],
  onGenerateReportTab: (filteredDocs: DocRecord[], cfg: AnnotationReportConfig) => void,
  getExtra: (d: DocRecord) => DocExtraUserMeta,
  source: AnnotationReportSource
) {
  document.getElementById('qiqqa-annrep-modal')?.remove();
  const annotTagSet = new Set<string>();
  for (const d of docs) {
    for (const t of d.tags) annotTagSet.add(t);
    const ex = ensureDocExtraNormalized(getExtra(d));
    for (const b of ex.boxAnnotations) for (const t of b.tags) annotTagSet.add(t);
    for (const h of source.highlights.get(d) ?? []) for (const t of h.tags) annotTagSet.add(t);
  }
  const allTags = Array.from(annotTagSet).sort();

  const cfg: AnnotationReportConfig = {
    source,
    includeHighlights: true,
    includeBoxNotes: true,
    includeInks: true,
    includeComments: true,
    includeAbstract: true,
    includeBibtex: false,
    includeAllDocs: true,
    onlyFavourites: false,
    minRating: 0,
    stageFilter: '',
    followUpAfter: '',
    imageOverride: 'respect',
    textOverride: 'respect',
    selectedTags: new Set<string>(),
  };

  const backdrop = document.createElement('div');
  backdrop.id = 'qiqqa-annrep-modal';
  backdrop.className = 'qiqqa-modal-backdrop';
  const closeModal = () => {
    window.removeEventListener('keydown', onEsc, true);
    backdrop.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  setHtml(backdrop, html`
    <div class="qiqqa-modal-window" style="width:720px;">
      <div class="qiqqa-modal-titlebar">
        <span>${icon('report', 14)} Qiqqa Annotation Report Options (${docs.length} document${docs.length === 1 ? '' : 's'} in scope)</span>
        <button class="dtl-tab-close" id="ar-close" aria-label="Close annotation report" title="Close annotation report">✕</button>
      </div>
      <div style="padding:12px;display:flex;flex-direction:column;gap:10px;background:var(--q-light);color:var(--q-text);overflow-y:auto;max-height:78vh;">
        <!-- Section 1: Tag Filters (Exhibit image016 #1) -->
        <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong>1. Tag Filters (Select ALL or NO tags for complete report)</strong>
            <span>
              <button class="q-hyperlink" id="ar-sel-all">Select All</button>
              <button class="q-hyperlink" id="ar-sel-none">Select None</button>
            </span>
          </div>
          <div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:6px;">
            <label><input type="checkbox" id="ar-hl" checked /> <strong>*Highlights*</strong> (12 Colours)</label>
            <label><input type="checkbox" id="ar-box" checked /> <strong>*Box Annotations*</strong></label>
            <label><input type="checkbox" id="ar-ink" checked /> <strong>*Inks*</strong></label>
            <label><input type="checkbox" id="ar-com" checked /> <strong>*Review Comments*</strong></label>
          </div>
          ${
            allTags.length > 0
              ? html`<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;max-height:105px;overflow-y:auto;border:1px solid var(--q-verydark);padding:5px;background:var(--q-verylight);">
                  ${allTags.map((t) => html`<label style="font-size:max(11px, calc(11px * var(--q-fs, 1)));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><input type="checkbox" data-ar-tag="${t}" /> ${t}</label>`)}
                </div>`
              : ''
          }
        </div>

        <!-- Section 2: Other Filters & Document Details (Exhibit image016 #2 & #4) -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
            <div style="font-weight:700;margin-bottom:6px;">2. Other Filters</div>
            <div class="bibtex-grid-row" style="grid-template-columns:105px 1fr;">
              <label>Reading Stage:</label>
              <select id="ar-stage">
                <option value="">(Any Stage)</option>
                ${QIQQA_READING_STAGES.filter(Boolean).map((s) => html`<option value="${s}">${s}</option>`)}
              </select>
            </div>
            <div class="bibtex-grid-row" style="grid-template-columns:105px 1fr;margin-top:4px;">
              <label>Min Rating:</label>
              <select id="ar-rating">
                <option value="0">Any Rating</option>
                <option value="3">3+ Stars</option>
                <option value="4">4+ Stars</option>
                <option value="5">5 Stars Only</option>
              </select>
            </div>
            <div class="bibtex-grid-row" style="grid-template-columns:105px 1fr;margin-top:4px;">
              <label>Follow-up From:</label>
              <input type="date" id="ar-followup" />
            </div>
            <label style="display:block;margin-top:5px;"><input type="checkbox" id="ar-fav" /> Only Favourite (★) papers</label>
          </div>

          <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
            <div style="font-weight:700;margin-bottom:6px;">3. Document Details</div>
            <label style="display:block;margin-bottom:4px;"><input type="checkbox" id="ar-all-docs" checked /> Include papers without annotations</label>
            <label style="display:block;margin-bottom:4px;"><input type="checkbox" id="ar-abs" checked /> Include Document Abstract</label>
            <label style="display:block;"><input type="checkbox" id="ar-bib" /> Include Raw BibTeX Block</label>
          </div>
        </div>

        <!-- Section 4: Annotation Image / Text Overrides (Exhibit image016 #3) -->
        <div style="border:1px solid var(--q-veryverydark);background:var(--q-surface);padding:9px;">
          <div style="font-weight:700;margin-bottom:4px;">4. Annotation Image / Text Overrides</div>
          <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-bottom:6px;">
            Each Box Annotation captures both (i) a cropped PNG image of the PDF region and (ii) the underlying text snippet:
          </div>
          <div style="display:grid;grid-template-columns:125px repeat(3,1fr);gap:6px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));align-items:center;">
            <strong>Annotation Image:</strong>
            <label><input type="radio" name="ar-img-ov" value="respect" checked /> Respect annotation</label>
            <label><input type="radio" name="ar-img-ov" value="show_all" /> Show all images</label>
            <label><input type="radio" name="ar-img-ov" value="hide_all" /> Hide all images</label>
            <strong>Annotation Text:</strong>
            <label><input type="radio" name="ar-txt-ov" value="respect" checked /> Respect annotation</label>
            <label><input type="radio" name="ar-txt-ov" value="show_all" /> Show all text</label>
            <label><input type="radio" name="ar-txt-ov" value="hide_all" /> Hide all text</label>
          </div>
        </div>
      </div>
      <div style="padding:8px 12px;border-top:1px solid var(--q-veryverydark);background:var(--q-base);display:flex;justify-content:flex-end;gap:8px;">
        <button class="aug-small-btn" id="ar-cancel">Cancel</button>
        <button class="aug-small-btn primary" id="ar-generate">Generate Annotation Report</button>
      </div>
    </div>
  `);

  backdrop.querySelector('#ar-sel-all')?.addEventListener('click', () => {
    backdrop.querySelectorAll<HTMLInputElement>('[data-ar-tag]').forEach((c) => (c.checked = true));
  });
  backdrop.querySelector('#ar-sel-none')?.addEventListener('click', () => {
    backdrop.querySelectorAll<HTMLInputElement>('[data-ar-tag]').forEach((c) => (c.checked = false));
  });
  backdrop.querySelector('#ar-close')?.addEventListener('click', closeModal);
  backdrop.querySelector('#ar-cancel')?.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  backdrop.querySelector('#ar-generate')?.addEventListener('click', () => {
    cfg.includeHighlights = (backdrop.querySelector('#ar-hl') as HTMLInputElement).checked;
    cfg.includeBoxNotes = (backdrop.querySelector('#ar-box') as HTMLInputElement).checked;
    cfg.includeInks = (backdrop.querySelector('#ar-ink') as HTMLInputElement).checked;
    cfg.includeComments = (backdrop.querySelector('#ar-com') as HTMLInputElement).checked;
    cfg.includeAbstract = (backdrop.querySelector('#ar-abs') as HTMLInputElement).checked;
    cfg.includeBibtex = (backdrop.querySelector('#ar-bib') as HTMLInputElement).checked;
    cfg.includeAllDocs = (backdrop.querySelector('#ar-all-docs') as HTMLInputElement).checked;
    cfg.onlyFavourites = (backdrop.querySelector('#ar-fav') as HTMLInputElement).checked;
    cfg.minRating = Number((backdrop.querySelector('#ar-rating') as HTMLSelectElement).value) || 0;
    cfg.stageFilter = (backdrop.querySelector('#ar-stage') as HTMLSelectElement).value;
    cfg.followUpAfter = (backdrop.querySelector('#ar-followup') as HTMLInputElement).value;
    cfg.imageOverride =
      ((backdrop.querySelector('input[name="ar-img-ov"]:checked') as HTMLInputElement | null)
        ?.value as AnnotationReportConfig['imageOverride']) || 'respect';
    cfg.textOverride =
      ((backdrop.querySelector('input[name="ar-txt-ov"]:checked') as HTMLInputElement | null)
        ?.value as AnnotationReportConfig['textOverride']) || 'respect';
    backdrop.querySelectorAll<HTMLInputElement>('[data-ar-tag]:checked').forEach((c) => {
      cfg.selectedTags.add(c.dataset.arTag!);
    });
    // The dialog promises a complete report for either Select All or Select
    // None. A union of tag matches alone would still drop untagged passages.
    if (cfg.selectedTags.size === allTags.length) cfg.selectedTags.clear();

    const filtered = docs.filter((d) => {
      if (cfg.onlyFavourites && !d.is_favourite) return false;
      if ((d.rating ?? 0) < cfg.minRating) return false;
      if (cfg.stageFilter && d.reading_stage !== cfg.stageFilter) return false;
      const ex = ensureDocExtraNormalized(getExtra(d));
      const highlights = source.highlights.get(d) ?? [];
      const matches = (tags: string[]) => !cfg.selectedTags.size || tags.some((tag) => cfg.selectedTags.has(tag));
      const documentMatch = matches(d.tags);
      const hasHighlights = cfg.includeHighlights && highlights.some((h) => documentMatch || matches(h.tags));
      const hasBoxes = cfg.includeBoxNotes && ex.boxAnnotations.some((b) => matchesBox(b, cfg, documentMatch));
      if (!cfg.includeAllDocs) {
        const hasAny =
          hasBoxes || hasHighlights ||
          (cfg.includeInks && Object.values(ex.inkStrokes ?? {}).some((arr) => arr.length > 0)) ||
          (cfg.includeComments && Boolean(ex.comments));
        if (!hasAny) return false;
      }
      return documentMatch || hasHighlights || hasBoxes;
    });

    closeModal();
    onGenerateReportTab(filtered, cfg);
  });

  document.body.appendChild(backdrop);
}

function matchesBox(box: DocExtraUserMeta['boxAnnotations'][number], cfg: AnnotationReportConfig, documentMatch: boolean) {
  if (cfg.followUpAfter && (!box.followUpDate || box.followUpDate < cfg.followUpAfter)) return false;
  return documentMatch || box.tags.some((tag) => cfg.selectedTags.has(tag));
}

function locationLabel(hl: ReportHighlight) {
  return (hl.cfi || hl.epubSpineIndex !== undefined ? 'Chapter ' : 'Page ') + hl.page;
}

/** Preserve the displayed text as text, including literal links, markup and line breaks. */
function annotationMarkdown(report: WordDocumentModelDto): string {
  const literal = (line: string) => line
    .replace(/([\\`*_\[\]<>~|])/g, '\\$1')
    .replace(/^(\s*)([#>+-]|\d+[.)])(?=\s)/, '$1\\$2');
  const entries = report.blocks.map((block) => {
    const body = block.kind === 'table' ? block.rows.map((r) => r.join('\t')).join('\n') : block.text;
    const lines = body.split(/\r\n?|\n/).map(literal);
    if (block.kind === 'heading') return '## ' + lines.join(' ');
    if (block.kind === 'quote') return lines.map((line) => '> ' + line).join('  \n');
    const value = lines.join('  \n');
    return block.kind === 'paragraph' && block.bold ? '**' + value + '**' : value;
  });
  return ['# ' + report.title, ...entries].join('\n\n') + '\n';
}

export function renderAnnotationReportViewerTab(
  container: HTMLElement,
  reportDocs: DocRecord[],
  cfg: AnnotationReportConfig,
  marginNotes: Record<string, string[]>,
  getExtra: (d: DocRecord) => DocExtraUserMeta,
  onOpenDocAtPage: (docId: string, page: number) => void,
  onExportMarkdown: (content: string, expired: () => boolean) => void,
  onExportWord: (report: WordDocumentModelDto, expired: () => boolean) => void,
  onToast: (message: string) => void = () => {}
) {
  if (cfg.source?.expired()) {
    setHtml(container, html`<p role="status">The library or file changed. Generate a new annotation report.</p>`);
    return;
  }
  // Take a text snapshot alongside the viewer so exporting honors exactly
  // the selected papers, visibility settings, notes and page filters.
  const report: WordDocumentModelDto = { title: 'Qiqqa Annotation Report', blocks: [] };
  const line = (text: string, bold = false) => report.blocks.push({ kind: 'paragraph', text, bold });
  const generated = `Generated ${new Date().toLocaleString()} · ${reportDocs.length} document(s)`;
  line(generated);
  setHtml(container, html`
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <div class="aug-toolbar-tray">
        <div class="aug-toolbar-left">
          ${rawHtml(renderToolbarButtonHtml({ id: 'rep-print', iconName: 'print', caption: 'Print /\nSave PDF', tooltip: 'Print or save Annotation Report as PDF.' }))}
          ${rawHtml(renderToolbarButtonHtml({ id: 'rep-word', iconName: 'word', caption: 'Export to\nWord (.docx)', tooltip: 'Save the report text as a separate Word file. Quick Word stays unchanged.' }))}
          ${rawHtml(renderToolbarButtonHtml({ id: 'rep-md', iconName: 'export', caption: 'Save\nMarkdown', tooltip: 'Save the displayed report text as a Markdown file.' }))}
        </div>
      </div>

      <div class="qiqqa-selectable" style="flex:1;overflow-y:auto;padding:24px;background:var(--q-verylight);">
        <div style="max-width:880px;margin:0 auto;background:var(--q-surface);color:var(--q-text);border:1px solid var(--q-veryverydark);padding:26px 34px;box-shadow:0 3px 12px rgba(0,0,0,0.08);">
          <h1 style="margin:0 0 4px;font-size:21px;color:var(--q-link);">Qiqqa Annotation Report</h1>
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);border-bottom:2px solid var(--q-veryverydark);padding-bottom:10px;margin-bottom:20px;">
            ${generated}
            <p>${reportDocs.length ? 'Word export saves a separate text report. Use Print / Save PDF to include snapshots.' :
              'No matching papers in this library. Generate a report with different filters.'}</p>
          </div>

          ${reportDocs
            .map((d) => {
              const ex = ensureDocExtraNormalized(getExtra(d));
              // Legacy margin text mirrors visual marks. Never use it to bypass a filter
              // when this paper has structured marks but none matched.
              const documentMatch = !cfg.selectedTags.size || d.tags.some((tag) => cfg.selectedTags.has(tag));
              const notes = cfg.source?.native || ex.highlights?.length || !documentMatch
                ? [] : marginNotes[d.id] ?? [];
              const inkByPage = ex.inkStrokes ?? {};
              const inkPages = Object.keys(inkByPage)
                .map((k) => Number(k))
                .filter((pg) => (inkByPage[pg]?.length ?? 0) > 0)
                .sort((a, b) => a - b);
              const totalInkStrokes = inkPages.reduce(
                (acc, pg) => acc + (inkByPage[pg]?.length ?? 0),
                0
              );
              const visualHls = (cfg.source?.highlights.get(d) ?? []).filter(
                (h) => documentMatch || h.tags.some((tag) => cfg.selectedTags.has(tag))
              );
              const boxes = ex.boxAnnotations.filter((box) => matchesBox(box, cfg, documentMatch));

              report.blocks.push({ kind: 'heading', level: 1, text: d.title });
              line([d.year ?? 'n.d.', d.authors_display, d.venue].filter(Boolean).join(' · '));
              if (cfg.includeComments && ex.comments) line('Document review comments: ' + ex.comments);
              if (cfg.includeAbstract && d.abstract_text) line('Abstract: ' + d.abstract_text);
              if (cfg.includeBoxNotes) for (const b of boxes) {
                line('Page ' + b.page, true);
                if (b.text) line(b.text);
                if (b.tags.length) line('Tags: #' + b.tags.join(' #'));
                if (b.rating) line('Rating: ' + b.rating);
                if (b.followUpDate) line('Follow-up: ' + b.followUpDate);
                if (b.extractedText && (cfg.textOverride === 'show_all' ||
                    cfg.textOverride !== 'hide_all' && !b.suppressText)) report.blocks.push({ kind: 'quote', text: b.extractedText });
              }
              if (cfg.includeInks && totalInkStrokes) {
                line('Freehand ink annotations', true);
                for (const pg of inkPages) line(`Page ${pg} · ${inkByPage[pg].length} strokes`);
              }
              if (cfg.includeHighlights) {
                for (const hl of visualHls) {
                  line([hl.semanticLabel || 'Highlight', locationLabel(hl), ...hl.tags.map((t) => '#' + t)].join(' · '), true);
                  if (hl.cfi) line(hl.cfi);
                  if (hl.text) report.blocks.push({ kind: 'quote', text: hl.text });
                  if (hl.comment) line('Note: ' + hl.comment);
                  if (hl.libraryComment) line('Library note: ' + hl.libraryComment);
                }
                if (!visualHls.length) for (const note of notes) line(note);
              }
              if (cfg.includeBibtex) line(formatDocBibtex(d, ex));
              return html`
                <div style="margin-bottom:28px;padding-bottom:18px;border-bottom:1px solid var(--q-verydark);">
                  <!-- Qiqqa Exhibit image017 #1: Centered Silver Document Header Banner -->
                  <div style="padding:14px 18px;background:linear-gradient(180deg,var(--q-base),var(--q-verylight));border:1px solid var(--q-verydark);text-align:center;border-radius:4px;margin-bottom:12px;">
                    <h2 style="margin:0 0 4px;font-size:18px;font-weight:600;">${d.title}</h2>
                    <div style="font-size:12.5px;color:var(--q-muted);margin-bottom:8px;">
                      ${d.year ?? 'n.d.'} · ${d.authors_display} ${d.venue ? html`· <em>${d.venue}</em>` : ''}
                    </div>
                    <div style="display:inline-flex;gap:6px;flex-wrap:wrap;justify-content:center;">
                      <button class="aug-small-btn primary" data-rep-open="${d.id}" data-rep-page="1">Open</button>
                      <button class="aug-small-btn" data-rep-copy-cite="(${formatSingleAuthorShort(d.authors_display)}, ${d.year ?? 'n.d.'})">Cite (Author, Date)</button>
                      <button class="aug-small-btn" data-rep-copy-cite="${formatSingleAuthorShort(d.authors_display)} (${d.year ?? 'n.d.'})">Cite Author (Date)</button>
                    </div>
                  </div>

                  ${
                    cfg.includeComments && ex.comments
                      ? html`<div style="padding:7px 11px;background:var(--q-light);border-left:4px solid var(--q-link);margin-bottom:8px;"><strong>Document Review Comments:</strong> ${ex.comments}</div>`
                      : ''
                  }
                  ${
                    cfg.includeAbstract && d.abstract_text
                      ? html`<div style="font-size:12px;line-height:1.55;margin-bottom:10px;color:var(--q-muted);"><strong>Abstract:</strong> ${d.abstract_text}</div>`
                      : ''
                  }

                  <!-- Qiqqa Exhibit image017 #2, #3, #4: Box Annotations with Cropped Image Snapshot + Extracted Text -->
                  ${
                    cfg.includeBoxNotes && boxes.length > 0
                      ? boxes
                          .map((b) => {
                            const showImg =
                              Boolean(b.imageDataUrl) &&
                              (cfg.imageOverride === 'show_all' ||
                                (cfg.imageOverride !== 'hide_all' && !b.suppressImage));
                            const showTxt =
                              Boolean(b.extractedText) &&
                              (cfg.textOverride === 'show_all' ||
                                (cfg.textOverride !== 'hide_all' && !b.suppressText));
                            return html`
                            <div style="margin:12px 0;padding:12px 14px;border:1px solid var(--q-verydark);background:var(--q-verylight);border-radius:4px;">
                              <div style="text-align:center;padding-bottom:6px;margin-bottom:8px;border-bottom:1px solid var(--q-verydark);">
                                <span style="font-weight:700;font-size:13px;">
                                  <span style="color:${b.color};">■</span> Page ${b.page} <span style="color:${b.color};">■</span>
                                </span>
                                <div style="margin-top:4px;display:inline-flex;gap:5px;margin-left:10px;">
                                  <button class="aug-small-btn" data-rep-open="${d.id}" data-rep-page="${b.page}">Open Page ${b.page}</button>
                                </div>
                              </div>
                              ${b.text ? html`<div style="font-size:12.5px;font-weight:600;margin-bottom:6px;">${b.text}</div>` : ''}
                              ${
                                b.tags.length > 0 || b.rating || b.followUpDate
                                  ? html`<div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-link);margin-bottom:8px;">
                                      ${b.tags.length > 0 ? html`Tags: #${b.tags.join(' #')} ` : ''}
                                      ${b.rating ? html`· Rating: ${'★'.repeat(b.rating)} ` : ''}
                                      ${b.followUpDate ? html`· Follow-up: ${b.followUpDate}` : ''}
                                    </div>`
                                  : ''
                              }
                              ${
                                showImg
                                  ? html`<div style="text-align:center;margin:8px 0;"><img src="${safeUrl(b.imageDataUrl, true)}" alt="Page ${b.page} annotation snapshot" style="max-width:100%;max-height:280px;border:1px solid #94a3b8;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,0.12);" /></div>`
                                  : ''
                              }
                              ${
                                showTxt
                                  ? html`<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);padding:6px 10px;background:var(--q-surface);border-left:3px solid ${b.color};line-height:1.5;">${b.extractedText!}</div>`
                                  : ''
                              }
                            </div>`;
                          })
                          
                      : ''
                  }

                  <!-- Stylus / Freehand Ink Strokes Summary -->
                  ${
                    cfg.includeInks && totalInkStrokes > 0
                      ? html`<div style="margin-top:10px;padding:8px 12px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
                          <div style="font-weight:700;font-size:12px;margin-bottom:4px;">Freehand Ink Annotations (${totalInkStrokes} stroke${totalInkStrokes === 1 ? '' : 's'} across ${inkPages.length} page${inkPages.length === 1 ? '' : 's'}):</div>
                          <div style="display:flex;gap:6px;flex-wrap:wrap;">
                            ${inkPages
                              .map((pg) => {
                                const cnt = inkByPage[pg]?.length ?? 0;
                                return html`<button class="aug-small-btn" data-rep-open="${d.id}" data-rep-page="${pg}">Page ${pg} (${cnt} stroke${cnt === 1 ? '' : 's'})</button>`;
                              })
                              }
                          </div>
                        </div>`
                      : ''
                  }

                  <!-- 12-Colour Persistent Visual Highlights -->
                  ${
                    cfg.includeHighlights && (visualHls.length > 0 || notes.length > 0)
                      ? html`<div style="margin-top:10px;">
                          <div style="font-weight:700;font-size:12px;margin-bottom:6px;">Highlights (${visualHls.length || notes.length}):</div>
                          ${visualHls
                            .map(
                              (hl) => html`
                            <div style="padding:7px 11px;margin-bottom:6px;background:${hexToRgba(hl.color, 0.2)};border-left:5px solid ${hl.color};border-radius:3px;display:flex;justify-content:space-between;gap:10px;align-items:flex-start;">
                              <div>
                                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);">${hl.semanticLabel || 'Highlight'}${hl.tags.length > 0 ? html` · #${hl.tags.join(' #')}` : ''}${hl.nativeLocator ? ' · Saved in library' : ''}</div>
                                ${hl.cfi ? html`<small>${hl.cfi}</small>` : ''}
                                ${hl.text ? html`<div style="font-size:12.5px;white-space:pre-wrap;overflow-wrap:anywhere;">"${hl.text}"</div>` : ''}
                                ${hl.comment ? html`<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-style:italic;margin-top:3px;">Note: ${hl.comment}</div>` : ''}
                                ${hl.libraryComment ? html`<div>Library note: ${hl.libraryComment}</div>` : ''}
                              </div>
                              <button class="q-hyperlink" data-rep-open="${d.id}" data-rep-page="${hl.page}" style="flex-shrink:0;">${locationLabel(hl)}</button>
                            </div>`
                            )
                            }
                          ${
                            visualHls.length === 0
                              ? notes
                                  .map(
                                    (n) =>
                                      html`<div style="padding:5px 9px;margin-bottom:4px;background:color-mix(in srgb, #ffd700 18%, var(--q-surface));border-left:4px solid #eab308;color:var(--q-text);font-size:12px;">${n}</div>`
                                  )
                                  
                              : ''
                          }
                        </div>`
                      : ''
                  }

                  ${
                    cfg.includeBibtex
                      ? html`<pre style="margin:8px 0 0;padding:8px;background:var(--q-bibtex-ok);border:1px solid var(--q-verydark);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));white-space:pre-wrap;">${formatDocBibtex(d, ex)}</pre>`
                      : ''
                  }
                </div>`;
            })
            }
        </div>
      </div>
    </div>
  `);

  container.querySelector('#rep-print')?.addEventListener('click', () => window.print());
  const markdown = container.querySelector('#rep-md');
  markdown?.addEventListener('click', () => {
    if (!reportDocs.length) return onToast('Choose papers for the annotation report before exporting.');
    onExportMarkdown(annotationMarkdown(report), () => !markdown.isConnected || !!cfg.source?.expired());
  });
  const word = container.querySelector('#rep-word');
  word?.addEventListener('click', () => {
    if (!reportDocs.length) return onToast('Choose papers for the annotation report before exporting.');
    onExportWord(report, () => !word.isConnected || !!cfg.source?.expired());
  });
  container.querySelectorAll<HTMLButtonElement>('[data-rep-open]').forEach((btn) =>
    btn.addEventListener('click', () =>
      onOpenDocAtPage(btn.dataset.repOpen!, Number(btn.dataset.repPage) || 1)
    )
  );
  container.querySelectorAll<HTMLButtonElement>('[data-rep-copy-cite]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const cite = btn.dataset.repCopyCite!;
      void copyTextReporting(cite, `Copied ${cite} to clipboard`, onToast);
    })
  );
}

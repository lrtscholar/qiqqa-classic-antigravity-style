// Reading and comparison panes share the same source, page and evidence actions.
import { isChapterSource } from './source_metadata';
import { ORIGINAL_PDF, pdfPageWarning, pdfSourceAvailable, UNAVAILABLE_PDF } from './pdf_file_details';
import { html, type SafeHtml } from './html_util';
import { icon } from './icons';
import { docKindLabel } from './qiqqa_start_format';
import { isSampleDoc, sampleLibraryChip } from './sample_library';
import {
  annotationSources, compareTerms, paperAbstract, paperSource, savedMatrixCells, sharedPaperLabels,
  type PaperEntry, type PaperMatch, type PaperMatrixCell, type PaperSource,
} from './research_papers_core';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import type { ReportHighlight } from './reader_annotation_changes';
import type { SynthesisMatrixPersistedState } from './synthesis_matrix';

export type PaperSection = 'overview' | 'annotations' | 'matrix';
const SOURCES_PER_PAGE = 6;

interface PaperSheet {
  entry: PaperEntry;
  reasons: string[];
  annotations: PaperSource[];
  matrix: Map<string, PaperMatrixCell[]>;
}

export function inspectPaper(
  match: PaperMatch,
  extra?: DocExtraUserMeta,
  matrix?: SynthesisMatrixPersistedState,
  verified?: ReportHighlight[]
): PaperSheet {
  const doc = match.entry.doc;
  const byColumn = new Map<string, PaperMatrixCell[]>();
  for (const entry of matrix ? savedMatrixCells(doc, matrix) : []) {
    const column = byColumn.get(entry.columnId) ?? [];
    column.push(entry);
    byColumn.set(entry.columnId, column);
  }
  return {
    entry: match.entry,
    reasons: match.reasons,
    annotations: extra ? annotationSources(doc, extra, verified) : [],
    matrix: byColumn,
  };
}

interface DetailOptions {
  sheets: PaperSheet[];
  members: ReadonlySet<string>;
  canCompare: boolean;
  comparing: boolean;
  section: PaperSection;
  sourcePage: number;
  annotationStatus?: 'loading' | 'failed';
  register: (source: PaperSource) => number;
}

function paperHeading(sheet: PaperSheet, options: DetailOptions): SafeHtml {
  const { entry, reasons } = sheet;
  const { doc } = entry;
  const included = options.members.has(doc.id);
  const title = doc.title || 'Untitled paper';
  const yearVenue = [doc.year, doc.venue === 'Local Vault' ? '' : doc.venue].filter(Boolean).join(' · ');
  return html`<article class="rs-papers-heading" aria-label="${title}">
    <div class="rs-papers-meta">
      ${options.comparing && html`<strong>Paper ${options.sheets.indexOf(sheet) + 1}</strong>`}
      <span>${docKindLabel(doc.doc_kind)}</span>
      ${doc.reading_stage && html`<span>${doc.reading_stage}</span>`}
      ${doc.rating > 0 && html`<span>Rated ${doc.rating}/5</span>`}
      ${doc.is_favourite && html`<span>Favourite</span>`}
      ${doc.citekey && html`<span>@${doc.citekey}</span>`}
      ${sampleLibraryChip([doc.id])}
    </div>
    <h3>${title}</h3>
    ${doc.authors_display && html`<p>${doc.authors_display}</p>`}
    ${yearVenue && html`<p class="rs-papers-muted">${yearVenue}</p>`}
    ${!options.comparing && reasons.length > 0 && html`
      <ul class="rs-papers-links" aria-label="Why this paper matches">${reasons.map((reason) => html`<li>${reason}</li>`)}</ul>`}
    <div class="rs-papers-actions">
      <button type="button" class="rs-button is-primary" data-rp-open="${doc.id}">${icon('book')} ${doc.doc_kind === 'vanilla' ? 'Open record' : 'Open reader'}</button>
      <button type="button" class="rs-button" data-rp-member="${doc.id}" aria-pressed="${String(included)}" title="${included ? 'Remove from this project' : 'Add to this project'}">
        ${icon(included ? 'review' : 'plus')} ${included ? 'In project' : 'Add to project'}
      </button>
      ${!options.comparing && options.canCompare && html`<button type="button" class="rs-button" data-rp-compare="${doc.id}">${icon('split')} Compare</button>`}
      <button type="button" class="rs-button" data-rp-note="${doc.id}">${icon('notes')} New note</button>
      <button type="button" class="rs-button" data-rp-focus="${doc.id}" title="Set a focus goal for this paper">${icon('timer')} Focus</button>
    </div>
  </article>`;
}

function sourceCard(sheet: PaperSheet, source: PaperSource, register: DetailOptions['register'], cell?: PaperMatrixCell): SafeHtml {
  const available = pdfSourceAvailable(sheet.entry.doc, source);
  const unavailable = pdfPageWarning(sheet.entry.doc, source) ?? (!sheet.entry.doc.browserStoredPdf && sheet.entry.doc.content_blake3 &&
    (!source.pdfId || source.pdfId === ORIGINAL_PDF)
    ? 'The PDF for this older source could not be verified.'
    : sheet.entry.doc.browserStoredPdf || sheet.entry.doc.content_blake3
      ? UNAVAILABLE_PDF : 'The original PDF is unavailable. Attach the matching file to open this source.');
  const action = !available || cell?.unsupported || source.nativeDraft ? undefined : register(source);
  const unit = isChapterSource(sheet.entry.doc) ? 'chapter' : 'p.';
  return html`<article class="rs-papers-source">
    <div class="rs-papers-source-label">
      <strong>${source.kind}</strong>
      ${cell?.sourceKind && html`<span>${cell.sourceKind}</span>`}
    </div>
    <div data-rp-origin="${cell ? 'answer' : 'source'}">
      <p class="rs-papers-passage">${source.text}</p>
      ${source.nativeDraft && html`<p class="rs-papers-muted">Library save unconfirmed. Open this file in the desktop Reader to check the highlight before capturing it.</p>`}
      ${!available && html`<p class="rs-papers-muted">${source.pdfName && html`${source.pdfName} · `}${source.page && html`${unit} ${source.page} · `}${unavailable}</p>`}
      ${cell?.unsupported && html`<p class="rs-papers-muted">The model could not match a quote. Check this answer in the matrix before using it.</p>`}
      <div class="rs-papers-actions">
        ${available && source.page && html`<button type="button" class="rs-button" data-rp-open="${source.docId}" data-rp-page="${source.page}" data-rp-file="${source.pdfId}">${sheet.entry.doc.doc_kind === 'vanilla' ? 'Open record' : 'Open'} ${unit} ${source.page}</button>`}
        ${action !== undefined && html`
          <button type="button" class="rs-button" data-rp-capture="${action}"
            title="Capture this text or the passage selected in it">${icon('quote', 15)} ${cell?.quote ? 'Capture answer' : 'Capture'}</button>`}
      </div>
    </div>
    ${cell?.quote && html`
      <details data-rp-origin="saved">
        <summary>Saved source text</summary>
        <p class="rs-papers-passage">${cell.quote.text}</p>
        ${available && html`<div class="rs-papers-actions">
          <button type="button" class="rs-button" data-rp-capture="${register(cell.quote)}"
            title="Capture this saved text or the passage selected in it">${icon('quote', 15)} Capture saved text</button>
        </div>`}
      </details>`}
  </article>`;
}

function overview(sheet: PaperSheet, register: DetailOptions['register']): SafeHtml {
  const { doc, tags } = sheet.entry;
  const abstract = paperAbstract(doc);
  return html`<div class="rs-papers-overview">
    ${abstract
      ? sourceCard(sheet, paperSource(doc, abstract, isSampleDoc(doc.id) ? 'Summary' : 'Abstract'), register)
      : html`<p class="rs-papers-empty">No abstract saved for this paper.</p>`}
    ${tags.length > 0 && html`<div class="rs-papers-tags"><strong>Tags</strong><span>${tags.join(' · ')}</span></div>`}
    ${doc.doi && html`<div class="rs-papers-tags"><strong>DOI</strong><span>${doc.doi}</span></div>`}
  </div>`;
}

function comparisonTerms(first: PaperSheet, second: PaperSheet): SafeHtml {
  const { shared, firstOnly, secondOnly } = compareTerms(first.entry, second.entry);
  const { tags, names } = sharedPaperLabels(first.entry, second.entry);
  const list = (items: string[]) => items.length ? items.join(', ') : 'None';
  return html`<section class="rs-papers-connections" aria-label="Paper connections">
    ${names.length > 0 && html`<p><strong>Shared author names</strong> · ${list(names)}</p>`}
    ${tags.length > 0 && html`<p><strong>Shared tags</strong> · ${list(tags)}</p>`}
    <strong>Shared terms in titles and tags</strong>
    <p>${list(shared)}</p>
    <div class="rs-papers-pair">
      <div><strong>Paper 1 only</strong><p>${list(firstOnly)}</p></div>
      <div><strong>Paper 2 only</strong><p>${list(secondOnly)}</p></div>
    </div>
  </section>`;
}

/** Keep source identity visible when the grid stacks or the title has scrolled away. */
function sourceColumn(options: DetailOptions, sheet: PaperSheet, body: SafeHtml): SafeHtml {
  if (options.sheets.length < 2) return body;
  const doc = sheet.entry.doc;
  const title = doc.title || 'Untitled paper';
  const position = options.sheets.indexOf(sheet) + 1;
  const key = doc.citekey ? `@${doc.citekey}` : title;
  return html`<div role="group" aria-label="Paper ${position}, ${title}">
    <strong class="rs-papers-source-paper" title="${key} · ${title}">Paper ${position} · ${key}</strong>
    ${body}
  </div>`;
}

function sourcePager(page: number, total: number, unit: string): SafeHtml {
  if (total <= SOURCES_PER_PAGE) return html``;
  return html`<div class="rs-papers-pager">
    <span>${page * SOURCES_PER_PAGE + 1}–${Math.min(total, (page + 1) * SOURCES_PER_PAGE)} of ${total} ${unit}</span>
    <button type="button" class="rs-button" data-rp-source-step="-1" data-rp-to="${page - 1}" aria-label="Previous ${unit}" ${page === 0 && html`disabled`}>${icon('arrow_left')}</button>
    <button type="button" class="rs-button" data-rp-source-step="1" data-rp-to="${page + 1}" aria-label="Next ${unit}" ${(page + 1) * SOURCES_PER_PAGE >= total && html`disabled`}>${icon('arrow_right')}</button>
  </div>`;
}

function annotations(options: DetailOptions): SafeHtml {
  if (options.annotationStatus === 'loading') return html`<p role="status">Loading saved annotations…</p>`;
  const count = Math.max(...options.sheets.map((s) => s.annotations.length));
  const page = Math.max(0, Math.min(options.sourcePage, Math.ceil(count / SOURCES_PER_PAGE) - 1));
  const start = page * SOURCES_PER_PAGE;
  return html`
    ${options.annotationStatus === 'failed' && html`<div role="alert">
      Could not verify the saved annotations. Your local drafts are unchanged.
      <button type="button" class="rs-button" data-rp-retry>Retry loading annotations</button>
    </div>`}
    ${sourcePager(page, count, options.sheets.length > 1 ? 'annotation rows' : 'annotations')}
    <div class="rs-papers-pair">
      ${options.sheets.map((sheet) => sourceColumn(options, sheet, html`<div>
        ${sheet.annotations.length > start
          ? sheet.annotations.slice(start, start + SOURCES_PER_PAGE).map((source) => sourceCard(sheet, source, options.register))
          : !options.annotationStatus && html`<p class="rs-papers-empty">${sheet.annotations.length ? 'No more annotations.' : 'No notes or highlights saved for this paper.'}</p>`}
      </div>`))}
    </div>`;
}

function matrixCells(options: DetailOptions): SafeHtml {
  const columns = [...new Map(options.sheets.flatMap((s) => [...s.matrix])).values()].map(([first]) => first);
  const page = Math.max(0, Math.min(options.sourcePage, Math.ceil(columns.length / SOURCES_PER_PAGE) - 1));
  const start = page * SOURCES_PER_PAGE;
  return html`
    <div class="rs-papers-matrix-head">
      <button type="button" class="rs-button" data-rp-matrix>${icon('matrix')} Open synthesis matrix</button>
      ${sourcePager(page, columns.length, 'matrix columns')}
    </div>
    ${columns.length === 0 && html`<p class="rs-papers-empty">Open the matrix to extract and check findings from these papers.</p>`}
    ${columns.slice(start, start + SOURCES_PER_PAGE).map(({ columnId, label }) => html`
      <h4 class="rs-papers-col-label">${label}</h4>
      <div class="rs-papers-pair">
        ${options.sheets.map((sheet) => {
          const entries = sheet.matrix.get(columnId);
          return sourceColumn(options, sheet, entries
            ? html`<div>${entries.map((cell) => sourceCard(sheet, cell.source, options.register, cell))}</div>`
            : html`<p class="rs-papers-empty">No saved value for this paper.</p>`);
        })}
      </div>`)}
  `;
}

export function paperDetailHtml(options: DetailOptions): SafeHtml {
  const { sheets, section, comparing } = options;
  if (!sheets.length) return html``;
  const tabs: [PaperSection, string][] = [
    ['overview', 'Overview'],
    ['annotations', 'Annotations'],
    ['matrix', 'Matrix'],
  ];
  return html`<div class="rs-papers-sheet">
    <button type="button" class="rs-button rs-papers-back" data-rp-back>${icon('arrow_left')} Back to list</button>
    <div class="rs-papers-pair">
      ${sheets.map((sheet) => paperHeading(sheet, options))}
      ${comparing && sheets.length === 1 && html`<p class="rs-papers-pick">Select another paper in the list to compare these sources.</p>`}
    </div>
    ${sheets.length === 2 && comparisonTerms(sheets[0], sheets[1])}
    <div class="rs-papers-tabs" role="group" aria-label="Paper details">
      ${tabs.map(([id, label]) => html`
        <button type="button" class="rs-button" data-rp-section="${id}" aria-pressed="${String(section === id)}">${label}</button>`)}
      <span class="rs-papers-muted">Select text to capture a shorter passage.</span>
    </div>
    ${section === 'overview' && html`<div class="rs-papers-pair">${sheets.map((s) => sourceColumn(options, s, overview(s, options.register)))}</div>`}
    ${section === 'annotations' && annotations(options)}
    ${section === 'matrix' && matrixCells(options)}
  </div>`;
}

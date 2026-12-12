// MultipleDocumentsSelectedPanel (batch edits) and the LibraryCatalogPopup document context menu.

import { type DocRecord } from './bridge';
import { escapeHtml } from './html_util';
import { openPopupMenuAt, QIQQA_READING_STAGES, type PopupMenuEntry } from './qiqqa_widgets_core';

// ============================================================================
// MultipleDocumentsSelectedPanel (1-for-1 when 2+ docs checked in Library)
// ============================================================================

export function renderMultipleDocumentsSelectedPanel(
  host: HTMLElement,
  docs: DocRecord[],
  onBatchMutate: (mutator: (d: DocRecord) => string[] | void, summary: string) => void
) {
  host.innerHTML = `
    <div class="doc-meta-panel">
      <div class="infobar-scroll" style="padding:8px;">
        <div style="padding:8px;background:var(--q-light);border:1px solid var(--q-veryverydark);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.45;">
          You have selected <strong>${docs.length}</strong> documents. Running tools from the toolbar (Annotation Reports, Exports, Brainstorm) will apply to these selected documents.<br/>
          <span style="color:var(--q-muted);">Press <code>Ctrl+A</code> in the catalog to select all filtered documents.</span>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Tags - Add Multiple</span></div>
          <div class="infobar-body">
            <input id="mds-tags-add" aria-label="Tags to add to the selected papers" placeholder="Semicolon-separated tags (e.g. review;ch1)" style="width:100%;padding:3px 5px;border:1px solid var(--q-veryverydark);margin-bottom:5px;" />
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <button class="aug-small-btn" id="mds-tags-add-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-tags-add-apply">Apply</button>
            </div>
          </div>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Tags - Remove Multiple</span></div>
          <div class="infobar-body">
            <input id="mds-tags-rm" aria-label="Tags to remove from the selected papers" placeholder="Tags to remove (e.g. unread;draft)" style="width:100%;padding:3px 5px;border:1px solid var(--q-veryverydark);margin-bottom:5px;" />
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">
              <button class="aug-small-btn" id="mds-tags-rm-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-tags-rm-apply">Apply</button>
            </div>
          </div>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Review - Edit Multiple</span></div>
          <div class="infobar-body">
            <div class="bibtex-grid-row">
              <label>Stage</label>
              <select id="mds-stage">
                <option value="__keep__">(no change)</option>
                ${QIQQA_READING_STAGES.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('')}
              </select>
            </div>
            <div class="bibtex-grid-row">
              <label>Rating</label>
              <select id="mds-rating">
                <option value="-1">(no change)</option>
                ${[0, 1, 2, 3, 4, 5].map((r) => `<option value="${r}">${r === 0 ? 'Unrated' : `${r} stars`}</option>`).join('')}
              </select>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:5px;">
              <button class="aug-small-btn" id="mds-rev-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-rev-apply">Apply</button>
            </div>
          </div>
        </div>

        <div class="infobar-item">
          <div class="infobar-header"><span>Reference Details - Edit Multiple</span></div>
          <div class="infobar-body">
            <div class="bibtex-grid-row">
              <label>Publication</label>
              <input id="mds-venue" aria-label="Publication for the selected papers" placeholder="(optional venue override)" />
            </div>
            <div class="bibtex-grid-row">
              <label>Year</label>
              <input id="mds-year" aria-label="Year for the selected papers" placeholder="(optional year override)" />
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:5px;">
              <button class="aug-small-btn" id="mds-bib-reset">Reset</button>
              <button class="aug-small-btn primary" id="mds-bib-apply">Apply</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  host.querySelector('#mds-tags-add-reset')?.addEventListener('click', () => {
    (host.querySelector('#mds-tags-add') as HTMLInputElement).value = '';
  });
  host.querySelector('#mds-tags-add-apply')?.addEventListener('click', () => {
    const raw = (host.querySelector('#mds-tags-add') as HTMLInputElement).value;
    const tags = raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    if (tags.length === 0) return;
    onBatchMutate((d) => {
      for (const t of tags) if (!d.tags.includes(t)) d.tags.push(t);
      return tags;
    }, `Added ${tags.length} tag(s) to ${docs.length} documents`);
  });

  host.querySelector('#mds-tags-rm-reset')?.addEventListener('click', () => {
    (host.querySelector('#mds-tags-rm') as HTMLInputElement).value = '';
  });
  host.querySelector('#mds-tags-rm-apply')?.addEventListener('click', () => {
    const raw = (host.querySelector('#mds-tags-rm') as HTMLInputElement).value;
    const rm = new Set(raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean));
    if (rm.size === 0) return;
    onBatchMutate((d) => {
      d.tags = d.tags.filter((t) => !rm.has(t));
    }, `Removed tag(s) from ${docs.length} documents`);
  });

  host.querySelector('#mds-rev-apply')?.addEventListener('click', () => {
    const st = (host.querySelector('#mds-stage') as HTMLSelectElement).value;
    const rt = Number((host.querySelector('#mds-rating') as HTMLSelectElement).value);
    onBatchMutate((d) => {
      if (st !== '__keep__') d.reading_stage = st;
      if (rt >= 0) d.rating = rt;
    }, `Updated review metadata across ${docs.length} documents`);
  });

  host.querySelector('#mds-bib-apply')?.addEventListener('click', () => {
    const venue = (host.querySelector('#mds-venue') as HTMLInputElement).value.trim();
    const yr = Number((host.querySelector('#mds-year') as HTMLInputElement).value.trim());
    onBatchMutate((d) => {
      if (venue) d.venue = venue;
      if (yr > 0) d.year = yr;
    }, `Updated BibTeX fields across ${docs.length} documents`);
  });
}

// ============================================================================
// LibraryCatalogPopup (Right-Click Document Context Menu — 1-for-1!)
// ============================================================================

export interface CatalogContextActions {
  onOpen: (doc: DocRecord) => void;
  onOpenInAnotherTab: (doc: DocRecord) => void;
  onOpenSplitRight: (doc: DocRecord) => void;
  onOpenFloating: (doc: DocRecord) => void;
  onViewAnnotations: (doc: DocRecord) => void;
  onExploreBrainstorm: (doc: DocRecord) => void;
  onExploreExpedition: (doc: DocRecord) => void;
  onExplorePivot: (doc: DocRecord) => void;
  onCiteWordParen: (doc: DocRecord) => void;
  onCiteWordAuthorYear: (doc: DocRecord) => void;
  onCopySnippet: (doc: DocRecord) => void;
  onCopyBibtexKey: (doc: DocRecord) => void;
  onCopyQiqqaUri: (doc: DocRecord) => void;
  onReindexOcr: (doc: DocRecord) => void;
  onCreateFsrsCard: (doc: DocRecord) => void;
  onDelete: (doc: DocRecord) => void;
}

export function openLibraryCatalogContextMenu(
  x: number,
  y: number,
  doc: DocRecord,
  act: CatalogContextActions,
  organise: PopupMenuEntry[] = []
) {
  openPopupMenuAt(x, y, [
    { kind: 'header', label: 'Open' },
    { label: 'Open', iconName: 'pdf', onClick: () => act.onOpen(doc) },
    { label: 'Open in another tab (Clone)', iconName: 'copy', onClick: () => act.onOpenInAnotherTab(doc) },
    { label: 'Open in right-hand split group', iconName: 'dock_right', onClick: () => act.onOpenSplitRight(doc) },
    { label: 'Open in floating monitor window', iconName: 'dock_float', onClick: () => act.onOpenFloating(doc) },
    { kind: 'separator' },
    { kind: 'header', label: 'Explore' },
    { label: 'View all annotations', iconName: 'report', onClick: () => act.onViewAnnotations(doc) },
    { label: 'Explore in Brainstorm', iconName: 'brainstorm', onClick: () => act.onExploreBrainstorm(doc) },
    { label: 'Explore in Expedition', iconName: 'expedition', onClick: () => act.onExploreExpedition(doc) },
    { label: 'Explore in Pivot', iconName: 'pivot', onClick: () => act.onExplorePivot(doc) },
    { kind: 'separator' },
    { kind: 'header', label: 'Cite (InCite)' },
    { label: 'Cite in Word - (Author, Year)', iconName: 'quote', onClick: () => act.onCiteWordParen(doc) },
    { label: 'Cite in Word - Author (Year)', iconName: 'quote', onClick: () => act.onCiteWordAuthorYear(doc) },
    { label: 'Cite using a snippet on clipboard', iconName: 'copy', onClick: () => act.onCopySnippet(doc) },
    { label: `Copy BibTeX key (\\cite{${doc.citekey}})`, iconName: 'copy', onClick: () => act.onCopyBibtexKey(doc) },
    { label: 'Copy Qiqqa URI to clipboard', iconName: 'globe', onClick: () => act.onCopyQiqqaUri(doc) },
    { kind: 'separator' },
    { kind: 'header', label: 'OCR, Recall & Edit' },
    { label: 'Reindex & Force OCR (English)', iconName: 'search', onClick: () => act.onReindexOcr(doc) },
    { label: 'Create FSRS Flashcard from paper', iconName: 'cards', onClick: () => act.onCreateFsrsCard(doc) },
    ...(organise.length ? [{ kind: 'separator' as const }, { kind: 'header' as const, label: 'Organise' }, ...organise] : []),
    { label: 'Move to trash', iconName: 'trash', onClick: () => act.onDelete(doc) },
  ]);
}

// Shared DocumentMetadataControlsPanel: Properties (grid/raw BibTeX), Annotations and live PDF preview.

import { type DocRecord } from './bridge';
import { html, setHtml } from './html_util';
import { copyTextReporting } from './copy_text';
import { renderDmPanelHtml } from './qiqqa_doc_metadata_html';
import { wireDmPreviewTab } from './qiqqa_doc_metadata_preview';
import { type DocExtraUserMeta, applyItemTypeEdit, ensureDocExtraNormalized, formatDocBibtex } from './qiqqa_doc_extra';
import type { PdfHighlightItem } from './qiqqa_doc_extra';
import { readLocal, saveLocal } from './local_store';
import { openWebSearch, recordSearchQuery } from './web_search_links';
import { markRawBibtexEdit } from './native_document_writes';
import { type DocExtraStore, readingNoteConflict } from './doc_extra_store';

let notes: { store: DocExtraStore; save: () => void } | undefined;

/** The shared panel has no shell imports. Both the desktop and browser bind the
 * catalog's own store, including its existing locked save path. */
export function bindReadingNotes(store: DocExtraStore, save: () => void) {
  notes = { store, save };
}

export interface DocumentMetadataPanelState {
  activeTab: 'properties' | 'annotations' | 'preview';
  bibtexRawMode: boolean;
  collapsedPassword: boolean;
  previewPage: number;
  previewCols?: 1 | 2 | 4;
  previewFilterAnnotated?: boolean;
  abstractExpanded?: boolean;
}

export interface DocumentMetadataPanelCallbacks {
  getExtra: (doc: DocRecord) => DocExtraUserMeta;
  marginNotes: Record<string, string[]>;
  onMutateDoc: (doc: DocRecord, addTags?: string[]) => void;
  onOpenSniffer: (doc: DocRecord) => void;
  onAutoFindBibtex: (doc: DocRecord) => void;
  onOpenAnnotationReport: (doc: DocRecord) => void;
  onAttachFileToVanilla?: (doc: DocRecord) => void;
  onOpenDocAtPage?: (docId: string, page: number) => void;
  onSelectPreviewPage?: (page: number) => void;
  onToast: (msg: string) => void;
  visibleTabs?: ('properties' | 'annotations' | 'preview')[];
}

const PREVIEW_COLS_STORAGE_KEY = 'folio_dm_preview_cols_v1';

function loadSavedPreviewCols(): 1 | 2 | 4 {
  // A view preference: anything other than 1, 2 or 4 just means the default single column.
  const v = Number(readLocal(PREVIEW_COLS_STORAGE_KEY));
  return v === 1 || v === 2 || v === 4 ? v : 1;
}

function savePreviewCols(cols: 1 | 2 | 4) {
  saveLocal(PREVIEW_COLS_STORAGE_KEY, String(cols), 'the preview column setting');
}

/** Values computed once per render of renderDocumentMetadataControlsPanel and shared by its parts. */
export interface DmPanelCtx {
  host: HTMLElement & { __dmPrevCleanup?: () => void; __dmPrevToken?: number };
  doc: DocRecord;
  pState: DocumentMetadataPanelState;
  cb: DocumentMetadataPanelCallbacks;
  hostWithCleanup: HTMLElement & { __dmPrevCleanup?: () => void; __dmPrevToken?: number };
  renderToken: number;
  previewCols: 1 | 2 | 4;
  extra: DocExtraUserMeta;
  rawBib: string;
  hasBib: boolean;
  parseErr: boolean;
  rawDocNotes: string[];
  docHighlights: PdfHighlightItem[];
  docNotes: string[];
  totalAnnCount: number;
  annotatedPageSet: Set<number>;
  estTotalPages: number;
  allowedTabs: ('properties' | 'annotations' | 'preview')[];
  tabLabels: Record<'properties' | 'annotations' | 'preview', string>;
  rerender: () => void;
}

export function renderDocumentMetadataControlsPanel(
  host: HTMLElement,
  doc: DocRecord | null,
  pState: DocumentMetadataPanelState,
  cb: DocumentMetadataPanelCallbacks
) {
  const hostWithCleanup = host as HTMLElement & {
    __dmPrevCleanup?: () => void;
    __dmPrevToken?: number;
  };
  hostWithCleanup.__dmPrevCleanup?.();
  hostWithCleanup.__dmPrevCleanup = undefined;
  const renderToken = (hostWithCleanup.__dmPrevToken ?? 0) + 1;
  hostWithCleanup.__dmPrevToken = renderToken;

  if (!doc) {
    setHtml(host, html`
      <div class="is-f5a67e5 doc-meta-panel">
        No document(s) selected. Click any row in the Library to inspect its Properties, Annotations, and Live Multi-Page Preview.
      </div>
    `);
    return;
  }

  if (!pState.previewCols) {
    pState.previewCols = loadSavedPreviewCols();
  }
  const previewCols: 1 | 2 | 4 = pState.previewCols;

  const extra = ensureDocExtraNormalized(cb.getExtra(doc));
  const rawBib = formatDocBibtex(doc, extra);
  const hasBib = Boolean(doc.citekey && doc.authors_display && doc.year);
  const parseErr =
    rawBib.trim().length > 0 && (!rawBib.includes('@') || !rawBib.includes('{') || !rawBib.includes('}'));
  const rawDocNotes = cb.marginNotes[doc.id] ?? [];
  const docHighlights = extra.highlights ?? [];
  const docNotes = rawDocNotes.filter(
    (n) => !docHighlights.some((hl) => hl.text && n.includes(hl.text.slice(0, 28)))
  );
  const totalAnnCount = docHighlights.length + extra.boxAnnotations.length + docNotes.length;

  const annotatedPageSet = new Set<number>();
  for (const h of docHighlights) if (h.page >= 1) annotatedPageSet.add(h.page);
  for (const b of extra.boxAnnotations) if (b.page >= 1) annotatedPageSet.add(b.page);
  for (const [pk, strokes] of Object.entries(extra.inkStrokes ?? {})) {
    if (strokes && strokes.length > 0 && Number(pk) >= 1) annotatedPageSet.add(Number(pk));
  }
  const estTotalPages = Math.max(1, doc.page_or_spine_cnt || 1);

  const allowedTabs: ('properties' | 'annotations' | 'preview')[] =
    cb.visibleTabs && cb.visibleTabs.length > 0
      ? cb.visibleTabs
      : ['properties', 'annotations', 'preview'];
  if (!allowedTabs.includes(pState.activeTab)) {
    pState.activeTab = allowedTabs[0];
  }
  const tabLabels: Record<'properties' | 'annotations' | 'preview', string> = {
    properties: 'Properties',
    annotations: 'Annotations',
    preview: 'Preview',
  };

  const rerender = () => renderDocumentMetadataControlsPanel(host, doc, pState, cb);

  const dc: DmPanelCtx = {
    host: hostWithCleanup,
    doc,
    pState,
    cb,
    hostWithCleanup,
    renderToken,
    previewCols,
    extra,
    rawBib,
    hasBib,
    parseErr,
    rawDocNotes,
    docHighlights,
    docNotes,
    totalAnnCount,
    annotatedPageSet,
    estTotalPages,
    allowedTabs,
    tabLabels,
    rerender,
  };

  host.innerHTML = renderDmPanelHtml(dc);

  host.querySelectorAll<HTMLButtonElement>('[data-dm-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      pState.activeTab = b.dataset.dmTab as DocumentMetadataPanelState['activeTab'];
      rerender();
    })
  );

  // Properties bindings (preserve Tab/focus target if cb.onMutateDoc triggers a workspace rerender!)
  const bindChange = (sel: string, fn: (val: string) => void) => {
    const el = host.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(sel);
    el?.addEventListener('change', () => {
      const nextFocusedId = document.activeElement?.id || '';
      fn(el.value);
      if (nextFocusedId) {
        window.requestAnimationFrame(() => {
          document.getElementById(nextFocusedId)?.focus();
        });
      }
    });
  };
  bindChange('#dm-title', (v) => {
    doc.title = v.trim() || doc.title;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-authors', (v) => {
    doc.authors_display = v.trim();
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-year', (v) => {
    doc.year = Number(v) || null;
    cb.onMutateDoc(doc);
  });

  host.querySelector('#dm-attach-vanilla')?.addEventListener('click', () => cb.onAttachFileToVanilla?.(doc));
  host.querySelector('#dm-bib-find')?.addEventListener('click', () => cb.onAutoFindBibtex(doc));
  host.querySelector('#dm-bib-sniffer')?.addEventListener('click', () => cb.onOpenSniffer(doc));
  host.querySelector('#dm-bib-scholar')?.addEventListener('click', () => {
    if (!openWebSearch('scholar', recordSearchQuery(doc.title, doc.authors_display))) cb.onToast('This record has no title to search for.');
  });
  host.querySelector('#dm-bib-summary')?.addEventListener('click', () => {
    extra.rawBibtexOverride = undefined;
    if (!doc.citekey) {
      const surname = (doc.authors_display.split(/[,; ]/)[0] || 'author').toLowerCase().replace(/[^a-z0-9]/g, '');
      doc.citekey = `${surname}${doc.year || 'nd'}`;
    }
    cb.onMutateDoc(doc);
    cb.onToast(`Generated @${extra.bibType || 'article'}{${doc.citekey}} from Reference Summary`);
    rerender();
  });

  const applyRawBibtexToDoc = (v: string) => {
    extra.rawBibtexOverride = v;
    const hdrMatch = v.match(/@(\w+)\s*\{\s*([^,\s]+)/);
    if (hdrMatch) {
      extra.bibType = hdrMatch[1].toLowerCase();
      doc.citekey = hdrMatch[2];
    }
    const readField = (field: string): string | null => {
      const rx = new RegExp(`\\b${field}\\s*=\\s*(?:\\{([^}]*)\\}|"([^"]*)")`, 'i');
      const m = v.match(rx);
      return m ? (m[1] ?? m[2] ?? '').trim() : null;
    };
    const t = readField('title');
    if (t) doc.title = t.replace(/[{}]/g, '');
    const a = readField('author');
    if (a) doc.authors_display = a;
    const y = readField('year');
    if (y && /^\d{4}$/.test(y)) doc.year = Number(y);
    const ven = readField('journal') ?? readField('booktitle');
    if (ven !== null) doc.venue = ven;
    const vol = readField('volume');
    if (vol !== null) extra.volume = vol;
    const num = readField('number');
    if (num !== null) extra.number = num;
    const pgs = readField('pages');
    if (pgs !== null) extra.pages = pgs;
    const pub = readField('publisher');
    if (pub !== null) extra.publisher = pub;
    const d = readField('doi');
    if (d !== null) doc.doi = d || null;
  };

  bindChange('#dm-bib-raw', (v) => {
    applyRawBibtexToDoc(v);
    markRawBibtexEdit(doc);
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-type', (v) => {
    applyItemTypeEdit(doc, extra, v, (d) => cb.onMutateDoc(d));
    rerender();
  });
  bindChange('#dm-bib-key', (v) => {
    doc.citekey = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-title', (v) => {
    doc.title = v.trim() || doc.title;
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-author', (v) => {
    doc.authors_display = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-year', (v) => {
    doc.year = Number(v) || null;
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-venue', (v) => {
    doc.venue = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-vol', (v) => {
    extra.volume = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-num', (v) => {
    extra.number = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-pages', (v) => {
    extra.pages = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-pub', (v) => {
    extra.publisher = v.trim();
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-bib-f-doi', (v) => {
    doc.doi = v.trim() || null;
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
  });

  // Custom BibTeX field bindings
  host.querySelector('#dm-bib-add-custom')?.addEventListener('click', () => {
    extra.customBibFields = extra.customBibFields ?? [];
    extra.customBibFields.push({ key: 'notes', value: '' });
    extra.rawBibtexOverride = undefined;
    cb.onMutateDoc(doc);
    rerender();
  });
  host.querySelectorAll<HTMLInputElement>('[data-dm-cf-key]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.dmCfKey);
      if (extra.customBibFields?.[idx]) {
        extra.customBibFields[idx].key = inp.value.trim();
        extra.rawBibtexOverride = undefined;
        cb.onMutateDoc(doc);
      }
    })
  );
  host.querySelectorAll<HTMLInputElement>('[data-dm-cf-val]').forEach((inp) =>
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.dmCfVal);
      if (extra.customBibFields?.[idx]) {
        extra.customBibFields[idx].value = inp.value.trim();
        extra.rawBibtexOverride = undefined;
        cb.onMutateDoc(doc);
      }
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-dm-cf-del]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.dmCfDel);
      extra.customBibFields = (extra.customBibFields ?? []).filter((_, i) => i !== idx);
      extra.rawBibtexOverride = undefined;
      cb.onMutateDoc(doc);
      rerender();
    })
  );

  const swapBibMode = () => {
    pState.bibtexRawMode = !pState.bibtexRawMode;
    rerender();
  };
  host.querySelector('#dm-bib-toggle')?.addEventListener('click', swapBibMode);
  host.querySelector('#dm-bib-inline-swap')?.addEventListener('click', swapBibMode);
  host.querySelector('#dm-bib-copy')?.addEventListener('click', () => {
    void copyTextReporting(formatDocBibtex(doc, extra), `Copied BibTeX for @${doc.citekey}`, cb.onToast);
  });
  host.querySelector('#dm-bib-clear')?.addEventListener('click', () => {
    extra.rawBibtexOverride = '';
    cb.onToast('Cleared BibTeX entry (click Summary or Sniffer to restore)');
    rerender();
  });
  host.querySelector('#dm-bib-err')?.addEventListener('click', () => {
    cb.onToast(parseErr ? 'BibTeX warning: unbalanced braces or missing @type{key}' : 'BibTeX syntax OK — 0 parse errors');
  });
  host.querySelector('#dm-bib-popup')?.addEventListener('click', () => {
    document.getElementById('qiqqa-bib-popup-modal')?.remove();
    const m = document.createElement('div');
    m.id = 'qiqqa-bib-popup-modal';
    m.className = 'qiqqa-modal-backdrop';
    setHtml(m, html`
      <div class="is-deadffb qiqqa-modal-window">
        <div class="qiqqa-modal-titlebar">
          <span>BibTeX Source Editor — @${doc.citekey || 'paper'}</span>
          <button class="dtl-tab-close" id="qbpm-close" aria-label="Close metadata panel" title="Close metadata panel">✕</button>
        </div>
        <div class="is-6089cb7">
          <textarea id="qbpm-ta" class="is-6cc0df1">${formatDocBibtex(doc, extra)}</textarea>
          <div class="is-75b38d4">
            <button class="aug-small-btn" id="qbpm-cancel">Cancel</button>
            <button class="aug-small-btn primary" id="qbpm-save">Apply BibTeX</button>
          </div>
        </div>
      </div>
    `);
    document.body.appendChild(m);
    const closeM = () => {
      window.removeEventListener('keydown', onEscM, true);
      m.remove();
    };
    const onEscM = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        closeM();
      }
    };
    window.addEventListener('keydown', onEscM, true);
    m.querySelector('#qbpm-close')?.addEventListener('click', closeM);
    m.querySelector('#qbpm-cancel')?.addEventListener('click', closeM);
    m.addEventListener('click', (ev) => {
      if (ev.target === m) closeM();
    });
    m.querySelector('#qbpm-save')?.addEventListener('click', () => {
      const nextBib = (m.querySelector('#qbpm-ta') as HTMLTextAreaElement).value;
      applyRawBibtexToDoc(nextBib);
      cb.onMutateDoc(doc);
      closeM();
      rerender();
    });
    (m.querySelector('#qbpm-ta') as HTMLTextAreaElement | null)?.focus();
  });
  host.querySelector('#dm-pwd-hdr')?.addEventListener('click', () => {
    pState.collapsedPassword = !pState.collapsedPassword;
    rerender();
  });
  host.querySelector('#dm-pwd-set')?.addEventListener('click', () => {
    const pw = (host.querySelector('#dm-pwd-in') as HTMLInputElement | null)?.value || '';
    extra.pdfPassword = pw;
    cb.onMutateDoc(doc);
    cb.onToast('Saved encrypted PDF password to local vault keyring');
  });
  host.querySelector('#dm-pwd-clr')?.addEventListener('click', () => {
    extra.pdfPassword = undefined;
    cb.onMutateDoc(doc);
    cb.onToast('Cleared stored PDF password');
  });

  // Annotations tab bindings
  bindChange('#dm-rev-stage', (v) => {
    doc.reading_stage = v;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-rev-rating', (v) => {
    doc.rating = Number(v) || 0;
    cb.onMutateDoc(doc);
  });
  host.querySelector<HTMLInputElement>('#dm-rev-fav')?.addEventListener('change', (e) => {
    doc.is_favourite = (e.target as HTMLInputElement).checked;
    cb.onMutateDoc(doc);
  });
  bindChange('#dm-rev-col', (v) => {
    extra.colour = v;
    cb.onMutateDoc(doc);
  });
  host.querySelector('#dm-rev-col-clr')?.addEventListener('click', () => {
    extra.colour = '';
    cb.onMutateDoc(doc);
    rerender();
  });

  const addTagNow = () => {
    const inp = host.querySelector<HTMLInputElement>('#dm-tag-input');
    const val = inp?.value.trim();
    if (!val) return;
    if (!doc.tags.includes(val)) doc.tags.push(val);
    cb.onMutateDoc(doc, [val]);
    rerender();
    window.requestAnimationFrame(() => {
      document.getElementById('dm-tag-input')?.focus();
    });
  };
  host.querySelector('#dm-tag-add')?.addEventListener('click', addTagNow);
  host.querySelector<HTMLInputElement>('#dm-tag-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTagNow();
    }
  });
  host.querySelectorAll<HTMLButtonElement>('[data-rm-tag]').forEach((b) =>
    b.addEventListener('click', () => {
      doc.tags = doc.tags.filter((t) => t !== b.dataset.rmTag);
      cb.onMutateDoc(doc);
      rerender();
    })
  );
  const comments = host.querySelector<HTMLTextAreaElement>('#dm-comments');
  const conflict = readingNoteConflict(extra);
  if (comments) {
    comments.dataset.catalogDoc = doc.id;
    // HTML parsers strip the first newline inside a textarea. Restore it on redraw.
    comments.value = extra.comments ?? '';
    let watching: MutationObserver | undefined;
    const edit = (phase: 'typing' | 'submitted') => {
      if (notes?.store.records[doc.id] === extra) notes.store.editNote(doc.id, comments.value, phase);
      else extra.comments = comments.value;
    };
    const submit = () => {
      if (!watching) return;
      watching.disconnect();
      watching = undefined;
      // A replacement editor may already be showing a newer revision of this note.
      if (comments.value !== extra.comments) return;
      edit('submitted');
      if (notes?.store.records[doc.id] === extra) notes.save();
      else cb.onMutateDoc(doc);
    };
    comments.addEventListener('input', () => {
      edit('typing');
      if (watching) return;
      // Replacing a panel or switching documents can remove the focused control
      // without either change or blur. Save only this editor's original record.
      watching = new MutationObserver(() => { if (!comments.isConnected) submit(); });
      watching.observe(document.body, { childList: true, subtree: true });
    });
    comments.addEventListener('change', submit);
    comments.addEventListener('blur', submit);
  }
  if (comments && conflict) {
    const warning = document.createElement('div');
    setHtml(warning, html`
      <p role="alert">Another tab changed this reading note. Your draft above is only in this window.</p>
      <details><summary class="aug-small-btn">Review the saved note</summary>
        <textarea readonly aria-label="Saved reading note" class="is-c57c25b">${conflict.saved}</textarea>
        <button type="button" class="aug-small-btn">Keep both notes</button>
      </details>
    `);
    warning.querySelector('button')!.addEventListener('click', () => {
      if (conflict.combine()) cb.onMutateDoc(doc);
      else cb.onToast('The saved note changed again. Review the latest version before combining.');
      rerender();
    });
    comments.after(warning);
  }
  host.querySelector('#dm-ann-refresh')?.addEventListener('click', () => rerender());
  host.querySelector('#dm-ann-popup')?.addEventListener('click', () => cb.onOpenAnnotationReport(doc));
  host.querySelectorAll<HTMLElement>('[data-jump-p]').forEach((el) =>
    el.addEventListener('click', () => {
      cb.onOpenDocAtPage?.(doc.id, Number(el.dataset.jumpP) || 1);
    })
  );

  // Multi-Page Continuous-Scrolling Document Preview bindings (1-Up, 2-Up, 4-Up + Lazy PDF.js Grid)
  const absDetails = host.querySelector<HTMLDetailsElement>('#dm-abstract-details');
  absDetails?.addEventListener('toggle', () => {
    pState.abstractExpanded = absDetails.open;
  });
  bindChange('#dm-abstract', (v) => {
    doc.abstract_text = v;
    cb.onMutateDoc(doc);
  });

  host.querySelectorAll<HTMLButtonElement>('[data-dm-prev-cols]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const nextCols = Number(btn.dataset.dmPrevCols) as 1 | 2 | 4;
      if (nextCols === 1 || nextCols === 2 || nextCols === 4) {
        pState.previewCols = nextCols;
        savePreviewCols(nextCols);
        rerender();
      }
    })
  );

  host.querySelector('#dm-prev-filter-ann')?.addEventListener('click', () => {
    pState.previewFilterAnnotated = !pState.previewFilterAnnotated;
    rerender();
  });

  host.querySelector('#dm-open-full')?.addEventListener('click', () => {
    cb.onOpenDocAtPage?.(doc.id, Math.max(1, pState.previewPage || 1));
  });

  if (pState.activeTab === 'preview') wireDmPreviewTab(dc);
}

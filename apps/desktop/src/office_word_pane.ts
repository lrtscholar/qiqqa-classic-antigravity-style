// Rich Word document (.docx) editor pane with InCite [@citekey] insertion.

import {
  desktopStep,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  type DocRecord,
  type WordBlockDto,
  type WordDocumentModelDto,
} from './bridge';
import { setHtml } from './html_util';
import { updateWordViews, watchWordView, wordRevision } from './office_word_state';
import { plainReferences, buildQuickWordFile, readQuickWordFile } from './word_browser';
import { previewWordImport } from './word_import';
import { watchWordClipboard } from './word_clipboard';
import { triggerBinaryDownload } from './office_download';
import { canStartOutline, outlineBlocks } from './word_outlines';
import { wordWorkspace } from './word_workspace';
import { mountSources, type WordSourceState } from './word_sources';
import { reviewWordCitation, type ReviewSite } from './word_review';
import { WRITER_KEY } from './writing_citations';
import { setWordText, useWordHistory, verifiedCaptures, watchWritingInput, type WordCluster } from './writing_ranges';
import {
  canFormatWordReference, insideWordReference, pinWordReferences, wordCitationPlan, wordMarkerCopy, wordReviewWarning,
  wordContexts, wordWithoutList, wordSourceIndex, type WordCitationPlan,
} from './word_citation_plan';
import { reformatWordReferences, wordFormattingReview } from './word_citations';

export interface WordPaneContext {
  libraryId: string;
  docs: DocRecord[];
  numeric?: boolean;
  isCurrent?: (model: WordDocumentModelDto) => boolean;
  docModel: WordDocumentModelDto;
  onChange: (next: WordDocumentModelDto) => void;
  onReplace?: (next: WordDocumentModelDto) => Promise<WordDocumentModelDto | undefined>;
  onMount?: (root: HTMLElement) => void;
  onOpenDoc?: (id: string) => void;
  onToast: (msg: string) => void;
}

export interface WordCursorState {
  blockIdx: number;
  selectionStart: number | null;
  selectionEnd: number | null;
  tableRow: number | null;
  tableCol: number | null;
}

const carets = new WeakMap<WordDocumentModelDto, WordCursorState>();
function wordCursor(model: WordDocumentModelDto): WordCursorState {
  let caret = carets.get(model);
  if (!caret) {
    let blockIdx = model.blocks.length;
    for (let i = model.blocks.length - 1; i >= 0; i--) {
      const block = model.blocks[i];
      if (block.kind === 'paragraph' && !block.generatedList) {
        blockIdx = i;
        break;
      }
    }
    caret = { blockIdx, selectionStart: null, selectionEnd: null, tableRow: null, tableCol: null };
    carets.set(model, caret);
  }
  return caret;
}

/** A confirmed replacement is a new object. Never transfer another library's caret. */
export function keepWordCursor(before: WordDocumentModelDto, next: WordDocumentModelDto) {
  const caret = carets.get(before);
  if (caret) carets.set(next, { ...caret });
}

/** Number a citation at its insertion point, even before an earlier citation. */
export function precedingCitations(model: WordDocumentModelDto, docs: DocRecord[]): string[] {
  const caret = wordCursor(model);
  const offset = caret.selectionEnd ?? Number.POSITIVE_INFINITY;
  const order = new Set<string>();
  for (const site of wordCitationPlan(model, docs).spans) {
    if (site.block > caret.blockIdx || site.block === caret.blockIdx && site.start + site.text.length > offset) break;
    for (const id of site.docIds) order.add(id);
  }
  return [...order];
}

export const WORD_POSITION_ERROR = 'Place the cursor in your own paragraph, heading or list item, outside quotations, tables and existing citations.';

/** A label change may shift a saved InCite caret as well as the visible one.
 * Leave all unaffected fields alone so their browser history stays intact. */
export function refreshWordLabels(model: WordDocumentModelDto, docs: DocRecord[], numeric: boolean, host?: HTMLElement) {
  const caret = wordCursor(model);
  reformatWordReferences(model, docs, numeric ? 'ieee' : 'apa', true, (index, changes) => {
    const field = host?.querySelector<HTMLTextAreaElement>(`[data-wblock="${index}"]`);
    const block = model.blocks[index];
    if (field && block.kind !== 'table') {
      useWordHistory(field);
      for (const change of [...changes].reverse()) {
        field.setRangeText(change.replacement, change.start, change.end, 'preserve');
      }
    }
    if (index !== caret.blockIdx) return;
    const shifted = (value: number | null) => {
      if (value === null) return value;
      let offset = value;
      for (const change of changes) {
        if (change.start >= value) break;
        offset += change.replacement.length - (Math.min(change.end, value) - change.start);
      }
      return offset;
    };
    caret.selectionStart = shifted(caret.selectionStart);
    caret.selectionEnd = shifted(caret.selectionEnd);
  });
}

export function insertTextIntoWordModelAtCursor(
  docModel: WordDocumentModelDto,
  snippet: string,
  generatedKeys?: string[],
  docIds?: string[],
  keepLabel: boolean | WordCluster = false,
): boolean {
  const caret = wordCursor(docModel);
  const idx = Math.max(0, Math.min(caret.blockIdx, docModel.blocks.length));
  const target = docModel.blocks[idx];
  if (target && (target.kind === 'quote' || target.kind === 'table' || target.generatedList)) return false;
  const block: WordBlockDto = target ?? { kind: 'paragraph', text: '' };
  const current = block.text;
  // A chart jump selects the citation. Adding another paper must never
  // overwrite the selection or rewrite the inside of an existing marker.
  const at = Math.max(0, Math.min(caret.selectionEnd ?? current.length, current.length));
  const inside = (range: { start: number; text: string }) => range.start < at && at < range.start + range.text.length;
  const quotes = target ? wordContexts(docModel.blocks)[idx].quotes : [];
  if (insideWordReference(block, at) || verifiedCaptures(current, block.captured).some(inside) || quotes.some(inside)
      || Array.isArray(block.formatted) && block.formatted.some((r) => r && typeof r.text === 'string' && inside(r))) return false;
  const left = current.slice(0, at);
  const right = current.slice(at);
  const prefix = left.length && !/\s$/.test(left) ? ' ' : '';
  const suffix = right.length && !/^[\s.,;:!?)\]]/.test(right) ? ' ' : '';
  const insertion = prefix + snippet + suffix;
  const start = at + prefix.length;
  const draft = structuredClone(block);
  setWordText(draft, left + insertion + right, [{ start: at, end: at, replacement: insertion }]);
  if (generatedKeys?.length) {
    const ref = { start, text: snippet, keys: [...generatedKeys], docIds, ...(keepLabel && { keepLabel: true }),
      ...(typeof keepLabel === 'object' && { cluster: structuredClone(keepLabel) }) };
    (draft.formatted ??= []).push(ref);
    const blocks = docModel.blocks.slice();
    blocks[idx] = draft;
    if (!canFormatWordReference(draft, start, snippet, wordContexts(blocks)[idx])) return false;
  }
  if (target) Object.assign(target, draft);
  else {
    const list = docModel.blocks.findIndex((b) => b.generatedList);
    caret.blockIdx = list < 0 ? docModel.blocks.length : list;
    docModel.blocks.splice(caret.blockIdx, 0, draft);
  }
  caret.selectionStart = caret.selectionEnd = at + insertion.length;
  caret.tableRow = caret.tableCol = null;
  return true;
}

/// Mounts a full open-source WYSIWYG Word (.docx) document editor inside any host container.
export function mountWordEditorPane(host: HTMLElement, ctx: WordPaneContext) {
  let lastWordCursorState = wordCursor(ctx.docModel);
  let activeBlockIdx = Math.min(
    Math.max(0, lastWordCursorState.blockIdx),
    Math.max(0, ctx.docModel.blocks.length - 1)
  );
  const catalog = wordSourceIndex(ctx.docs);
  const removed: { idx: number; block: WordBlockDto }[] = [];
  const view: WordSourceState = { tab: 'cited', query: '', page: 0 };
  let pending: number | undefined;
  let updatePanel: (() => void) | undefined;
  let pristineOutline: string | undefined;
  let formatCslOnSave = true;
  let markerCopy = true;
  let numericStyle = ctx.docModel.numeric ?? !!ctx.numeric;
  let cslPreviewLines: string[] = [];
  let previewVersion = 0;
  let visible: HTMLElement;
  let revision = wordRevision(ctx.docModel);
  const stale = () => !visible.isConnected || ctx.isCurrent?.(ctx.docModel) === false || revision !== wordRevision(ctx.docModel);
  const resetPreview = () => {
    ++previewVersion;
    cslPreviewLines = [];
    host.querySelector('.word-csl-bib-box')?.remove();
  };

  const notifyEdit = (syncFields = false) => {
    resetPreview();
    pinWordReferences(ctx.docModel, catalog);
    refreshWordLabels(ctx.docModel, ctx.docs, numericStyle, syncFields ? host : undefined);
    const outline = host.querySelector<HTMLElement>('[data-ww-starters]');
    if (outline) outline.hidden = !canStartOutline(ctx.docModel.blocks);
    if (pristineOutline && JSON.stringify(ctx.docModel.blocks) !== pristineOutline) {
      pristineOutline = undefined;
      host.querySelector('[data-ww-undo-outline]')?.remove();
    }
    ctx.onChange(ctx.docModel);
    revision = updateWordViews(ctx.docModel, ctx.docModel, visible);
    if (pending !== undefined) clearTimeout(pending);
    pending = window.setTimeout(() => updatePanel?.(), 140);
  };
  const render = () => {
    const model = ctx.docModel;
    const scroll = host.querySelector('.word-paper-scroll')?.scrollTop ?? 0;
    if (pending !== undefined) clearTimeout(pending);
    setHtml(host, wordWorkspace(model, {
      canUndoOutline: !!pristineOutline,
      markerCopy,
      format: formatCslOnSave, numeric: numericStyle, desktop: isTauriRuntime(), preview: cslPreviewLines, canUndo: !!removed.length,
    }));
    const root = host.querySelector<HTMLElement>('.office-pane-shell')!;
    visible = root;
    revision = wordRevision(model);
    watchWordView(root, model, (next) => {
      if (!root.isConnected || root !== visible) return;
      if (next !== model) {
        removed.length = 0;
        view.page = 0;
        view.last = undefined;
        view.selected = undefined;
      }
      pristineOutline = undefined;
      resetPreview();
      ctx.docModel = next;
      numericStyle = next.numeric ?? !!ctx.numeric;
      lastWordCursorState = wordCursor(next);
      activeBlockIdx = Math.max(0, Math.min(lastWordCursorState.blockIdx, next.blocks.length - 1));
      render();
    });
    // A queued input, an old clipboard target or a detached toolbar must
    // never mutate a block by an index from the previous rendering.
    const superseded = () => root !== visible || model !== ctx.docModel || stale();
    for (const type of ['beforeinput', 'input', 'change', 'click', 'cut', 'paste', 'keydown']) {
      root.addEventListener(type, (event) => {
        if (!superseded()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (root.isConnected) ctx.onToast('Quick Word changed. Reopen the document before editing.');
      }, true);
    }
    ctx.onMount?.(root);
    const sources = mountSources(root, model, ctx.docs, catalog, view, {
      insert: insertCitation,
      changed: () => ctx.onToast('The selected citation changed. Go to the occurrence you want to edit.'),
      review: (site) => {
        const version = previewVersion;
        if (superseded()) return;
        const plan = wordCitationPlan(model, ctx.docs);
        const latest = [...plan.unresolved, ...plan.spans].find((s: ReviewSite) =>
          s.block === site.block && s.start === site.start && s.text === site.text &&
          s.kind === site.kind && JSON.stringify(s.docIds ?? s.owners) === JSON.stringify(site.docIds ?? site.owners));
        if (!latest) return ctx.onToast('The citation changed. Select it again.');
        reviewWordCitation(model, latest, ctx.docs, numericStyle, () => !superseded() && version === previewVersion, (next) => {
          model.blocks = next.blocks;
          sources.returnToPaper();
          view.tab = 'cited';
          notifyEdit();
          const updated = wordCitationPlan(model, ctx.docs).spans.find((s) => s.block === site.block && s.start === site.start);
          const block = model.blocks[site.block];
          if (updated && block.kind !== 'table') view.selected = { site: updated, block, text: block.text };
          render();
          focusBlock(site.block, site.start);
          ctx.onToast('Updated the citation in Quick Word.');
        });
      },
      open: ctx.onOpenDoc && ((id) => {
        if (stale()) return ctx.onToast('Reopen Quick Word to follow this source.');
        ctx.onOpenDoc?.(id);
      }),
      jump: ({ block, start, text }) => {
        const target = model.blocks[block];
        if (stale() || !target || target.kind === 'table' || !target.text.startsWith(text, start)) {
          ctx.onToast('This text changed. Select the citation again.');
          sources.refresh();
          return false;
        }
        sources.returnToPaper();
        focusBlock(block, start, start + text.length);
        return true;
      },
    });
    updatePanel = sources.refresh;
    const focusBlock = (idx: number, start?: number, end?: number) => {
      const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-wblock="${idx}"], [data-wtbl-block="${idx}"]`);
      if (!field) return;
      field.focus({ preventScroll: true });
      if (start !== undefined) field.setSelectionRange(start, end ?? start);
      else field.select();
      field.scrollIntoView({ block: 'nearest' });
    };
    const startOutline = (blocks: WordBlockDto[]) => {
      sources.returnToPaper();
      pristineOutline = blocks.length > 1 ? JSON.stringify(blocks) : undefined;
      model.blocks = blocks;
      activeBlockIdx = blocks.length > 1 ? 1 : 0;
      Object.assign(lastWordCursorState, { blockIdx: activeBlockIdx, selectionStart: 0, selectionEnd: 0, tableRow: null, tableCol: null });
      view.tab = blocks.length > 1 ? 'outline' : 'cited';
      notifyEdit();
      render();
      focusBlock(activeBlockIdx, 0);
    };
    root.querySelectorAll<HTMLButtonElement>('[data-ww-outline]').forEach((choice) => {
      choice.addEventListener('click', () => {
        if (!canStartOutline(model.blocks) || stale()) return;
        const blocks = outlineBlocks(Number(choice.dataset.wwOutline));
        if (blocks.length) startOutline(blocks);
      });
    });
    root.querySelector('[data-ww-undo-outline]')?.addEventListener('click', () => {
      if (stale() || JSON.stringify(model.blocks) !== pristineOutline) return;
      startOutline([{ kind: 'paragraph', text: '' }]);
    });
    const insertAt = (idx: number, block: WordBlockDto) => {
      sources.returnToPaper();
      ctx.docModel.blocks.splice(idx, 0, block);
      activeBlockIdx = idx;
      lastWordCursorState.blockIdx = idx;
      lastWordCursorState.selectionStart = null;
      lastWordCursorState.selectionEnd = null;
      notifyEdit();
      render();
      focusBlock(idx);
    };
    root.querySelector('[data-ww-undo]')?.addEventListener('click', () => {
      const entry = removed.pop();
      if (entry) insertAt(Math.min(entry.idx, model.blocks.length), entry.block);
    });

    const titleEl = host.querySelector<HTMLTextAreaElement>('[data-wact="doc-title"]');
    if (titleEl) titleEl.value = model.title;
    titleEl?.addEventListener('input', () => {
      ctx.docModel.title = titleEl.value;
      notifyEdit();
    });

    const addBlock = (block: WordBlockDto) => insertAt(Math.min(activeBlockIdx + 1, model.blocks.length), block);

    host.querySelector('[data-wact="add-h1"]')?.addEventListener('click', () =>
      addBlock({ kind: 'heading', level: 1, text: '' })
    );
    host.querySelector('[data-wact="add-h2"]')?.addEventListener('click', () =>
      addBlock({ kind: 'heading', level: 2, text: '' })
    );
    host.querySelector('[data-wact="add-p"]')?.addEventListener('click', () =>
      addBlock({ kind: 'paragraph', text: '' })
    );
    host.querySelector('[data-wact="add-bullet"]')?.addEventListener('click', () =>
      addBlock({ kind: 'bullet', text: '' })
    );
    host.querySelector('[data-wact="add-quote"]')?.addEventListener('click', () =>
      addBlock({ kind: 'quote', text: '' })
    );
    host.querySelector('[data-wact="add-table"]')?.addEventListener('click', () =>
      addBlock({
        kind: 'table',
        rows: [
          ['Column A', 'Column B', 'Notes'],
          ['', '', ''],
        ],
      })
    );

    function insertCitation(doc: DocRecord) {
      const key = doc.citekey;
      if (stale() || !key || catalog.get(key.trim().toLowerCase())?.id !== doc.id) {
        ctx.onToast('Choose a paper with a unique citation key in this library.');
        return;
      }
      if (!WRITER_KEY.test(key)) return ctx.onToast('The citation key has unsupported punctuation. Edit it in the library first.');
      const block = model.blocks[activeBlockIdx];
      if (block && (block.kind === 'quote' || block.kind === 'table' || block.generatedList)) {
        ctx.onToast('Choose a heading, paragraph or bullet outside the source list for this citation.');
        sources.returnToPaper();
        return;
      }
      sources.returnToPaper();
      lastWordCursorState.blockIdx = activeBlockIdx;
      if (!insertTextIntoWordModelAtCursor(model, `[@${key}]`, [key], [doc.id])) {
        ctx.onToast(WORD_POSITION_ERROR);
        return;
      }
      activeBlockIdx = lastWordCursorState.blockIdx;
      view.tab = 'cited';
      view.page = 0;
      notifyEdit();
      render();
      focusBlock(activeBlockIdx, lastWordCursorState.selectionStart ?? undefined);
      ctx.onToast(`Inserted [@${key}].`);
    }

    host.querySelector<HTMLInputElement>('[data-wact="toggle-csl"]')?.addEventListener('change', (e) => {
      formatCslOnSave = (e.target as HTMLInputElement).checked;
      root.querySelector<HTMLElement>('[data-ww-markers]')!.hidden = formatCslOnSave;
      ++previewVersion;
    });
    host.querySelector<HTMLInputElement>('[data-wact="toggle-markers"]')?.addEventListener('change', (e) => {
      markerCopy = (e.target as HTMLInputElement).checked;
      ++previewVersion;
    });
    host.querySelector<HTMLInputElement>('[data-wact="toggle-num"]')?.addEventListener('change', (e) => {
      numericStyle = (e.target as HTMLInputElement).checked;
      model.numeric = numericStyle;
      notifyEdit(true);
    });

    host.querySelector('[data-wact="csl-preview"]')?.addEventListener('click', async () => {
      const version = ++previewVersion;
      const plan = wordCitationPlan(ctx.docModel, ctx.docs);
      const lines = await renderWordReferences(ctx.libraryId, plan, numericStyle, ctx.onToast);
      if (!lines || version !== previewVersion || stale()) return;
      sources.returnToPaper();
      cslPreviewLines = lines;
      ctx.onToast(`Previewed ${lines.length} cited source${lines.length === 1 ? '' : 's'} in document order.`);
      render();
      const preview = host.querySelector<HTMLElement>('.word-csl-bib-box');
      preview?.focus({ preventScroll: true });
      preview?.scrollIntoView({ block: 'nearest' });
    });

    host.querySelector('[data-wact="open-docx"]')?.addEventListener('click', async () => {
      if (stale()) return;
      const version = previewVersion;
      const before = JSON.stringify(ctx.docModel);
      const changed = () => stale() || version !== previewVersion || before !== JSON.stringify(ctx.docModel);
      let incoming: WordDocumentModelDto;
      if (isTauriRuntime()) {
        const paths = await pickNativeFiles({
          title: 'Open Microsoft Word Document (.docx)', multiple: false, extensions: ['docx'],
        });
        const filePath = paths?.[0];
        if (!filePath) return;
        const result = await desktopStep<WordDocumentModelDto>('import_word_docx_file', { filePath }, 'open the Word file', ctx.onToast);
        if (!result.ok) return;
        incoming = result.value;
      } else {
        const file = await new Promise<File | undefined>((resolve) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = '.docx';
          input.addEventListener('change', () => resolve(input.files?.[0]), { once: true });
          input.addEventListener('cancel', () => resolve(undefined), { once: true });
          input.click();
        });
        if (!file) return;
        try {
          incoming = await readQuickWordFile(file);
        } catch (error) {
          ctx.onToast(`Could not open that Word file. ${error instanceof Error ? error.message : 'Check the file and try again.'}`);
          return;
        }
      }
      if (changed()) return ctx.onToast('The draft changed. Open the file again to review it.');
      const next = await previewWordImport(ctx.docModel, incoming);
      if (!next) return;
      if (changed()) return ctx.onToast('The draft changed. Open the file again to review it.');
      next.numeric = numericStyle;
      pinWordReferences(next, catalog);
      refreshWordLabels(next, ctx.docs, numericStyle);
      const loaded = ctx.onReplace ? await ctx.onReplace(next) : next;
      if (!loaded) return ctx.onToast('Could not save the new draft. Review local storage and reopen Quick Word.');
      if (!host.isConnected || !visible.isConnected || ctx.onReplace && ctx.isCurrent?.(loaded) === false) return;
      if (!ctx.onReplace) ctx.onChange(loaded);
      removed.length = 0;
      pristineOutline = undefined;
      resetPreview();
      sources.returnToPaper();
      view.page = 0;
      view.last = undefined;
      view.selected = undefined;
      view.tab = 'cited';
      ctx.docModel = loaded;
      lastWordCursorState = wordCursor(loaded);
      activeBlockIdx = 0;
      Object.assign(lastWordCursorState, {
        blockIdx: 0, selectionStart: null, selectionEnd: null, tableRow: null, tableCol: null,
      });
      render();
      host.querySelector<HTMLTextAreaElement>('[data-wact="doc-title"]')?.focus();
      ctx.onToast(`Opened ${incoming.title || 'Word document'} (${incoming.blocks.length} blocks).`);
    });

    host.querySelector('[data-wact="save-docx"]')?.addEventListener('click', async () => {
      if (stale()) return ctx.onToast('Quick Word changed. Reopen it before exporting.');
      const draft = formatCslOnSave ? wordWithoutList(ctx.docModel) : ctx.docModel;
      if (!draft) return ctx.onToast('The generated list was edited. Turn off Format Citations to keep those changes.');
      if (!formatCslOnSave && markerCopy) {
        const pending = wordCitationPlan(draft, ctx.docs);
        if (pending.unresolved.some((s) => s.damaged)) return ctx.onToast(wordReviewWarning(pending)!);
      }
      const document = !formatCslOnSave && markerCopy ? wordMarkerCopy(draft) : structuredClone(draft);
      if (formatCslOnSave) reformatWordReferences(document, ctx.docs, numericStyle ? 'ieee' : 'apa', 'export');
      const plan = formatCslOnSave ? wordCitationPlan(document, ctx.docs) : undefined;
      if (plan?.issues.length) return ctx.onToast(wordReviewWarning(plan)!);
      const warning = plan && wordFormattingReview(plan, numericStyle);
      if (warning) return ctx.onToast(warning);
      if (draft !== ctx.docModel && !plan?.spans.length) {
        return ctx.onToast('The paper has no active citations. Turn off Format Citations to keep the existing list.');
      }
      const version = previewVersion;
      await saveWordCopy(document, ctx.libraryId, () => stale() || version !== previewVersion, ctx.onToast, plan, numericStyle);
    });

    // Wire editable text blocks & track cursor position
    host.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[data-wblock]').forEach((el) => {
      const idx = Number(el.dataset.wblock);
      // HTML strips an initial newline in textarea content. Restore the exact
      // text so selections and citation ranges still use the model's offsets.
      const initial = ctx.docModel.blocks[idx];
      if (initial && initial.kind !== 'table') {
        el.value = initial.text;
        watchWordClipboard(el, initial.kind === 'quote' || initial.generatedList ? undefined : initial, ctx.libraryId, ctx.onToast);
      }
      watchWritingInput(el);
      useWordHistory(el);
      const syncCaret = () => {
        if (superseded()) return;
        activeBlockIdx = idx;
        lastWordCursorState.blockIdx = idx;
        lastWordCursorState.tableRow = null;
        lastWordCursorState.tableCol = null;
        lastWordCursorState.selectionStart = el.selectionStart;
        lastWordCursorState.selectionEnd = el.selectionEnd;
      };
      el.addEventListener('focus', syncCaret);
      el.addEventListener('click', syncCaret);
      el.addEventListener('mouseup', syncCaret);
      el.addEventListener('blur', syncCaret);
      el.addEventListener('keyup', syncCaret);
      el.addEventListener('select', syncCaret);
      el.addEventListener('input', (event) => {
        if (superseded()) return;
        syncCaret();
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind !== 'table') {
          if (setWordText(blk, el.value, undefined, undefined, event) === 'unverified') {
            ctx.onToast('The restored text has no source history. Its markers stay literal until you reinsert the citations.');
          }
          notifyEdit(true);
        }
      });
    });

    // Wire editable table cells & track table cell cursor
    host.querySelectorAll<HTMLTextAreaElement>('[data-wtbl-block]').forEach((el) => {
      const bIdx = Number(el.dataset.wtblBlock);
      const rIdx = Number(el.dataset.wtblRow);
      const cIdx = Number(el.dataset.wtblCol);
      const initial = model.blocks[bIdx];
      if (initial?.kind === 'table') el.value = initial.rows[rIdx][cIdx];
      watchWordClipboard(el, undefined, ctx.libraryId, ctx.onToast);
      const syncTblCaret = () => {
        if (superseded()) return;
        activeBlockIdx = bIdx;
        lastWordCursorState.blockIdx = bIdx;
        lastWordCursorState.tableRow = rIdx;
        lastWordCursorState.tableCol = cIdx;
        lastWordCursorState.selectionStart = el.selectionStart;
        lastWordCursorState.selectionEnd = el.selectionEnd;
      };
      el.addEventListener('focus', syncTblCaret);
      el.addEventListener('click', syncTblCaret);
      el.addEventListener('mouseup', syncTblCaret);
      el.addEventListener('blur', syncTblCaret);
      el.addEventListener('keyup', syncTblCaret);
      el.addEventListener('select', syncTblCaret);
      el.addEventListener('input', () => {
        if (superseded()) return;
        syncTblCaret();
        const blk = ctx.docModel.blocks[bIdx];
        if (blk && blk.kind === 'table' && blk.rows[rIdx]) {
          blk.rows[rIdx][cIdx] = el.value;
          notifyEdit();
        }
      });
    });

    // Wire block delete, reorder (↑/↓) & style toggles
    host.querySelectorAll<HTMLButtonElement>('[data-wmove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [idxStr, dirStr] = btn.dataset.wmove!.split(':');
        const idx = Number(idxStr);
        const targetIdx = idx + Number(dirStr);
        if (targetIdx < 0 || targetIdx >= ctx.docModel.blocks.length) return;
        const [moved] = ctx.docModel.blocks.splice(idx, 1);
        ctx.docModel.blocks.splice(targetIdx, 0, moved);
        activeBlockIdx = targetIdx;
        lastWordCursorState.blockIdx = targetIdx;
        notifyEdit();
        render();
        focusBlock(targetIdx);
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-wdel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.wdel);
        if (ctx.docModel.blocks.length <= 1) return;
        const [block] = ctx.docModel.blocks.splice(idx, 1);
        removed.push({ idx, block });
        if (removed.length > 12) removed.shift();
        activeBlockIdx = Math.max(0, Math.min(idx, ctx.docModel.blocks.length - 1));
        lastWordCursorState.blockIdx = activeBlockIdx;
        lastWordCursorState.selectionStart = null;
        lastWordCursorState.selectionEnd = null;
        notifyEdit();
        render();
        host.querySelector<HTMLButtonElement>('[data-ww-undo]')?.focus();
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-wbold]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.wbold);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'paragraph') {
          blk.bold = !blk.bold;
          btn.setAttribute('aria-pressed', String(blk.bold));
          btn.closest('.word-block-row')?.classList.toggle('ww-bold', blk.bold);
          notifyEdit();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-witalic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.witalic);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'paragraph') {
          blk.italic = !blk.italic;
          btn.setAttribute('aria-pressed', String(blk.italic));
          btn.closest('.word-block-row')?.classList.toggle('ww-italic', blk.italic);
          notifyEdit();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-waddrow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.waddrow);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'table') {
          const cols = blk.rows[0]?.length || 3;
          blk.rows.push(Array(cols).fill(''));
          notifyEdit();
          render();
          host.querySelector<HTMLTextAreaElement>(`[data-wtbl-block="${idx}"][data-wtbl-row="${blk.rows.length - 1}"]`)?.focus();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-waddcol]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.waddcol);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'table') {
          blk.rows.forEach((r, ri) => r.push(ri === 0 ? `Column ${r.length + 1}` : ''));
          notifyEdit();
          render();
          host.querySelector<HTMLTextAreaElement>(`[data-wtbl-block="${idx}"][data-wtbl-col="${(blk.rows[0]?.length ?? 0) - 1}"]`)?.focus();
        }
      });
    });
    root.querySelector<HTMLElement>('.word-paper-scroll')!.scrollTop = scroll;
  };

  render();
}

/** Write a detached copy. Reports and other exports never need a live draft. */
export async function saveWordCopy(
  document: WordDocumentModelDto, libraryId: string, stale: () => boolean,
  toast: (message: string) => void, plan?: WordCitationPlan, numeric = false,
) {
  if (stale()) return toast('The document changed. Review the latest text before saving.');
  const safeName = (document.title || 'Manuscript').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 110);
  if (!isTauriRuntime()) {
    try {
      const bytes = buildQuickWordFile(document, plan, numeric);
      triggerBinaryDownload(`${safeName}.docx`, bytes, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      toast(`Requested a .docx download${plan?.spans.length ? ' with plain citations and references' : ''}.`);
    } catch (error) {
      toast(`Could not prepare the Word file. ${error instanceof Error ? error.message : 'Try a smaller document.'}`);
    }
    return;
  }
  const outPath = await pickNativeSavePath({
    title: 'Save Microsoft Word Document (.docx)', defaultPath: `${safeName}.docx`, extensions: ['docx'],
  });
  if (!outPath) return;
  if (stale()) return toast('The document changed. Review the latest text before saving.');
  const bytes = await desktopStep<number>('export_word_docx_file', {
    libraryId, document, citationPlan: plan?.spans, formatCsl: !!plan?.spans.length, numeric, outputPath: outPath,
  }, 'save the Word file', toast);
  if (bytes.ok) toast(
    `Saved ${outPath} (${(bytes.value / 1024).toFixed(1)} KB${plan?.spans.length ? ' · CSL formatted' : ''})`
  );
}

/** The Quick Word preview and InCite's inserted list share the same
 * cited items, numbering and resolution checks. */
export async function renderWordReferences(
  libraryId: string, plan: WordCitationPlan, numeric: boolean, toast: (message: string) => void,
): Promise<string[] | undefined> {
  if (plan.issues.length) {
    toast(wordReviewWarning(plan)!);
    return;
  }
  const warning = wordFormattingReview(plan, numeric);
  if (warning) {
    toast(warning);
    return;
  }
  if (!plan.cited.length) {
    toast('Insert a citation in Quick Word before building a reference list.');
    return;
  }
  if (!isTauriRuntime()) return plainReferences(plan.cited, numeric);
  const result = await desktopStep<[string[], string[]]>('render_library_csl_preview', {
    libraryId, citekeys: plan.cited.map((doc) => doc.citekey), docIds: plan.cited.map((doc) => doc.id), numeric,
  }, 'format the cited references', toast);
  if (!result.ok) return;
  if (result.value[1].length === plan.cited.length) return result.value[1];
  toast('Could not resolve every cited paper. Review the citation keys before trying again.');
}

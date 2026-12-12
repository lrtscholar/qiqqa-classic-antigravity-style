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
import { wordWorkspace } from './word_workspace';
import { mountSources, type WordSourceState } from './word_sources';
import { WRITER_KEY } from './writing_citations';
import { setWordText } from './writing_ranges';
import { wordCitationPlan, wordReferenceWarning, wordWithoutList, wordSourceIndex, type WordCitationPlan } from './word_citation_plan';
import { reformatWordReferences } from './word_citations';

export interface WordPaneContext {
  libraryId: string;
  docs: DocRecord[];
  numeric?: boolean;
  isCurrent?: () => boolean;
  docModel: WordDocumentModelDto;
  onChange: (next: WordDocumentModelDto) => void;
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

const lastWordCursorState: WordCursorState = {
  blockIdx: 1,
  selectionStart: null,
  selectionEnd: null,
  tableRow: null,
  tableCol: null,
};

/** Number a citation at its insertion point, even before an earlier citation. */
export function precedingCitations(model: WordDocumentModelDto, docs: DocRecord[]): string[] {
  const block = Math.max(0, Math.min(lastWordCursorState.blockIdx, model.blocks.length - 1));
  const offset = lastWordCursorState.selectionStart ?? Number.POSITIVE_INFINITY;
  const order = new Set<string>();
  for (const site of wordCitationPlan(model, docs).spans) {
    if (site.block > block || site.block === block && site.start + site.text.length > offset) break;
    for (const id of site.docIds) order.add(id);
  }
  return [...order];
}

export function insertTextIntoWordModelAtCursor(
  docModel: WordDocumentModelDto,
  snippet: string,
  generatedKeys?: string[],
  docIds?: string[],
  keepLabel = false,
) {
  const idx = Math.max(0, Math.min(lastWordCursorState.blockIdx, docModel.blocks.length - 1));
  const target = docModel.blocks[idx];
  if (
    target &&
    target.kind === 'table' &&
    lastWordCursorState.tableRow !== null &&
    lastWordCursorState.tableCol !== null &&
    target.rows[lastWordCursorState.tableRow]?.[lastWordCursorState.tableCol] !== undefined
  ) {
    const cur = target.rows[lastWordCursorState.tableRow][lastWordCursorState.tableCol];
    const s =
      lastWordCursorState.selectionStart !== null
        ? Math.max(0, Math.min(lastWordCursorState.selectionStart, cur.length))
        : cur.length;
    const e =
      lastWordCursorState.selectionEnd !== null
        ? Math.max(s, Math.min(lastWordCursorState.selectionEnd, cur.length))
        : s;
    const before = cur.slice(0, s);
    const after = cur.slice(e);
    const padBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
    const padAfter = after.length > 0 && !/^[\s.,;:!?)\]]/.test(after) ? ' ' : '';
    const inserted = `${padBefore}${snippet}${padAfter}`;
    target.rows[lastWordCursorState.tableRow][lastWordCursorState.tableCol] = `${before}${inserted}${after}`;
    const newCaret = before.length + inserted.length;
    lastWordCursorState.selectionStart = newCaret;
    lastWordCursorState.selectionEnd = newCaret;
    return;
  }
  if (target && target.kind !== 'table') {
    const cur = target.text;
    const s =
      lastWordCursorState.selectionStart !== null
        ? Math.max(0, Math.min(lastWordCursorState.selectionStart, cur.length))
        : cur.length;
    const e =
      lastWordCursorState.selectionEnd !== null
        ? Math.max(s, Math.min(lastWordCursorState.selectionEnd, cur.length))
        : s;
    const before = cur.slice(0, s);
    const after = cur.slice(e);
    const padBefore = before.length > 0 && !/\s$/.test(before) ? ' ' : '';
    const padAfter = after.length > 0 && !/^[\s.,;:!?)\]]/.test(after) ? ' ' : '';
    const inserted = `${padBefore}${snippet}${padAfter}`;
    setWordText(target, before + inserted + after, [{ start: s, end: e, replacement: inserted }]);
    if (generatedKeys?.length && target.kind !== 'quote') {
      (target.formatted ??= []).push({ start: s + padBefore.length, text: snippet, keys: [...generatedKeys], docIds, ...(keepLabel && { keepLabel }) });
    }
    const newCaret = before.length + inserted.length;
    lastWordCursorState.selectionStart = newCaret;
    lastWordCursorState.selectionEnd = newCaret;
  } else {
    docModel.blocks.push({ kind: 'paragraph', text: snippet,
      ...(generatedKeys?.length && { formatted: [{ start: 0, text: snippet, keys: [...generatedKeys], docIds, ...(keepLabel && { keepLabel }) }] }) });
    lastWordCursorState.blockIdx = docModel.blocks.length - 1;
    lastWordCursorState.tableRow = null;
    lastWordCursorState.tableCol = null;
    lastWordCursorState.selectionStart = snippet.length;
    lastWordCursorState.selectionEnd = snippet.length;
  }
}

/// Mounts a full open-source WYSIWYG Word (.docx) document editor inside any host container.
export function mountWordEditorPane(host: HTMLElement, ctx: WordPaneContext) {
  let activeBlockIdx = Math.min(
    Math.max(0, lastWordCursorState.blockIdx),
    Math.max(0, ctx.docModel.blocks.length - 1)
  );
  const catalog = wordSourceIndex(ctx.docs);
  const removed: { idx: number; block: WordBlockDto }[] = [];
  const view: WordSourceState = { tab: 'cited', query: '', page: 0 };
  let pending: number | undefined;
  let updatePanel: (() => void) | undefined;
  let formatCslOnSave = true;
  let numericStyle = !!ctx.numeric;
  let cslPreviewLines: string[] = [];
  let previewVersion = 0;
  const stale = () => !host.isConnected || ctx.isCurrent?.() === false;
  const resetPreview = () => {
    ++previewVersion;
    cslPreviewLines = [];
    host.querySelector('.word-csl-bib-box')?.remove();
  };

  const notifyEdit = () => {
    resetPreview();
    ctx.onChange(ctx.docModel);
    if (pending !== undefined) clearTimeout(pending);
    pending = window.setTimeout(() => updatePanel?.(), 140);
  };
  const render = () => {
    const model = ctx.docModel;
    const scroll = host.querySelector('.word-paper-scroll')?.scrollTop ?? 0;
    if (pending !== undefined) clearTimeout(pending);
    setHtml(host, wordWorkspace(model, {
      format: formatCslOnSave, numeric: numericStyle, desktop: isTauriRuntime(), preview: cslPreviewLines, canUndo: !!removed.length,
    }));
    const root = host.querySelector<HTMLElement>('.office-pane-shell')!;
    ctx.onMount?.(root);
    const sources = mountSources(root, model, ctx.docs, catalog, view, {
      insert: insertCitation,
      open: ctx.onOpenDoc && ((id) => {
        if (stale()) return ctx.onToast('Reopen Quick Word to follow this source.');
        ctx.onOpenDoc?.(id);
      }),
      jump: ({ block, start, text }) => {
        const target = model.blocks[block];
        if (stale() || !target || target.kind === 'table' || !target.text.startsWith(text, start)) {
          ctx.onToast('This text changed. Select the citation again.');
          sources.refresh();
          return;
        }
        sources.returnToPaper();
        focusBlock(block, start, start + text.length);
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
      addBlock({ kind: 'heading', level: 1, text: 'Section Heading' })
    );
    host.querySelector('[data-wact="add-h2"]')?.addEventListener('click', () =>
      addBlock({ kind: 'heading', level: 2, text: 'Subsection Heading' })
    );
    host.querySelector('[data-wact="add-p"]')?.addEventListener('click', () =>
      addBlock({ kind: 'paragraph', text: '' })
    );
    host.querySelector('[data-wact="add-bullet"]')?.addEventListener('click', () =>
      addBlock({ kind: 'bullet', text: 'Key point...' })
    );
    host.querySelector('[data-wact="add-quote"]')?.addEventListener('click', () =>
      addBlock({ kind: 'quote', text: 'Excerpt quote...' })
    );
    host.querySelector('[data-wact="add-table"]')?.addEventListener('click', () =>
      addBlock({
        kind: 'table',
        rows: [
          ['Column A', 'Column B', 'Notes'],
          ['Value 1', 'Value 2', ''],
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
      insertTextIntoWordModelAtCursor(model, `[@${key}]`, [key], [doc.id]);
      reformatWordReferences(model, ctx.docs, numericStyle ? 'ieee' : 'apa', true);
      activeBlockIdx = lastWordCursorState.blockIdx;
      const caret = lastWordCursorState.selectionStart ?? undefined;
      view.tab = 'cited';
      view.page = 0;
      notifyEdit();
      render();
      focusBlock(activeBlockIdx, caret);
      ctx.onToast(`Inserted [@${key}].`);
    }

    host.querySelector<HTMLInputElement>('[data-wact="toggle-csl"]')?.addEventListener('change', (e) => {
      formatCslOnSave = (e.target as HTMLInputElement).checked;
      ++previewVersion;
    });
    host.querySelector<HTMLInputElement>('[data-wact="toggle-num"]')?.addEventListener('change', (e) => {
      numericStyle = (e.target as HTMLInputElement).checked;
      resetPreview();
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
      const paths = await pickNativeFiles({
        title: 'Open Microsoft Word Document (.docx)',
        multiple: false,
        extensions: ['docx'],
      });
      const path = paths?.[0];
      if (!path) return;
      const res = await desktopStep<WordDocumentModelDto>('import_word_docx_file', { filePath: path }, 'open the Word file', ctx.onToast);
      const loaded = res.ok ? res.value : null;
      if (loaded) {
        if (stale() || version !== previewVersion) return ctx.onToast('The document changed. Open the file again to replace it.');
        removed.length = 0;
        resetPreview();
        sources.returnToPaper();
        view.page = 0;
        view.last = undefined;
        view.tab = 'cited';
        lastWordCursorState.selectionStart = null;
        lastWordCursorState.selectionEnd = null;
        ctx.docModel = loaded;
        activeBlockIdx = 0;
        lastWordCursorState.blockIdx = 0;
        ctx.onChange(loaded);
        ctx.onToast(`Opened Word document: ${loaded.title} (${loaded.blocks.length} blocks)`);
        render();
      }
    });

    host.querySelector('[data-wact="save-docx"]')?.addEventListener('click', async () => {
      if (stale()) return ctx.onToast('Quick Word changed. Reopen it before exporting.');
      const draft = formatCslOnSave ? wordWithoutList(ctx.docModel) : ctx.docModel;
      if (!draft) return ctx.onToast('The generated list was edited. Turn off Format Citations to keep those changes.');
      const document = structuredClone(draft);
      if (formatCslOnSave && numericStyle) reformatWordReferences(document, ctx.docs, 'ieee', true);
      const plan = formatCslOnSave ? wordCitationPlan(document, ctx.docs) : undefined;
      if (plan?.issues.length) return ctx.onToast(wordReferenceWarning(plan.issues));
      if (draft !== ctx.docModel && !plan?.spans.length) {
        return ctx.onToast('The paper has no active citations. Turn off Format Citations to keep the existing list.');
      }
      const version = previewVersion;
      const safeName = (ctx.docModel.title || 'Manuscript').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const outPath = await pickNativeSavePath({
        title: 'Save Microsoft Word Document (.docx)',
        defaultPath: `${safeName}.docx`,
        extensions: ['docx'],
      });
      if (!outPath) return;
      if (stale() || version !== previewVersion) return ctx.onToast('The document changed. Review the latest text before saving.');
      const bytes = await desktopStep<number>('export_word_docx_file', {
        libraryId: ctx.libraryId,
        document,
        citationPlan: plan?.spans,
        formatCsl: !!plan?.spans.length,
        numeric: numericStyle,
        outputPath: outPath,
      }, 'save the Word file', ctx.onToast);
      if (bytes.ok) {
        ctx.onToast(
          `Saved ${outPath} (${(bytes.value / 1024).toFixed(1)} KB${plan?.spans.length ? ' · CSL formatted' : ''})`
        );
      }
    });

    // Wire editable text blocks & track cursor position
    host.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[data-wblock]').forEach((el) => {
      const idx = Number(el.dataset.wblock);
      // HTML strips an initial newline in textarea content. Restore the exact
      // text so selections and citation ranges still use the model's offsets.
      const initial = ctx.docModel.blocks[idx];
      if (initial && initial.kind !== 'table') el.value = initial.text;
      const syncCaret = () => {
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
        syncCaret();
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind !== 'table') {
          setWordText(blk, el.value, undefined, undefined, event);
          notifyEdit();
        }
      });
    });

    // Wire editable table cells & track table cell cursor
    host.querySelectorAll<HTMLInputElement>('[data-wtbl-block]').forEach((el) => {
      const bIdx = Number(el.dataset.wtblBlock);
      const rIdx = Number(el.dataset.wtblRow);
      const cIdx = Number(el.dataset.wtblCol);
      const syncTblCaret = () => {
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
          host.querySelector<HTMLInputElement>(`[data-wtbl-block="${idx}"][data-wtbl-row="${blk.rows.length - 1}"]`)?.focus();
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
          host.querySelector<HTMLInputElement>(`[data-wtbl-block="${idx}"][data-wtbl-col="${(blk.rows[0]?.length ?? 0) - 1}"]`)?.focus();
        }
      });
    });
    root.querySelector<HTMLElement>('.word-paper-scroll')!.scrollTop = scroll;
  };

  render();
}

/** The Quick Word preview and InCite's inserted list share the same
 * cited items, numbering and resolution checks. */
export async function renderWordReferences(
  libraryId: string, plan: WordCitationPlan, numeric: boolean, toast: (message: string) => void,
): Promise<string[] | undefined> {
  if (plan.issues.length) {
    toast(wordReferenceWarning(plan.issues));
    return;
  }
  if (!plan.cited.length) {
    toast('Insert a citation in Quick Word before building a reference list.');
    return;
  }
  if (!isTauriRuntime()) return plan.cited.map((doc, index) => {
    const prefix = numeric ? `[${index + 1}] ` : '';
    const venue = doc.venue.trim() ? ` ${doc.venue}.` : '';
    return `${prefix}${doc.authors_display || doc.citekey} (${doc.year ?? 'n.d.'}). ${doc.title}.${venue}`;
  });
  const result = await desktopStep<[string[], string[]]>('render_library_csl_preview', {
    libraryId, citekeys: plan.cited.map((doc) => doc.citekey), docIds: plan.cited.map((doc) => doc.id), numeric,
  }, 'format the cited references', toast);
  if (!result.ok) return;
  if (result.value[1].length === plan.cited.length) return result.value[1];
  toast('Could not resolve every cited paper. Review the citation keys before trying again.');
}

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
import { escapeHtml } from './html_util';
import { mountOfficeRecovery } from './office_file';
import { OFFICE_WRITERS } from './office_store_lock';
import { editWordBlock, editWordCell, wordCitationPlan } from './office_word_citations';
import { officeInsertion } from './office_citations';

export interface WordPaneContext {
  libraryId: string;
  docs: DocRecord[];
  docModel: WordDocumentModelDto;
  onChange: (next: WordDocumentModelDto) => void;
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

export function insertTextIntoWordModelAtCursor(
  docModel: WordDocumentModelDto,
  snippet: string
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
    editWordCell(target, lastWordCursorState.tableRow, lastWordCursorState.tableCol, `${before}${inserted}${after}`);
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
    editWordBlock(target, `${before}${inserted}${after}`);
    const newCaret = before.length + inserted.length;
    lastWordCursorState.selectionStart = newCaret;
    lastWordCursorState.selectionEnd = newCaret;
  } else {
    docModel.blocks.push({ kind: 'paragraph', text: snippet });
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
  let formatCslOnSave = true;
  let numericStyle = false;
  let cslPreviewLines: string[] = [];

  const render = () => {
    const model = ctx.docModel;
    host.innerHTML = `
      <div class="office-pane-shell">
        <div class="office-toolbar">
          <button class="btn" data-wact="add-h1">+ H1</button>
          <button class="btn" data-wact="add-h2">+ H2</button>
          <button class="btn" data-wact="add-p">+ Para</button>
          <button class="btn" data-wact="add-bullet">+ Bullet</button>
          <button class="btn" data-wact="add-quote">+ Quote</button>
          <button class="btn" data-wact="add-table">+ Table</button>
          <select class="is-132d318 inline-select" data-wact="cite-picker">
            <option value="">+ Cite @key…</option>
            ${ctx.docs
              .map(
                (d) =>
                  `<option value="${escapeHtml(d.citekey)}">@${escapeHtml(d.citekey)} · ${escapeHtml(d.title.slice(0, 26))}</option>`
              )
              .join('')}
          </select>
          <button class="btn" data-wact="csl-preview">CSL Preview</button>
          <button class="btn" data-wact="open-docx">Open .docx</button>
          <button class="btn btn-primary" data-wact="save-docx">Save .docx</button>
          <label class="is-31d4bfe">
            <input type="checkbox" data-wact="toggle-csl" ${formatCslOnSave ? 'checked' : ''} /> Format Citations
          </label>
          <label class="is-63a929f">
            <input type="checkbox" data-wact="toggle-num" ${numericStyle ? 'checked' : ''} /> Numeric
          </label>
        </div>

        <div class="word-paper-scroll">
          <div class="word-paper-page">
            <input class="word-doc-title-input" data-wact="doc-title" value="${escapeHtml(model.title)}" placeholder="Document Title" />
            <div class="word-blocks-list">
              ${model.blocks
                .map((b, idx) => renderWordBlock(b, idx, idx === activeBlockIdx, model.blocks.length))
                .join('')}
            </div>
            ${
              cslPreviewLines.length > 0
                ? `<div class="word-csl-bib-box">
                    <div class="word-csl-bib-title">References (Live Hayagriva CSL 1.0.2 Preview)</div>
                    ${cslPreviewLines.map((l) => `<div class="word-csl-bib-entry">${escapeHtml(l)}</div>`).join('')}
                   </div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    mountOfficeRecovery(host.querySelector<HTMLElement>('.office-pane-shell')!, OFFICE_WRITERS.word, render);
    const titleEl = host.querySelector<HTMLInputElement>('[data-wact="doc-title"]');
    titleEl?.addEventListener('input', () => {
      ctx.docModel.title = titleEl.value;
      ctx.onChange(ctx.docModel);
    });

    const addBlock = (block: WordBlockDto) => {
      ctx.docModel.blocks.splice(activeBlockIdx + 1, 0, block);
      activeBlockIdx += 1;
      lastWordCursorState.blockIdx = activeBlockIdx;
      lastWordCursorState.selectionStart = null;
      lastWordCursorState.selectionEnd = null;
      ctx.onChange(ctx.docModel);
      render();
    };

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

    const citePicker = host.querySelector<HTMLSelectElement>('[data-wact="cite-picker"]');
    citePicker?.addEventListener('change', () => {
      const key = citePicker.value;
      if (!key) return;
      lastWordCursorState.blockIdx = activeBlockIdx;
      insertTextIntoWordModelAtCursor(ctx.docModel, `[@${key}]`);
      activeBlockIdx = lastWordCursorState.blockIdx;
      ctx.onChange(ctx.docModel);
      ctx.onToast(`Inserted citation [@${key}] at cursor in Word document`);
      render();
      const restored = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[data-wblock="${activeBlockIdx}"]`
      );
      if (restored && lastWordCursorState.selectionStart !== null) {
        restored.focus();
        try {
          restored.setSelectionRange(
            lastWordCursorState.selectionStart,
            lastWordCursorState.selectionEnd ?? lastWordCursorState.selectionStart
          );
        } catch {
          // ignore
        }
      }
    });

    host.querySelector<HTMLInputElement>('[data-wact="toggle-csl"]')?.addEventListener('change', (e) => {
      formatCslOnSave = (e.target as HTMLInputElement).checked;
    });
    host.querySelector<HTMLInputElement>('[data-wact="toggle-num"]')?.addEventListener('change', (e) => {
      numericStyle = (e.target as HTMLInputElement).checked;
    });

    host.querySelector('[data-wact="csl-preview"]')?.addEventListener('click', async () => {
      const { keys } = wordCitationPlan(ctx.docModel, ctx.docs, ctx.libraryId);
      if (keys.length === 0) {
        cslPreviewLines = [];
        render();
        ctx.onToast('No linked citations. Use the citation picker to cite a paper from this library.');
        return;
      }
      let desktopFailure = '';
      if (isTauriRuntime()) {
        const res = await desktopStep<[string[], string[]]>(
          'render_library_csl_preview',
          { libraryId: ctx.libraryId, citekeys: keys, numeric: numericStyle },
          'format the bibliography',
          () => {}
        );
        if (res.ok) {
          cslPreviewLines = res.value[1];
          ctx.onToast(`Formatted ${res.value[1].length} CSL bibliography entries via Rust Hayagriva`);
          render();
          return;
        }
        desktopFailure = res.error;
      }
      cslPreviewLines = keys.map((k, i) => {
        const d = ctx.docs.find((x) => x.citekey === k);
        return numericStyle
          ? `[${i + 1}] ${d ? `${d.authors_display} (${d.year}). ${d.title}. ${d.venue}.` : k}`
          : d
            ? `${d.authors_display} (${d.year}). ${d.title}. ${d.venue}.`
            : k;
      });
      ctx.onToast(
        desktopFailure
          ? `The CSL formatter failed (${desktopFailure}). Showing a plain preview of ${cslPreviewLines.length} citation(s) instead.`
          : `Previewed ${cslPreviewLines.length} citation(s) in plain form (the CSL formatter runs in the desktop app)`
      );
      render();
    });

    host.querySelector('[data-wact="open-docx"]')?.addEventListener('click', async () => {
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
        ctx.docModel = loaded;
        activeBlockIdx = 0;
        lastWordCursorState.blockIdx = 0;
        ctx.onChange(loaded);
        ctx.onToast(`Opened Word document: ${loaded.title} (${loaded.blocks.length} blocks)`);
        render();
      }
    });

    host.querySelector('[data-wact="save-docx"]')?.addEventListener('click', async () => {
      const safeName = (ctx.docModel.title || 'Manuscript').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const outPath = await pickNativeSavePath({
        title: 'Save Microsoft Word Document (.docx)',
        defaultPath: `${safeName}.docx`,
        extensions: ['docx'],
      });
      if (!outPath) return;
      const plan = wordCitationPlan(ctx.docModel, ctx.docs, ctx.libraryId);
      let document = plan.document();
      const formatCsl = formatCslOnSave && !plan.protectedText;
      let formatted = formatCsl;
      if (formatCslOnSave && plan.protectedText && plan.keys.length) {
        // Request only verified keys, then format their exact spans on a
        // detached copy. The native writer receives no origins to reinterpret.
        const res = await desktopStep<[string[], string[]]>('render_library_csl_preview', {
          libraryId: ctx.libraryId, citekeys: plan.keys, numeric: numericStyle,
        }, 'format the Word citations', ctx.onToast);
        if (!res.ok) return;
        const [labels, references] = res.value;
        if (labels.length !== plan.keys.length || labels.some((label) => !label.trim()) || !references.length) {
          ctx.onToast('Some linked citations could not be verified. Check the library or turn off Format Citations to save the original text.');
          return;
        }
        document = plan.document(labels, references);
        formatted = true;
      }
      const bytes = await desktopStep<number>('export_word_docx_file', {
        libraryId: ctx.libraryId,
        document,
        formatCsl,
        numeric: numericStyle,
        outputPath: outPath,
      }, 'save the Word file', ctx.onToast);
      if (bytes.ok) {
        ctx.onToast(
          `Saved ${outPath} (${(bytes.value / 1024).toFixed(1)} KB${formatted ? ' · CSL formatted' : ''})`
        );
      }
    });

    // Wire editable text blocks & track cursor position
    host.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('[data-wblock]').forEach((el) => {
      const idx = Number(el.dataset.wblock);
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
          editWordBlock(blk, el.value, officeInsertion.get(event));
          ctx.onChange(ctx.docModel);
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
      el.addEventListener('input', (event) => {
        syncTblCaret();
        const blk = ctx.docModel.blocks[bIdx];
        if (blk && blk.kind === 'table' && blk.rows[rIdx]) {
          editWordCell(blk, rIdx, cIdx, el.value, officeInsertion.get(event));
          ctx.onChange(ctx.docModel);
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
        ctx.onChange(ctx.docModel);
        render();
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-wdel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.wdel);
        if (ctx.docModel.blocks.length <= 1) return;
        ctx.docModel.blocks.splice(idx, 1);
        activeBlockIdx = Math.max(0, Math.min(activeBlockIdx, ctx.docModel.blocks.length - 1));
        lastWordCursorState.blockIdx = activeBlockIdx;
        ctx.onChange(ctx.docModel);
        render();
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-wbold]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.wbold);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'paragraph') {
          blk.bold = !blk.bold;
          ctx.onChange(ctx.docModel);
          render();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-witalic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.witalic);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'paragraph') {
          blk.italic = !blk.italic;
          ctx.onChange(ctx.docModel);
          render();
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
          ctx.onChange(ctx.docModel);
          render();
        }
      });
    });
    host.querySelectorAll<HTMLButtonElement>('[data-waddcol]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.waddcol);
        const blk = ctx.docModel.blocks[idx];
        if (blk && blk.kind === 'table') {
          blk.rows.forEach((r, ri) => r.push(ri === 0 ? `Column ${r.length + 1}` : ''));
          ctx.onChange(ctx.docModel);
          render();
        }
      });
    });
  };

  render();
}



function renderWordBlock(b: WordBlockDto, idx: number, isActive: boolean, totalBlocks = 1): string {
  const activeCls = isActive ? ' active' : '';
  const moveBtns = `
    ${idx > 0 ? `<button aria-label="Move block up" class="word-mini-btn" data-wmove="${idx}:-1" title="Move block up">↑</button>` : ''}
    ${idx < totalBlocks - 1 ? `<button aria-label="Move block down" class="word-mini-btn" data-wmove="${idx}:1" title="Move block down">↓</button>` : ''}
  `;
  if (b.kind === 'heading') {
    const size = b.level === 1 ? '21px' : b.level === 2 ? '17px' : '15px';
    return `
      <div class="word-block-row${activeCls}">
        <span class="word-block-badge">H${b.level}</span>
        <input class="word-block-input" data-wblock="${idx}" style="font-family:var(--font-serif);font-size:${size};font-weight:700;" value="${escapeHtml(b.text)}" />
        <div class="word-block-actions">
          ${moveBtns}
          <button aria-label="Remove block" class="word-mini-btn" data-wdel="${idx}" title="Remove block">×</button>
        </div>
      </div>`;
  }
  if (b.kind === 'paragraph') {
    const weight = b.bold ? '700' : '400';
    const style = b.italic ? 'italic' : 'normal';
    return `
      <div class="word-block-row${activeCls}">
        <span class="word-block-badge">¶</span>
        <textarea class="word-block-textarea" data-wblock="${idx}" rows="3" style="font-weight:${weight};font-style:${style};">${escapeHtml(b.text)}</textarea>
        <div class="word-block-actions">
          ${moveBtns}
          <button class="word-mini-btn${b.bold ? ' on' : ''}" data-wbold="${idx}" title="Bold"><strong>B</strong></button>
          <button class="word-mini-btn${b.italic ? ' on' : ''}" data-witalic="${idx}" title="Italic"><em>I</em></button>
          <button aria-label="Remove" class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
        </div>
      </div>`;
  }
  if (b.kind === 'bullet') {
    return `
      <div class="word-block-row${activeCls}">
        <span class="word-block-badge">•</span>
        <input class="word-block-input" data-wblock="${idx}" value="${escapeHtml(b.text)}" />
        <div class="word-block-actions">
          ${moveBtns}
          <button aria-label="Remove" class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
        </div>
      </div>`;
  }
  if (b.kind === 'quote') {
    return `
      <div class="word-block-row quote${activeCls}">
        <span class="word-block-badge">“”</span>
        <textarea class="is-797cd01 word-block-textarea" data-wblock="${idx}" rows="2">${escapeHtml(b.text)}</textarea>
        <div class="word-block-actions">
          ${moveBtns}
          <button aria-label="Remove" class="word-mini-btn" data-wdel="${idx}" title="Remove">×</button>
        </div>
      </div>`;
  }
  return `
    <div class="word-block-row table-block${activeCls}">
      <div class="is-ac6b381">
        <table class="word-edit-table">
          ${b.rows
            .map(
              (row, rIdx) => `<tr>${row
                .map(
                  (cell, cIdx) =>
                    `<td><input class="word-tbl-input" data-wtbl-block="${idx}" data-wtbl-row="${rIdx}" data-wtbl-col="${cIdx}" style="${rIdx === 0 ? 'font-weight:600;' : ''}" value="${escapeHtml(cell)}" /></td>`
                )
                .join('')}</tr>`
            )
            .join('')}
        </table>
        <div class="is-90237fa">
          <button class="is-4f8a007 btn" data-waddrow="${idx}">+ Add Row</button>
          <button class="is-4f8a007 btn" data-waddcol="${idx}">+ Add Column</button>
        </div>
      </div>
      <div class="word-block-actions">
        ${moveBtns}
        <button aria-label="Remove table" class="word-mini-btn" data-wdel="${idx}" title="Remove table">×</button>
      </div>
    </div>`;
}

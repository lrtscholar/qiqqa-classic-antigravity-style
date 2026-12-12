import type { WordBlockDto, WordDocumentModelDto } from './bridge';
import { html, type SafeHtml } from './html_util';
import { icon } from './icons';
import { canStartOutline, outlineChoices } from './word_outlines';
import { loadResearchLayout } from './research_project';

function editActions(block: WordBlockDto, index: number, length: number) {
  const n = index + 1;
  const title = block.kind === 'table' ? 'table' : 'block';
  return html`<div class="word-block-actions" role="group" aria-label="Edit block ${n}">
    ${index > 0 && html`<button aria-label="Move block ${n} up" class="word-mini-btn" data-wmove="${index}:-1" title="Move up">↑</button>`}
    ${n < length && html`<button aria-label="Move block ${n} down" class="word-mini-btn" data-wmove="${index}:1" title="Move down">↓</button>`}
    ${block.kind === 'paragraph' && html`
      <button class="word-mini-btn" data-wbold="${index}" aria-label="Bold paragraph ${n}" aria-pressed="${String(!!block.bold)}" title="Bold"><strong>B</strong></button>
      <button class="word-mini-btn" data-witalic="${index}" aria-label="Italicize paragraph ${n}" aria-pressed="${String(!!block.italic)}" title="Italic"><em>I</em></button>`}
    ${length > 1 && html`<button aria-label="Remove ${title} ${n}" class="word-mini-btn" data-wdel="${index}" title="Remove ${title}">${icon('trash', 14)}</button>`}
  </div>`;
}

function renderBlock(block: WordBlockDto, index: number, total: number) {
  const actions = editActions(block, index, total);
  const number = index + 1;
  if (block.kind === 'table') {
    return html`<div class="word-block-row table-block" data-word-row="${index}">
      <div class="ww-table">
        <table class="word-edit-table" aria-label="Table in block ${number}"><tbody>
          ${block.rows.map((row, ri) => html`<tr>${row.map((text, ci) => html`<td>
            <textarea aria-label="Table block ${number}, row ${ri + 1}, column ${ci + 1}" class="word-tbl-input" rows="2"
              data-wtbl-block="${index}" data-wtbl-row="${ri}" data-wtbl-col="${ci}">${text}</textarea>
          </td>`)}</tr>`)}
        </tbody></table>
        <div class="ww-cells">
          <button class="rs-button" data-waddrow="${index}" aria-label="Add row to table ${number}">${icon('plus', 14)} Row</button>
          <button class="rs-button" data-waddcol="${index}" aria-label="Add column to table ${number}">${icon('plus', 14)} Column</button>
        </div>
      </div>${actions}
    </div>`;
  }
  const heading = block.kind === 'heading';
  const badge = heading ? `H${block.level}` : block.kind === 'bullet' ? '•' : block.kind === 'quote' ? '“' : '¶';
  const label = heading ? `Heading level ${block.level}, block ${number}`
    : block.kind === 'bullet' ? `Bullet, block ${number}` : block.kind === 'quote' ? `Quotation, block ${number}` : `Paragraph, block ${number}`;
  const style = block.kind === 'paragraph' ? (block.bold ? ' ww-bold' : '') + (block.italic ? ' ww-italic' : '') : '';
  return html`<div class="word-block-row${style}" data-word-row="${index}" data-kind="${block.kind}" data-level="${heading ? block.level : undefined}">
    <span class="word-block-badge" aria-hidden="true">${badge}</span>
    <textarea aria-label="${label}" class="${heading || block.kind === 'bullet' ? 'word-block-input' : 'word-block-textarea'}"
      placeholder="${block.prompt || (heading ? 'Section heading' : block.kind === 'bullet' ? 'List item' :
        block.kind === 'quote' ? 'Add an excerpt' : index === 0 && total === 1 ? 'Start writing, or use an outline below…' : 'Write a paragraph…')}"
      data-wblock="${index}" rows="${heading || block.kind === 'bullet' ? 1 : 3}">${block.text}</textarea>
    ${actions}
  </div>`;
}

export interface WordAppearance {
  format: boolean;
  markerCopy: boolean;
  numeric: boolean;
  canUndo: boolean;
  canUndoOutline: boolean;
  preview: string[];
  desktop: boolean;
}

const blocks = [
  ['h1', 'H1', 'Heading 1'], ['h2', 'H2', 'Heading 2'], ['p', 'Text', 'Paragraph'],
  ['bullet', 'List', 'Bullet'], ['quote', 'Quote', 'Quotation'], ['table', 'Table', 'Table'],
];

export function wordWorkspace(model: WordDocumentModelDto, style: WordAppearance): SafeHtml {
  const { accent, typeSize } = loadResearchLayout();
  return html`<div class="office-pane-shell rs-scope ww-root" data-accent="${accent}" data-type-size="${typeSize}">
    <header class="ww-bar">
      <div class="ww-title"><span>${icon('word', 19)}</span>Quick Word</div>
      <div class="ww-insert" role="group" aria-label="Insert block">
        ${blocks.map(([action, name, title]) => html`<button data-wact="add-${action}" aria-label="Add ${title}" title="Add ${title}">
          ${action === 'quote' && icon('quote', 14)}${action === 'table' && icon('sheet', 14)}${name}
        </button>`)}
      </div>
      <div class="ww-file">
        <button class="rs-button" data-ww-cite>${icon('citations', 16)} Cite</button>
        <button class="rs-button is-quiet" data-wact="csl-preview" title="Preview the cited references">${icon('review', 16)} References</button>
        <button class="rs-button" data-wact="open-docx" aria-label="Open .docx" title="Open .docx">${icon('folder', 16)} <span>Open</span></button>
        <button class="rs-button is-primary" data-wact="save-docx" title="${style.desktop ? 'Save a Word copy' : 'Download a Word copy'}">${icon('export', 15)} Save .docx</button>
        <button class="rs-button is-quiet" data-ww-toggle aria-label="Source panel" title="Source panel" aria-expanded="false">${icon('dock_right', 18)}</button>
      </div>
    </header>
    <div class="ww-grid">
      <div class="word-paper-scroll" aria-label="Document" role="region">
        <div class="word-paper-page">
          <div class="ww-paper-line"><span class="rs-kicker">Manuscript</span>
            ${style.canUndoOutline && html`<button class="rs-button" data-ww-undo-outline>${icon('arrow_left', 14)} Remove outline</button>`}
            ${style.canUndo && html`<button class="rs-button" data-ww-undo>${icon('arrow_left', 14)} Undo removal</button>`}
          </div>
          <textarea aria-label="Document title" class="word-doc-title-input" data-wact="doc-title" rows="1" placeholder="Document title">${model.title}</textarea>
          <div class="word-blocks-list">${model.blocks.map((b, i) => renderBlock(b, i, model.blocks.length))}</div>
          ${canStartOutline(model.blocks) && outlineChoices()}
          ${style.preview.length > 0 && html`<section class="word-csl-bib-box" tabindex="-1" aria-label="Bibliography preview">
            <h2 class="word-csl-bib-title">References</h2>
            <p class="rs-muted">${style.desktop ? 'CSL preview' : 'Plain preview'} · In order of first citation</p>
            ${style.preview.map((line) => html`<p class="word-csl-bib-entry">${line}</p>`)}
          </section>`}
        </div>
      </div>
      <aside aria-label="Manuscript tools" class="ww-panel" hidden></aside>
    </div>
    <footer class="ww-footer">
      <span><span data-ww-count></span> <button class="rs-link" data-ww-warnings hidden></button></span>
      <div class="ww-flags" role="group" aria-label="DOCX export settings">
        <label><input type="checkbox" data-wact="toggle-csl" ${style.format && html`checked`} /> ${style.desktop ? 'Format citations on save' : 'Use plain citations on save'}</label>
        <label data-ww-markers ${style.format && html`hidden`}><input type="checkbox" data-wact="toggle-markers" ${style.markerCopy && html`checked`} />
          Markers only (omit generated labels, locators and unchanged list)</label>
        <label><input type="checkbox" data-wact="toggle-num" ${style.numeric && html`checked`} /> Numeric</label>
      </div>
    </footer>
  </div>`;
}

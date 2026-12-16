import type { WordBlockDto, WordDocumentModelDto } from './bridge';
import { html, setHtml } from './html_util';
import { openStudioModal } from './ui_modal';
import { importedCitationRanges } from './word_citation_plan';
import { loadResearchLayout } from './research_project';

export function importedWordDraft(
  current: WordDocumentModelDto, incoming: WordDocumentModelDto, append: boolean, match: boolean,
) {
  const loaded = structuredClone(incoming);
  if (append && loaded.title) loaded.blocks.unshift({ kind: 'heading', level: 1, text: loaded.title });
  if (!match) for (const block of loaded.blocks) {
    const captured = importedCitationRanges(block);
    if (captured.length) block.captured = captured;
  }
  if (!append) return loaded;
  const blocks = structuredClone(current.blocks);
  const at = blocks.findIndex((b) => b.generatedList);
  blocks.splice(at === -1 ? blocks.length : at, 0, ...loaded.blocks);
  return { ...current, blocks };
}

export function previewWordImport(current: WordDocumentModelDto, incoming: WordDocumentModelDto) {
  if (document.getElementById('ww-open')) return Promise.resolve(undefined);
  const { accent, typeSize } = loadResearchLayout();
  return new Promise<WordDocumentModelDto | undefined>((resolve) => {
    let choice: WordDocumentModelDto | undefined;
    openStudioModal({
      id: 'ww-open', title: 'Open a Word document', width: '570px',
      onClose: () => resolve(choice),
      render: (body, modal) => {
        body.classList.add('rs-scope', 'ww-import');
        body.dataset.accent = accent;
        body.dataset.typeSize = typeSize;
        const first = incoming.blocks.find((b) => b.kind !== 'table' && b.text.trim());
        const count = incoming.blocks.length;
        const heading: WordBlockDto = { kind: 'heading', level: 1, text: incoming.title };
        const hasMarkers = [heading, ...incoming.blocks].some((block) => importedCitationRanges(block).length);
        setHtml(body, html`
          <span class="rs-kicker">${count} ${count === 1 ? 'block' : 'blocks'}</span>
          <h2>${incoming.title || 'Untitled document'}</h2>
          ${first && first.kind !== 'table' && html`<blockquote>${first.text.slice(0, 230)}${first.text.length > 230 ? '…' : ''}</blockquote>`}
          <p>Quick Word imports text and simple tables. Comments, media, layout, change history and some formatting won’t carry over. Your original file stays unchanged.</p>
          ${hasMarkers && html`<label><input type="checkbox" data-ww-resolve> Match [@key] citations and {key} placeholders to this library</label>`}
          <p>Append to <strong>${current.title || 'Untitled document'}</strong> or replace that draft. Save a copy first if you want to keep it separately.</p>
          <div class="rs-actions">
            <button class="rs-button" data-ww-cancel>Cancel</button>
            <button class="rs-button" data-ww-replace>Replace draft</button>
            <button class="rs-button is-primary" data-ww-append>Append to draft</button>
          </div>`);
        const open = (append: boolean) => {
          choice = importedWordDraft(current, incoming, append, !!body.querySelector<HTMLInputElement>('[data-ww-resolve]')?.checked);
          modal.close();
        };
        body.querySelector('[data-ww-cancel]')!.addEventListener('click', modal.close);
        body.querySelector('[data-ww-replace]')!.addEventListener('click', () => open(false));
        body.querySelector('[data-ww-append]')!.addEventListener('click', () => open(true));
      },
    });
  });
}

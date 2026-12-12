// LuceneSearchHelpControl modal (the `?` button next to search boxes).
import { html, setHtml } from './html_util';

// ============================================================================
// LuceneSearchHelpControl Modal (`?` button next to Search boxes)
// ============================================================================

export function openLuceneSearchHelpModal(onRunGroundedQa?: (question: string) => void) {
  document.getElementById('qiqqa-search-help-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-search-help-modal';
  wrap.className = 'qiqqa-modal-backdrop';
  setHtml(wrap, html`
    <div class="is-90e6742 qiqqa-modal-window">
      <div class="qiqqa-modal-titlebar">
        <span>Search this library</span>
        <button class="aug-small-btn" id="qsh-close" aria-label="Close search help" title="Close search help">✕</button>
      </div>
      <div class="is-ac692a4">
        <p class="is-d462248">On Home or with Ask, try a topic, author or a phrase in quotes. Desktop searches the library index and can include related papers. The browser and offline fallback match words and phrases in loaded titles, abstracts, authors and tags. Use the Library filters for advanced conditions.</p>
        <details><summary>Library filters and advanced search</summary>
        <table class="is-81dd85f">
          <tr class="is-55b9e96"><td class="is-b4369f1"><code>"active learning"</code></td><td class="is-b4369f1">Exact phrase match across PDF/EPUB text, BibTeX &amp; annotations.</td></tr>
          <tr class="is-55b9e96"><td class="is-b4369f1"><code>author:ye year:[2020 TO 2025]</code></td><td class="is-b4369f1">Fielded search (<code>title:</code>, <code>author:</code>, <code>year:</code>, <code>tag:</code>, <code>annotation:</code>, <code>bibtex:</code>, <code>comment:</code>) + inclusive <code>[A TO B]</code> / exclusive <code>{A TO B}</code> range.</td></tr>
          <tr class="is-55b9e96"><td class="is-b4369f1"><code>+jurisdiction:MA</code></td><td class="is-b4369f1"><strong>Custom BibTeX Field</strong> search — query any custom field you added in Properties!</td></tr>
          <tr class="is-55b9e96"><td class="is-b4369f1"><code>te?t</code> · <code>optim*</code> · <code>roam~0.8</code></td><td class="is-b4369f1">Wildcards (<code>?</code>, <code>*</code>) and Levenshtein fuzzy similarity (<code>~</code>).</td></tr>
          <tr class="is-55b9e96"><td class="is-b4369f1"><code>"memory model"~5</code> · <code>fsrs^4 sm2</code></td><td class="is-b4369f1">Word proximity window (<code>~N</code>) and term relevance boost (<code>^N</code>).</td></tr>
          <tr class="is-55b9e96"><td class="is-b4369f1"><code>(fsrs OR leitner) AND NOT anki</code></td><td class="is-b4369f1">Boolean operators (<code>AND</code>, <code>OR</code>, <code>NOT</code>, <code>+required</code>, <code>-excluded</code>).</td></tr>
        </table></details>
        ${
          onRunGroundedQa
            ? html`<div class="is-158e3b0">
                <label class="is-a848666" for="qsh-qa-input">Look for passages</label>
                <div class="is-49cd092">
                  <input id="qsh-qa-input" class="is-ef20658" placeholder="Enter a topic or question" />
                  <button class="aug-small-btn primary" id="qsh-qa-run">Ask Library</button>
                </div>
              </div>`
            : ''
        }
      </div>
    </div>
  `);
  document.body.appendChild(wrap);
  const closeHelp = () => {
    window.removeEventListener('keydown', onEscHelp, true);
    wrap.remove();
  };
  const onEscHelp = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeHelp();
    }
  };
  window.addEventListener('keydown', onEscHelp, true);
  wrap.querySelector('#qsh-close')?.addEventListener('click', closeHelp);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) closeHelp();
  });
  const runQa = () => {
    const q = (wrap.querySelector('#qsh-qa-input') as HTMLInputElement | null)?.value.trim() || '';
    closeHelp();
    if (q && onRunGroundedQa) onRunGroundedQa(q);
  };
  wrap.querySelector('#qsh-qa-run')?.addEventListener('click', runQa);
  wrap.querySelector<HTMLInputElement>('#qsh-qa-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runQa();
    }
  });
}

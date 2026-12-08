// LuceneSearchHelpControl modal (the `?` button next to search boxes).

// ============================================================================
// LuceneSearchHelpControl Modal (`?` button next to Search boxes)
// ============================================================================

export function openLuceneSearchHelpModal(onRunGroundedQa?: (question: string) => void) {
  document.getElementById('qiqqa-search-help-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-search-help-modal';
  wrap.className = 'qiqqa-modal-backdrop';
  wrap.innerHTML = `
    <div class="qiqqa-modal-window" style="width:660px;">
      <div class="qiqqa-modal-titlebar">
        <span>Qiqqa Search Query Parser &amp; Hybrid Retrieval Help (Manual Ch. 5)</span>
        <button class="aug-small-btn" id="qsh-close" aria-label="Close search help" title="Close search help">✕</button>
      </div>
      <div style="padding:14px;overflow-y:auto;background:var(--q-surface);line-height:1.5;">
        <p style="margin-top:0;"><strong>Full Qiqqa Query Syntax (Terms, Fields, Wildcards, Fuzzies, Proximity, Ranges &amp; Boosts):</strong></p>
        <table style="width:100%;border-collapse:collapse;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-bottom:12px;">
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>"active learning"</code></td><td style="padding:4px 6px;">Exact phrase match across PDF/EPUB text, BibTeX &amp; annotations.</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>author:ye year:[2020 TO 2025]</code></td><td style="padding:4px 6px;">Fielded search (<code>title:</code>, <code>author:</code>, <code>year:</code>, <code>tag:</code>, <code>annotation:</code>, <code>bibtex:</code>, <code>comment:</code>) + inclusive <code>[A TO B]</code> / exclusive <code>{A TO B}</code> range.</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>+jurisdiction:MA</code></td><td style="padding:4px 6px;"><strong>Custom BibTeX Field</strong> search — query any custom field you added in Properties!</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>te?t</code> · <code>optim*</code> · <code>roam~0.8</code></td><td style="padding:4px 6px;">Wildcards (<code>?</code>, <code>*</code>) and Levenshtein fuzzy similarity (<code>~</code>).</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>"memory model"~5</code> · <code>fsrs^4 sm2</code></td><td style="padding:4px 6px;">Word proximity window (<code>~N</code>) and term relevance boost (<code>^N</code>).</td></tr>
          <tr style="border-bottom:1px solid var(--q-verydark);"><td style="padding:4px 6px;"><code>(fsrs OR leitner) AND NOT anki</code></td><td style="padding:4px 6px;">Boolean operators (<code>AND</code>, <code>OR</code>, <code>NOT</code>, <code>+required</code>, <code>-excluded</code>).</td></tr>
        </table>
        ${
          onRunGroundedQa
            ? `<div style="padding:10px;background:var(--q-light);border:1px solid var(--q-veryverydark);border-radius:4px;">
                <div style="font-weight:700;margin-bottom:4px;">CPU Grounded Extractive Q&amp;A (Tantivy BM25F + Static Vector RRF)</div>
                <div style="display:flex;gap:6px;">
                  <input id="qsh-qa-input" style="flex:1;padding:5px 8px;border:1px solid var(--q-veryverydark);border-radius:3px;" placeholder="Ask a research question across your library..." />
                  <button class="aug-small-btn primary" id="qsh-qa-run">Ask Library</button>
                </div>
              </div>`
            : ''
        }
      </div>
    </div>
  `;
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

// CPU search and research lab. Built-in search combines BM25 keyword ranking with hashed
// word vectors (no neural model is bundled) using Reciprocal Rank Fusion and MMR diversity.
// An optional local model (Ollama / llama.cpp, user-configured) can draft answers, which are
// then checked sentence by sentence against the cited passages (llm_citation_check.ts).
import {
  getShownSearchHit,
  renderEngineAndBenchmarkDrawerHtml,
  renderFactCheckToolHtml,
  renderFeatureCatalogDrawerHtml,
  renderGapRadarToolHtml,
  renderGroundedQaToolHtml,
  renderLocalConnectorDrawerHtml,
  renderSearchToolHtml,
} from './cpu_lab_ui_search';
import { fetchLiveLocalEmbeddingVec } from './cpu_lab_model';
import { buildCorpusPassages } from './cpu_lab_search';
import { loadLabState, saveLabState } from './cpu_lab_state';
import { copyTextToClipboard, ensureCpuAiLabStyles, escapeHtml } from './cpu_lab_styles';
import type { CopilotToolId, CpuSemanticLlmCtx, MatryoshkaDim, RetrievalTaskKind } from './cpu_lab_types';
import {
  renderBriefToolHtml,
  renderGlossaryAndRefsToolHtml,
  renderRelatedWorkToolHtml,
  renderReviewer2ToolHtml,
} from './cpu_lab_ui_tools';
import { wireCpuLabChrome, wireCpuLabConnector } from './cpu_lab_wire_chrome';
import {
  wireCpuLabQaFactAndGapTools,
  wireCpuLabReviewerAndRelatedWork,
  wireCpuLabPaperBrief,
  wireCpuLabGlossary,
} from './cpu_lab_wire_tools';
export { CPU_AI_LAB_FEATURE_CATALOG } from './suite_catalogs';
export { extractAcronymGlossaryFromText, extractReferenceCitationsFromText } from './cpu_lab_extractors';
export { groupSearchHitsByPaper } from './cpu_lab_ui_search';

// Public API: the tools live in the modules above; these re-exports keep existing imports working.
export type { PaperBriefSlotEntry } from './cpu_lab_copilot';
export {
  computePaperMatryoshkaEmbedding,
  formatEmbeddingGemmaTaskPrefix,
  semanticSearchCorpus,
} from './cpu_lab_search';
export type { ExtendedSemanticSearchOpts } from './cpu_lab_search';
export type { BriefSlotId } from './cpu_lab_state';
export type {
  CatalogFeatureItem,
  CopilotToolId,
  CpuSemanticLlmCtx,
  DocPassageInput,
  ExtractedRefItem,
  MatryoshkaDim,
  RetrievalTaskKind,
  SemanticPassageHit,
} from './cpu_lab_types';

export function renderCpuSemanticLlmLabTab(
  container: HTMLElement,
  ctx: CpuSemanticLlmCtx
): void {
  ensureCpuAiLabStyles();
  const state = loadLabState();
  let liveQueryVecOverride: Float32Array | undefined;

  const toolTabs: { id: CopilotToolId; label: string }[] = [
    { id: 'search', label: '1. Semantic Search' },
    { id: 'qa', label: '2. Grounded Q&A' },
    { id: 'fact_check', label: '3. Fact-Checker' },
    { id: 'gaps', label: '4. Research-gap finder' },
    { id: 'reviewer2', label: '5. Draft critique (heuristic)' },
    { id: 'related_work', label: '6. Related-Work Draft' },
    { id: 'brief', label: '7. 7-Slot Paper Brief' },
    { id: 'glossary_refs', label: '8. Glossary & Missing Refs' },
  ];

  const renderAll = (): void => {
    const totalPassages = buildCorpusPassages(ctx.items).length;
    const ramKb = ((totalPassages * state.engine.dim * 4) / 1024).toFixed(1);

    let activeBodyHtml = '';
    switch (state.activeTool) {
      case 'search':
        activeBodyHtml = renderSearchToolHtml(state, ctx, liveQueryVecOverride);
        break;
      case 'qa':
        activeBodyHtml = renderGroundedQaToolHtml(state, ctx);
        break;
      case 'fact_check':
        activeBodyHtml = renderFactCheckToolHtml(state, ctx);
        break;
      case 'gaps':
        activeBodyHtml = renderGapRadarToolHtml(state, ctx);
        break;
      case 'reviewer2':
        activeBodyHtml = renderReviewer2ToolHtml(state, ctx);
        break;
      case 'related_work':
        activeBodyHtml = renderRelatedWorkToolHtml(state, ctx);
        break;
      case 'brief':
        activeBodyHtml = renderBriefToolHtml(state, ctx);
        break;
      case 'glossary_refs':
        activeBodyHtml = renderGlossaryAndRefsToolHtml(state, ctx);
        break;
    }

    container.innerHTML = `
      <div class="cai-root">
        <div class="cai-header">
          <div class="cai-title-wrap">
            <div class="cai-title">
              <span>CPU Semantic &amp; Local LLM Research Copilot Lab</span>
              <span class="cai-badge cai-badge-accent">Local hashed embedding · ${state.engine.dim}d</span>
              <span class="cai-badge">${ctx.items.length} Papers • ${totalPassages} Passages (${ramKb} KB)</span>
            </div>
            <div class="cai-subtitle">
              Search, question-answering and claim checks over your own PDFs, combining keyword matches with on-device vectors. Works offline on your CPU; connect a local Ollama or llama.cpp model if you want model-written answers.
            </div>
          </div>
          <div class="cai-header-actions">
            <button type="button" class="cai-btn ${state.engine.showEngineDrawer ? 'cai-btn-active' : ''}" id="cai-toggle-engine">
              Search engine settings (${state.engine.dim}-number vectors)
            </button>
            <button type="button" class="cai-btn ${state.connector.showConnectorDrawer ? 'cai-btn-active' : ''}" id="cai-toggle-connector">
              ${state.connector.lastStatus === 'online' ? '● ' : ''}Local model connection (optional)
            </button>
            <button type="button" class="cai-btn ${state.showCatalogDrawer ? 'cai-btn-active' : ''}" id="cai-toggle-catalog">
              What this lab can do
            </button>
          </div>
        </div>

        ${state.engine.showEngineDrawer ? renderEngineAndBenchmarkDrawerHtml(state, ctx.items) : ''}
        ${state.connector.showConnectorDrawer ? renderLocalConnectorDrawerHtml(state) : ''}
        ${state.showCatalogDrawer ? renderFeatureCatalogDrawerHtml(state) : ''}

        <div class="cai-nav" role="tablist">
          ${toolTabs
            .map(
              (t) =>
                `<button type="button" role="tab" class="cai-tab-btn ${state.activeTool === t.id ? 'is-active' : ''}" data-tool-tab="${t.id}">${escapeHtml(t.label)}</button>`
            )
            .join('')}
        </div>

        <div id="cai-tool-body" style="display:flex;flex-direction:column;gap:10px;">
          ${activeBodyHtml}
        </div>
      </div>
    `;

    wireEvents();
  };

  const wireEvents = (): void => {
    wireCpuLabChrome({ container, renderAll, state });

    // Engine MRL dimension & sliders
    container.querySelectorAll<HTMLButtonElement>('[data-eng-dim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = Number(btn.dataset.engDim) as MatryoshkaDim;
        if (d === 128 || d === 256 || d === 512 || d === 768) {
          state.engine.dim = d;
          liveQueryVecOverride = undefined;
          saveLabState(state);
          renderAll();
        }
      });
    });
    const taskSel = container.querySelector<HTMLSelectElement>('#cai-eng-task');
    taskSel?.addEventListener('change', () => {
      state.engine.task = taskSel.value as RetrievalTaskKind;
      saveLabState(state);
      renderAll();
    });

    const bindSlider = (id: string, lblId: string, onVal: (v: number) => string): void => {
      const el = container.querySelector<HTMLInputElement>(id);
      const lbl = container.querySelector<HTMLElement>(lblId);
      el?.addEventListener('input', () => {
        const v = Number(el.value);
        if (lbl) lbl.textContent = onVal(v);
      });
      el?.addEventListener('change', () => {
        saveLabState(state);
        renderAll();
      });
    };
    bindSlider('#cai-rng-k1', '#cai-lbl-k1', (v) => {
      state.engine.bm25K1 = v;
      return v.toFixed(2);
    });
    bindSlider('#cai-rng-b', '#cai-lbl-b', (v) => {
      state.engine.bm25B = v;
      return v.toFixed(2);
    });
    bindSlider('#cai-rng-rrf', '#cai-lbl-rrf', (v) => {
      state.engine.rrfK = v;
      return String(v);
    });
    bindSlider('#cai-rng-mmr', '#cai-lbl-mmr', (v) => {
      state.engine.mmrLambda = v;
      return v.toFixed(2);
    });
    wireCpuLabConnector({ container, ctx, renderAll, state });

    // Global Jump to PDF & Copy Citation actions
    container.querySelectorAll<HTMLElement>('[data-jump-doc]').forEach((el) => {
      el.addEventListener('click', () => {
        const docId = el.dataset.jumpDoc;
        const page = Number(el.dataset.jumpPage || '1') || 1;
        if (docId) ctx.onOpenDocAtPage(docId, page);
      });
    });
    container.querySelectorAll<HTMLElement>('[data-copy-cite]').forEach((el) => {
      el.addEventListener('click', () => {
        const txt = el.dataset.copyCite ?? '';
        if (txt) copyTextToClipboard(txt, ctx.onToast, 'Citation');
      });
    });

    // Tool 1: Search wiring
    const runSearchNow = async (): Promise<void> => {
      const inp = container.querySelector<HTMLInputElement>('#cai-search-input');
      const docF = container.querySelector<HTMLSelectElement>('#cai-search-doc-filter');
      const tagF = container.querySelector<HTMLInputElement>('#cai-search-tag-filter');
      const topK = container.querySelector<HTMLSelectElement>('#cai-search-topk');
      if (inp) state.searchQuery = inp.value;
      if (docF) state.searchDocFilterId = docF.value;
      if (tagF) state.searchTagFilter = tagF.value;
      if (topK) state.engine.topK = Number(topK.value) || 10;
      saveLabState(state);
      if (state.connector.enabled && state.connector.useLiveEmbeddings && state.searchQuery.trim()) {
        const vec = await fetchLiveLocalEmbeddingVec(state.connector, state.searchQuery, state.engine.dim);
        liveQueryVecOverride = vec ?? undefined;
      } else {
        liveQueryVecOverride = undefined;
      }
      renderAll();
    };
    container.querySelector('#cai-btn-run-search')?.addEventListener('click', () => void runSearchNow());
    container.querySelector<HTMLInputElement>('#cai-search-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void runSearchNow();
    });
    ['#cai-search-doc-filter', '#cai-search-topk'].forEach((s) =>
      container.querySelector(s)?.addEventListener('change', () => void runSearchNow())
    );
    container.querySelectorAll<HTMLButtonElement>('[data-search-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.searchQuery = btn.dataset.searchPreset ?? '';
        saveLabState(state);
        renderAll();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-hit-note-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.hitNoteIdx || '0');
        const hit = getShownSearchHit(idx);
        if (!hit) return;
        const md = `## Passage Excerpt — @${hit.citekey} (p.${hit.page})\n\n> ${hit.snippet}\n\n- **Source:** ${hit.title} [@${hit.citekey}, p.${hit.page}]\n- **Scores:** Dense=${hit.denseScore}, BM25F=${hit.bm25Score}, RRF=${hit.rrfScore}`;
        if (ctx.onSendToNotes) ctx.onSendToNotes(md, `Excerpt @${hit.citekey} p.${hit.page}`);
        else copyTextToClipboard(md, ctx.onToast, 'Note Markdown');
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-hit-card-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.hitCardIdx || '0');
        const q = state.searchQuery || 'concept search';
        const hit = getShownSearchHit(idx);
        const docObj = hit ? ctx.items.find((it) => it.doc.id === hit.docId)?.doc : undefined;
        if (!hit || !docObj) return;
        const front = `According to @${hit.citekey} (${hit.title}, p.${hit.page}), what is established regarding "${q}"?`;
        const back = `${hit.snippet} [@${hit.citekey}, p.${hit.page}]`;
        if (ctx.onCreateFlashcard) {
          ctx.onCreateFlashcard(docObj, front, back);
          ctx.onToast(`Created a flashcard from @${hit.citekey} p.${hit.page}.`);
        } else {
          copyTextToClipboard(`Q: ${front}\nA: ${back}`, ctx.onToast, 'Flashcard');
        }
      });
    });
    wireCpuLabQaFactAndGapTools({ container, ctx, renderAll, state });
    wireCpuLabReviewerAndRelatedWork({ container, ctx, renderAll, state });
    wireCpuLabPaperBrief({ container, ctx, renderAll, state });
    wireCpuLabGlossary({ container, ctx, renderAll, state });
  };

  renderAll();
}

export * from './cpu_lab_ui_tools';

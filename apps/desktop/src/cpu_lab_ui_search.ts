// Lab UI: drawers and copilot tools 1-4 (search, Q&A, claim check, gap radar).
import {
  analyzeResearchGapsAndQuestions,
  synthesizeGroundedMultiPaperQa,
  verifyManuscriptClaim,
} from './cpu_lab_copilot';
import type { ClaimEvidenceCard, GroundedQaSentence } from './cpu_lab_copilot';
import {
  formatEmbeddingGemmaTaskPrefix,
  runHybridSearchDetailed,
  runMatryoshkaLiveBenchmark,
  safeCitekey,
} from './cpu_lab_search';
import type { CpuAiLabPersistedState } from './cpu_lab_state';
import { escapeHtml, highlightQueryTermsHtml } from './cpu_lab_styles';
import { CATALOG_ITEMS } from './cpu_lab_types';
import type { CpuSemanticLlmCtx, DocPassageInput, SemanticPassageHit } from './cpu_lab_types';
import { checkModelCitations } from './llm_citation_check';
import { html, rawHtml, type SafeHtml } from './html_util';
import { describeVectorSource, type LiveVectorSet } from './cpu_lab_live_embed';
import { BUILT_IN_PROMPT_TEMPLATES, findPromptTemplate, type PromptTemplate } from './cpu_lab_prompts';

/** Model vectors for the current search query, plus a status line (progress or why they are not used). */
export interface LiveSearchStatus {
  set?: LiveVectorSet;
  message?: string;
}
import { CPU_AI_LAB_FEATURE_CATALOG } from './suite_catalogs';

// ============================================================================
// Interactive UI Renderers (Drawers + Copilot Tools 1–4)
// ============================================================================

const OLLAMA_CPU_PRESETS: readonly { model: string; role: string }[] = [
  { model: 'nomic-embed-text', role: 'Embedding model (Apache-2.0, Matryoshka-trained): sets the embedding model tag' },
  { model: 'mxbai-embed-large', role: 'Embedding model (Apache-2.0, Matryoshka-trained): sets the embedding model tag' },
  { model: 'qwen3:0.6b', role: 'Ultra-Fast CPU Chat (400MB)' },
  { model: 'qwen3:1.7b', role: 'Balanced CPU Reasoning' },
  { model: 'gemma4:e2b', role: 'Small Gemma 4 chat model (Apache-2.0)' },
  { model: 'smollm2:360m', role: 'Instant Sub-Second CPU' },
];

export function renderEngineAndBenchmarkDrawerHtml(
  state: CpuAiLabPersistedState,
  items: DocPassageInput[]
): string {
  const benchRows = runMatryoshkaLiveBenchmark(
    state.searchQuery || state.qaQuestion || state.factClaim,
    items
  );
  const eng = state.engine;
  return `
    <div class="cai-drawer">
      <div class="cai-row-between">
        <strong title="Hashed Matryoshka-style vectors with task prefixes; ranking blends BM25F keyword scores and vector similarity (RRF), with MMR diversity.">Search engine settings: on-device vectors plus keyword ranking</strong>
        <span class="cai-badge cai-badge-accent">Vector size: ${eng.dim} numbers (${eng.dim * 4} bytes each)</span>
      </div>
      <div class="cai-row">
        <div>
          <div class="cai-muted" title="Smaller vectors are faster and use less memory; larger ones rank more precisely.">Vector size (smaller = faster)</div>
          <div class="cai-row" style="margin-top:4px;">
            ${([128, 256, 512, 768] as const)
              .map(
                (d) =>
                  `<button type="button" class="cai-btn cai-btn-sm ${eng.dim === d ? 'cai-btn-primary' : ''}" data-eng-dim="${d}">${d}d (${d * 4}B)</button>`
              )
              .join('')}
          </div>
        </div>
        <div>
          <div class="cai-muted" title="A short prefix tells the encoder what kind of search you are running.">Search purpose</div>
          <select class="cai-select" id="cai-eng-task" style="width:auto;min-width:245px;margin-top:4px;">
            <option value="search" ${eng.task === 'search' ? 'selected' : ''}>task: search result | query: …</option>
            <option value="qa" ${eng.task === 'qa' ? 'selected' : ''}>task: question answering | query: …</option>
            <option value="fact_check" ${eng.task === 'fact_check' ? 'selected' : ''}>task: fact verification | query: …</option>
            <option value="clustering" ${eng.task === 'clustering' ? 'selected' : ''}>task: clustering | query: …</option>
          </select>
        </div>
      </div>
      <div class="cai-row">
        <div class="cai-slider-group">
          <label><span title="BM25F k1: how quickly repeated words stop adding to a match">Repeated-word weight (k1)</span><span id="cai-lbl-k1">${eng.bm25K1.toFixed(2)}</span></label>
          <input type="range" id="cai-rng-k1" min="0.5" max="3.0" step="0.05" value="${eng.bm25K1}" />
        </div>
        <div class="cai-slider-group">
          <label><span title="BM25F b: how much long passages are penalised">Long-passage penalty (b)</span><span id="cai-lbl-b">${eng.bm25B.toFixed(2)}</span></label>
          <input type="range" id="cai-rng-b" min="0" max="1" step="0.05" value="${eng.bm25B}" />
        </div>
        <div class="cai-slider-group">
          <label><span title="Reciprocal Rank Fusion k: how evenly keyword and vector rankings are blended">Blend keyword + vector (k)</span><span id="cai-lbl-rrf">${eng.rrfK}</span></label>
          <input type="range" id="cai-rng-rrf" min="10" max="120" step="5" value="${eng.rrfK}" />
        </div>
        <div class="cai-slider-group">
          <label><span title="Maximal Marginal Relevance: 1 = pure relevance, lower = more varied results">Relevance vs. variety</span><span id="cai-lbl-mmr">${eng.mmrLambda.toFixed(2)}</span></label>
          <input type="range" id="cai-rng-mmr" min="0" max="1" step="0.05" value="${eng.mmrLambda}" />
        </div>
      </div>
      <div>
        <div class="cai-muted" style="margin-bottom:4px;">Speed and memory at each vector size, measured on your library</div>
        <table class="cai-table">
          <thead>
            <tr>
              <th>Vector size</th>
              <th>Bytes per paper chunk</th>
              <th>Compressed (int8)</th>
              <th>Memory for library</th>
              <th>Search time</th>
              <th title="Share of the top-5 results that match the full 768-number vectors">Top-5 agreement</th>
              <th title="Cosine similarity between compressed and full vectors">Compression accuracy</th>
            </tr>
          </thead>
          <tbody>
            ${benchRows
              .map(
                (r) => `
              <tr>
                <td><strong>${r.dim}d</strong> ${r.dim === eng.dim ? '<span class="cai-badge cai-badge-accent">Active</span>' : ''}</td>
                <td class="cai-mono">${r.bytesPerVec} B</td>
                <td class="cai-mono">${r.int8BytesPerVec} B (4× smaller)</td>
                <td class="cai-mono">${r.totalFp32Kb} KB</td>
                <td class="cai-mono">${r.latencyMs} ms/query</td>
                <td><strong>${r.recallVs768Pct}%</strong></td>
                <td>${r.int8CosineFidelityPct}%</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function renderLocalConnectorDrawerHtml(state: CpuAiLabPersistedState): string {
  const c = state.connector;
  const statusBadge =
    c.lastStatus === 'online'
      ? `<span class="cai-badge cai-badge-accent">● Connected (${c.lastPingMs ?? 0}ms)</span>`
      : `<span class="cai-badge">○ Not connected: built-in search only</span>`;

  return `
    <div class="cai-drawer">
      <div class="cai-row-between">
        <strong>Optional local model (Ollama, llama.cpp server or LM Studio on this computer)</strong>
        ${statusBadge}
      </div>
      <div class="cai-grid-3">
        <div>
          <label class="cai-muted">Local Runtime Protocol</label>
          <select class="cai-select" id="cai-conn-provider" style="margin-top:4px;">
            <option value="ollama" ${c.provider === 'ollama' ? 'selected' : ''}>Ollama Local CPU (127.0.0.1:11434)</option>
            <option value="openai_compat" ${c.provider === 'openai_compat' ? 'selected' : ''}>OpenAI-compatible: llama.cpp server / LM Studio (127.0.0.1:8080/v1)</option>
          </select>
        </div>
        <div>
          <label class="cai-muted">Endpoint Base URL</label>
          <input type="text" class="cai-input cai-mono" id="cai-conn-url" value="${escapeHtml(c.endpointUrl)}" style="margin-top:4px;" />
        </div>
        <div>
          <label class="cai-muted">Chat / Copilot Model Tag</label>
          <input type="text" class="cai-input cai-mono" id="cai-conn-chat-model" value="${escapeHtml(c.chatModel)}" style="margin-top:4px;" />
        </div>
      </div>
      <div class="cai-grid-3">
        <div>
          <label class="cai-muted">Embedding Model Tag</label>
          <input type="text" class="cai-input cai-mono" id="cai-conn-embed-model" value="${escapeHtml(c.embedModel)}" style="margin-top:4px;" />
        </div>
        <div>
          <label class="cai-muted">CPU Threads / Context Window</label>
          <div class="cai-row" style="margin-top:4px;flex-wrap:nowrap;">
            <input type="number" class="cai-input" id="cai-conn-threads" min="1" max="64" value="${c.cpuThreads}" title="CPU Threads" />
            <select class="cai-select" id="cai-conn-ctx">
              ${[1024, 2048, 4096, 8192]
                .map((n) => `<option value="${n}" ${c.contextLength === n ? 'selected' : ''}>${n} ctx</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div>
          <label class="cai-muted">Temperature (${c.temperature.toFixed(2)}) &amp; Live Flags</label>
          <div class="cai-row" style="margin-top:6px;">
            <label style="display:flex;align-items:center;gap:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));cursor:pointer;">
              <input type="checkbox" id="cai-conn-enabled" ${c.enabled ? 'checked' : ''} /> Use the local model
            </label>
            <label style="display:flex;align-items:center;gap:4px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));cursor:pointer;">
              <input type="checkbox" id="cai-conn-live-emb" ${c.useLiveEmbeddings ? 'checked' : ''} /> Search with the embedding model
            </label>
          </div>
        </div>
      </div>
      <div class="cai-row-between">
        <div class="cai-row">
          <span class="cai-muted">1-Click CPU Presets:</span>
          ${OLLAMA_CPU_PRESETS.map(
            (p) =>
              `<button type="button" class="cai-chip" data-model-preset="${escapeHtml(p.model)}" title="${escapeHtml(p.role)}">${escapeHtml(p.model)}</button>`
          ).join('')}
          ${c.discoveredModels
            .slice(0, 6)
            .map(
              (m) =>
                `<button type="button" class="cai-chip" data-model-preset="${escapeHtml(m)}">Discovered: ${escapeHtml(m)}</button>`
            )
            .join('')}
        </div>
        <button type="button" class="cai-btn cai-btn-primary" id="cai-btn-ping-endpoint">Test Local CPU Endpoint</button>
      </div>
      <div class="cai-muted" id="cai-conn-status-msg">${escapeHtml(c.lastStatusMsg)}</div>
    </div>
  `;
}

export function renderFeatureCatalogDrawerHtml(state: CpuAiLabPersistedState): string {
  const q = state.catalogFilter.trim().toLowerCase();
  const filtered = q
    ? CATALOG_ITEMS.filter(
        (f) =>
          f.title.toLowerCase().includes(q) ||
          f.category.toLowerCase().includes(q) ||
          f.id.toLowerCase().includes(q)
      )
    : CATALOG_ITEMS;

  return `
    <div class="cai-drawer">
      <div class="cai-row-between">
        <strong>Implemented CPU Semantic &amp; Copilot Feature Catalog (${filtered.length} / ${CPU_AI_LAB_FEATURE_CATALOG.length} Interactive Features)</strong>
        <input type="text" class="cai-input" id="cai-catalog-filter" placeholder="Filter 56 CPU AI features..." value="${escapeHtml(state.catalogFilter)}" style="max-width:260px;" />
      </div>
      <div class="cai-grid-3" style="max-height:240px;overflow-y:auto;">
        ${filtered
          .map(
            (f, idx) => `
          <div class="cai-card" style="padding:8px 10px;gap:4px;">
            <div class="cai-row-between">
              <span class="cai-badge">${escapeHtml(f.category)}</span>
              ${
                f.tool
                  ? `<button type="button" class="cai-btn cai-btn-sm" data-jump-feature-tool="${f.tool}">Open</button>`
                  : ''
              }
            </div>
            <div style="font-weight:600;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${idx + 1}. ${escapeHtml(f.title)}</div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderSearchToolHtml(
  state: CpuAiLabPersistedState,
  ctx: CpuSemanticLlmCtx,
  live?: LiveSearchStatus
): string {
  const defaultQuery =
    state.searchQuery ||
    (ctx.items[0] ? `${ctx.items[0].doc.title.split(/\s+/).slice(0, 5).join(' ')}` : 'endogeneity instrumental variable');

  const detailed = runHybridSearchDetailed(defaultQuery, ctx.items, {
    dim: state.engine.dim,
    task: state.engine.task,
    mmrLambda: state.engine.mmrLambda,
    topK: state.engine.topK,
    bm25K1: state.engine.bm25K1,
    bm25B: state.engine.bm25B,
    rrfK: state.engine.rrfK,
    docFilterId: state.searchDocFilterId,
    tagFilter: state.searchTagFilter,
    liveVectors: live?.set && live.set.query === defaultQuery ? live.set : undefined,
  });
  const liveSet = detailed.denseSource === 'model' ? live?.set : undefined;
  const vectorNote = describeVectorSource(liveSet, state.engine.dim);

  const maxBm25 = Math.max(1e-6, ...detailed.hits.map((h) => h.bm25Score));
  const maxRrf = Math.max(1e-6, ...detailed.hits.map((h) => h.rrfScore));
  const grouped = groupSearchHitsByPaper(detailed.hits);
  shownSearchHits = [...grouped.papers, ...grouped.titleOnly];

  const sampleChips = [
    'endogeneity and instrumental variable identification',
    'spaced repetition memory decay forgetting curve',
    'document layout analysis multi-column reading order',
    'grounded generation citation verification faithfulness',
  ];

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row" style="flex-wrap:nowrap;">
        <input type="text" class="cai-input" id="cai-search-input" aria-label="Semantic search query" placeholder="Search by concept, research question, mechanism, or terminology..." value="${escapeHtml(state.searchQuery || defaultQuery)}" />
        <button type="button" class="cai-btn cai-btn-primary" id="cai-btn-run-search">Hybrid Search</button>
      </div>
      <div class="cai-row-between">
        <div class="cai-row">
          <span class="cai-muted">Concept Queries:</span>
          ${sampleChips
            .map(
              (ch) => `<button type="button" class="cai-chip" data-search-preset="${escapeHtml(ch)}">${escapeHtml(ch)}</button>`
            )
            .join('')}
        </div>
        <div class="cai-row">
          <select class="cai-select" id="cai-search-doc-filter" style="width:auto;max-width:210px;">
            <option value="all">All Papers (${ctx.items.length})</option>
            ${ctx.items
              .map(
                (it) =>
                  `<option value="${escapeHtml(it.doc.id)}" ${state.searchDocFilterId === it.doc.id ? 'selected' : ''}>@${escapeHtml(safeCitekey(it.doc))} — ${escapeHtml(it.doc.title.slice(0, 32))}</option>`
              )
              .join('')}
          </select>
          <input type="text" class="cai-input" id="cai-search-tag-filter" aria-label="Filter by tag" placeholder="Filter tag..." value="${escapeHtml(state.searchTagFilter)}" style="width:120px;" />
          <select class="cai-select" id="cai-search-topk" style="width:auto;">
            ${[5, 10, 15, 25]
              .map((k) => `<option value="${k}" ${state.engine.topK === k ? 'selected' : ''}>Top-${k}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      <div class="cai-row-between cai-muted">
        <span id="cai-search-vector-note" title="${liveSet ? 'Query and passages were embedded by the same local model.' : `Search purpose prefix: ${escapeHtml(formatEmbeddingGemmaTaskPrefix(state.engine.task).trim())}`}">Searched <strong>${detailed.totalPassages}</strong> passages in <strong>${detailed.elapsedMs} ms</strong> with keywords (BM25) plus ${escapeHtml(vectorNote)}${live?.message ? ` <strong id="cai-live-msg">${escapeHtml(live.message)}</strong>` : ''}</span>
        <span>${detailed.queryConcepts.length > 0 ? `Also searched for related terms: <strong>${escapeHtml(detailed.queryConcepts.join(' • '))}</strong>` : 'Matched on word stems, word fragments and vector similarity'}</span>
      </div>
    </div>

    ${
      detailed.hits.length === 0
        ? `<div class="cai-card"><div class="cai-muted">No passage matched these words closely enough. Try other words, clear the filters, or add papers to your library.</div></div>`
        : (() => {
          const card = (h: (typeof grouped.papers)[number], idx: number) => {
              const densePct = Math.round(Math.min(100, h.denseScore * 100));
              const bm25Pct = Math.round(Math.min(100, (h.bm25Score / maxBm25) * 100));
              const rrfPct = Math.round(Math.min(100, (h.rrfScore / maxRrf) * 100));
              return `
          <div class="cai-card">
            <div class="cai-row-between">
              <div class="cai-row">
                <span class="cai-badge cai-badge-accent">#${idx + 1}</span>
                <strong>${escapeHtml(h.title)}</strong>
                <span class="cai-badge cai-mono">@${escapeHtml(h.citekey)}</span>
                <span class="cai-badge">p.${h.page}</span>
              </div>
              <div class="cai-row">
                <button type="button" class="cai-btn cai-btn-sm cai-btn-primary" data-jump-doc="${escapeHtml(h.docId)}" data-jump-page="${h.page}" data-jump-quote="${escapeHtml(h.snippet)}" title="Open p.${h.page} and mark this passage">Jump to PDF p.${h.page}</button>
                <button type="button" class="cai-btn cai-btn-sm" data-copy-cite="[@${escapeHtml(h.citekey)}, p.${h.page}]">Copy [@citekey]</button>
                <button type="button" class="cai-btn cai-btn-sm" data-hit-note-idx="${idx}">Send to Note</button>
                <button type="button" class="cai-btn cai-btn-sm" data-hit-card-idx="${idx}">+ Flashcard</button>
                <button type="button" class="cai-btn cai-btn-sm" data-hit-clip-idx="${idx}" title="Add this passage to the Clipboard Stack">+ Clip</button>
              </div>
            </div>
            ${h.passageMatched === false ? '<div class="cai-muted" style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin:2px 0;">Matched on the paper\'s title or tags; this passage does not itself contain your search words.</div>' : ''}
            <div class="cai-quote-box">${highlightQueryTermsHtml(h.snippet, defaultQuery)}</div>
            <div class="cai-score-bars">
              <div>
                <div class="cai-row-between cai-muted">${
                  liveSet
                    ? `<span title="Cosine similarity of ${liveSet.dims}-number embeddings from ${escapeHtml(liveSet.model)} (0 to 1). Neural models give unrelated text fairly high values too, so compare results with each other.">Meaning match (${escapeHtml(liveSet.model)})</span>`
                    : `<span title="Cosine similarity of ${state.engine.dim}-number hashed bag-of-words vectors (0 to 1). This measures shared words and word pieces, not meaning.">Word-vector match</span>`
                }<span class="cai-mono">${h.denseScore.toFixed(3)}</span></div>
                <div class="cai-bar-track"><div class="cai-bar-fill" style="width:${densePct}%;"></div></div>
              </div>
              <div>
                <div class="cai-row-between cai-muted"><span title="BM25F keyword score. Bars are scaled to the best result in this list.">Keyword match</span><span class="cai-mono">${h.bm25Score.toFixed(2)}</span></div>
                <div class="cai-bar-track"><div class="cai-bar-fill-alt" style="width:${bm25Pct}%;"></div></div>
              </div>
              <div>
                <div class="cai-row-between cai-muted"><span title="Reciprocal Rank Fusion (RRF) of the keyword and word-vector rankings. The bar is scaled to the best result in this list.">Rank-fusion score (bar: share of top result)</span><span class="cai-mono">RRF ${h.rrfScore.toFixed(4)}</span></div>
                <div class="cai-bar-track"><div class="cai-bar-fill" style="width:${rrfPct}%;"></div></div>
              </div>
            </div>
            ${
              h.matchedConcepts.length > 0
                ? `<div class="cai-row">${h.matchedConcepts
                    .map((mc) => `<span class="cai-badge">⇄ ${escapeHtml(mc)}</span>`)
                    .join('')}</div>`
                : ''
            }
            ${h.morePassages > 0 ? `<div class="cai-muted">${h.morePassages} more matching passage${h.morePassages === 1 ? '' : 's'} in this paper. Filter to this paper to see them.</div>` : ''}
          </div>`;
          };
          const main = grouped.papers.map((h, i) => card(h, i)).join('');
          const off = grouped.papers.length;
          const extra = grouped.titleOnly.length
            ? `<details class="cai-card"><summary>${grouped.titleOnly.length} paper${grouped.titleOnly.length === 1 ? '' : 's'} matched only on title or tags (no matching passage)</summary>${grouped.titleOnly.map((h, i) => card(h, off + i)).join('')}</details>`
            : '';
          return (main || '<div class="cai-card"><div class="cai-muted">No passage contains these words; see the title and tag matches below.</div></div>') + extra;
        })()
    }
  `;
}

/**
 * One card per paper: its best passage, plus a count of its other matching passages. Papers that
 * matched only on their title or tags are kept apart so they do not crowd out real passage matches.
 */
export function groupSearchHitsByPaper<T extends { docId: string; passageMatched?: boolean }>(
  hits: T[]
): { papers: (T & { morePassages: number })[]; titleOnly: (T & { morePassages: number })[] } {
  const byDoc = new Map<string, T[]>();
  for (const h of hits) {
    const list = byDoc.get(h.docId) ?? [];
    list.push(h);
    byDoc.set(h.docId, list);
  }
  const papers: (T & { morePassages: number })[] = [];
  const titleOnly: (T & { morePassages: number })[] = [];
  for (const list of byDoc.values()) {
    const matched = list.filter((h) => h.passageMatched !== false);
    const best = matched[0] ?? list[0];
    const entry = { ...best, morePassages: (matched.length || list.length) - 1 };
    if (matched.length > 0) papers.push(entry);
    else titleOnly.push(entry);
  }
  return { papers, titleOnly };
}

function renderPromptTemplateRowHtml(state: CpuAiLabPersistedState): SafeHtml {
  const opt = (t: PromptTemplate): SafeHtml =>
    html`<option value="${t.id}" ${state.qaTemplateId === t.id ? rawHtml('selected') : ''}>${t.name}</option>`;
  const current = findPromptTemplate(state.promptTemplates, state.qaTemplateId);
  return html`
      <div class="cai-row" style="align-items:flex-end;">
        <label class="cai-muted" for="cai-qa-template">Prompt template</label>
        <select class="cai-select" id="cai-qa-template" style="width:auto;max-width:280px;">
          <option value="">None (type your own)</option>
          <optgroup label="Built in">${BUILT_IN_PROMPT_TEMPLATES.map(opt)}</optgroup>
          ${state.promptTemplates.length ? html`<optgroup label="Yours">${state.promptTemplates.map(opt)}</optgroup>` : ''}
        </select>
        ${current && !current.builtIn ? html`<button type="button" class="cai-btn cai-btn-sm" id="cai-btn-tpl-delete" title="Delete the template “${current.name}”">Delete template</button>` : ''}
        <details class="cai-tpl-save">
          <summary class="cai-btn cai-btn-sm">Save as template…</summary>
          <div class="cai-row" style="margin-top:6px;">
            <input type="text" class="cai-input" id="cai-tpl-name" aria-label="Template name" placeholder="Template name" style="width:200px;" />
            <button type="button" class="cai-btn cai-btn-sm cai-btn-primary" id="cai-btn-tpl-save">Save</button>
          </div>
        </details>
      </div>
      <label class="cai-muted" for="cai-qa-instr">Extra instructions for the local model (optional; the cite-every-sentence rule always applies)</label>
      <textarea class="cai-textarea" id="cai-qa-instr" rows="2" placeholder="e.g. Answer in a table with one row per paper.">${state.qaInstructions}</textarea>`;
}

/** The search results currently on screen, in the order of their buttons' indexes. */
let shownSearchHits: SemanticPassageHit[] = [];

export function renderGroundedQaToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
  const defaultQ =
    state.qaQuestion || 'What primary methodological mechanisms, empirical gains, and limitations are established across these papers?';
  const { sentences } = synthesizeGroundedMultiPaperQa(defaultQ, ctx.items, state.engine);

  const groupedSections: GroundedQaSentence['section'][] = [
    'Direct Synthesis',
    'Mechanism & Methodology',
    'Empirical Findings',
    'Boundary Caveats',
  ];

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row-between">
        <strong>Multi-paper Q&amp;A from cited passages</strong>
        <span class="cai-badge cai-badge-accent">Each answer line quotes a passage from your library</span>
      </div>
      <div class="cai-row">
        <input type="text" class="cai-input" id="cai-qa-input" aria-label="Question for your library" style="flex:1 1 260px;min-width:0;" placeholder="Ask a cross-paper synthesis question..." value="${escapeHtml(state.qaQuestion || defaultQ)}" />
        <button type="button" class="cai-btn cai-btn-primary" id="cai-btn-run-qa">Synthesize Answer</button>
        <button type="button" class="cai-btn" id="cai-btn-qa-llm" title="${state.connector.enabled ? `Ask ${escapeHtml(state.connector.chatModel)} to write an answer from these passages; it streams in and each sentence is then checked` : 'Turn on the local model under Local model connection first'}">Ask local model</button>
        <button type="button" class="cai-btn" id="cai-btn-qa-export">Export Answer to Obsidian Note</button>
      </div>
      ${renderPromptTemplateRowHtml(state)}
    </div>

    ${
      state.qaLlmOverride
        ? `<div class="cai-card">
            <div class="cai-row-between">
              <strong>Local model answer (${escapeHtml(state.connector.chatModel)}): check each sentence</strong>
              <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-clear-qa-llm">Dismiss model answer</button>
            </div>
            ${(() => {
              const given = synthesizeGroundedMultiPaperQa(state.qaQuestion, ctx.items, state.engine).hits.slice(0, 6).map((h) => ({ citekey: h.citekey, page: h.page, snippet: h.snippet }));
              const checks = checkModelCitations(state.qaLlmOverride, given);
              const label: Record<string, string> = {
                supported: '✓ Words match the cited passage',
                weak: '⚠ Cited passage does not say this',
                'unknown-source': '✗ Cites a passage the model was not given',
                'no-citation': '✗ No citation',
              };
              const ok = checks.filter((c) => c.status === 'supported').length;
              return `<p class="cai-muted">${ok} of ${checks.length} sentence(s) share most of their words with the passage they cite. Word overlap is a first check, not proof: read the passage before you rely on a sentence.</p>
                <ol class="cai-llm-checks">${checks
                  .map((c) => `<li class="cai-llm-check is-${c.status}"><span>${escapeHtml(c.sentence)}</span> <span class="cai-badge">${label[c.status]}${c.status === 'supported' || c.status === 'weak' ? ` (${c.overlapPct}%)` : ''}</span></li>`)
                  .join('')}</ol>`;
            })()}
          </div>`
        : ''
    }

    ${
      sentences.length === 0
        ? `<div class="cai-card"><div class="cai-muted">Add documents to your library to generate grounded multi-paper answers.</div></div>`
        : groupedSections
            .map((sec) => {
              const rows = sentences.filter((s) => s.section === sec);
              if (rows.length === 0) return '';
              return `
          <div class="cai-card">
            <strong>${escapeHtml(sec)}</strong>
            ${rows
              .map(
                (r) => `
              <div class="cai-card cai-card-alt" style="padding:9px 11px;">
                <div>
                  ${escapeHtml(r.statement.replace(/\s*\[@[^\]]+\]\.$/, ''))}
                  <button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(r.docId)}" data-jump-page="${r.page}" data-jump-quote="${escapeHtml(r.verbatimQuote)}" title="Open p.${r.page} and mark the quoted sentence">[@${escapeHtml(r.citekey)}, p.${r.page}]</button>.
                </div>
                <div class="cai-row-between">
                  <span class="cai-badge cai-badge-accent">✓ ${escapeHtml(r.verificationKind)} (${r.overlapPct}%)</span>
                  <span class="cai-row"><span class="cai-muted">Source: ${escapeHtml(r.title)}</span><button type="button" class="cai-btn cai-btn-sm" data-qa-clip="${escapeHtml(r.docId)}" data-qa-clip-page="${r.page}" data-qa-clip-key="${escapeHtml(r.citekey)}" data-qa-clip-text="${escapeHtml(r.verbatimQuote)}" title="Add this quote to the Clipboard Stack">+ Clip</button></span>
                </div>
                <div class="cai-muted" style="font-style:italic;">“${escapeHtml(r.verbatimQuote)}”</div>
              </div>`
              )
              .join('')}
          </div>`;
            })
            .join('')
    }
  `;
}

export function renderFactCheckToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
  const fallbackClaim =
    state.factClaim ||
    (ctx.items[0]?.doc.abstract_text
      ? ctx.items[0].doc.abstract_text.split(/(?<=[.!?])\s+/)[0] ?? ''
      : 'Instrumental variables eliminate unobserved confounding bias without requiring exclusion assumptions.');

  const res = verifyManuscriptClaim(fallbackClaim, ctx.items, state.engine);

  const renderCol = (
    heading: string,
    badgeTxt: string,
    cards: ClaimEvidenceCard[]
  ): string => `
    <div class="cai-card">
      <div class="cai-row-between">
        <strong>${escapeHtml(heading)}</strong>
        <span class="cai-badge">${cards.length} ${escapeHtml(badgeTxt)}</span>
      </div>
      ${
        cards.length === 0
          ? `<div class="cai-muted">None detected in current library.</div>`
          : cards
              .map(
                (c) => `
            <div class="cai-card cai-card-alt" style="padding:8px 10px;">
              <div class="cai-row-between">
                <button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(c.docId)}" data-jump-page="${c.page}" data-jump-quote="${escapeHtml(c.quote)}" title="Open p.${c.page} and mark the quoted sentence">@${escapeHtml(c.citekey)} (p.${c.page})</button>
                <span class="cai-badge" title="Share of the claim's key words that appear in the quoted sentence. It measures word overlap, not how likely the stance is right.">${c.claimTermPct}% of claim words</span>
              </div>
              <div style="font-weight:600;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${escapeHtml(c.title)}</div>
              <div class="cai-quote-box">“${escapeHtml(c.quote)}”</div>
              <div class="cai-muted">${escapeHtml(c.rationale)}</div>
            </div>`
              )
              .join('')
      }
    </div>
  `;

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row-between">
        <strong>Claim Verification &amp; Manuscript Fact-Checker</strong>
        <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-export-fact">Export Fact-Check Report to Notes</button>
      </div>
      <textarea class="cai-textarea" id="cai-fact-input" aria-label="Claim to check" style="min-height:66px;" placeholder="Paste a manuscript sentence or empirical claim to verify against your entire library...">${escapeHtml(fallbackClaim)}</textarea>
      <div class="cai-row-between">
        <span class="cai-muted">Finds the closest passage in each paper, scores it by how many of the claim's key words it shares, and sorts it by cue words (however, not, fails…). That is a heuristic, not a reading of the argument: always read the quote. "Ask local model" lets your own model judge each passage.</span>
        <div class="cai-row">
          <button type="button" class="cai-btn" id="cai-btn-fact-llm" title="${state.connector.enabled ? `Ask ${escapeHtml(state.connector.chatModel)} whether each passage supports or contradicts the claim` : 'Turn on the local model under Local model connection first'}">Ask local model</button>
          <button type="button" class="cai-btn cai-btn-primary" id="cai-btn-run-fact">Verify Claim Across Library</button>
        </div>
      </div>
    </div>

    ${
      res.calibratedRewrite
        ? `<div class="cai-card">
            <div class="cai-row-between">
              <strong title="Built from the sorting below. Check the quotes before you use it.">Draft sentence with balanced citations</strong>
              <button type="button" class="cai-btn cai-btn-sm" data-copy-cite="${escapeHtml(res.calibratedRewrite)}">Copy Rewrite</button>
            </div>
            <div class="cai-quote-box">${escapeHtml(res.calibratedRewrite)}</div>
          </div>`
        : ''
    }

    ${
      state.factLlmReport && state.factLlmClaim === fallbackClaim
        ? `<div class="cai-card">
            <div class="cai-row-between">
              <strong>Local model's judgement (${escapeHtml(state.connector.chatModel)})</strong>
              <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-clear-fact-llm">Dismiss</button>
            </div>
            <p class="cai-muted">Written by your local model from the numbered passages below. Models misread passages too: check each verdict against its quote.</p>
            <div class="cai-quote-box" style="white-space:pre-wrap;">${escapeHtml(state.factLlmReport)}</div>
          </div>`
        : ''
    }

    <div class="cai-grid-3">
      ${renderCol('✓ Supporting Evidence', 'papers', res.supporting)}
      ${renderCol('⚡ Contrasting / Boundary Conditions', 'papers', res.contrasting)}
      ${renderCol('∅ No Direct Evidence Found', 'papers', res.noDirect)}
    </div>
  `;
}

export function renderGapRadarToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
  const analysis = analyzeResearchGapsAndQuestions(ctx.items, state.gapSelectedDocIds, state.gapFocusQuery);

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row-between">
        <strong>Research Gap, Limitations &amp; Future-Work Radar</strong>
        <div class="cai-row">
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-gap-send-notes">Export RQs &amp; Gaps to Notes</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-gap-send-matrix">Send Limitations to Matrix</button>
        </div>
      </div>
      <div class="cai-row" style="flex-wrap:nowrap;">
        <input type="text" class="cai-input" id="cai-gap-focus" placeholder="Optional domain/moderator filter (e.g., latency, confounding, OCR)..." value="${escapeHtml(state.gapFocusQuery)}" />
        <button type="button" class="cai-btn cai-btn-primary" id="cai-btn-run-gaps">Scan Corpus Gaps</button>
      </div>
      <div class="cai-muted">Paper Scope (${state.gapSelectedDocIds.length === 0 ? 'All Library Papers' : `${state.gapSelectedDocIds.length} selected`}):</div>
      <div class="cai-paper-checklist">
        ${ctx.items
          .map((it) => {
            const checked = state.gapSelectedDocIds.includes(it.doc.id);
            return `<label style="display:flex;align-items:center;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));cursor:pointer;">
              <input type="checkbox" data-gap-doc="${escapeHtml(it.doc.id)}" ${checked ? 'checked' : ''} />
              <span><strong>@${escapeHtml(safeCitekey(it.doc))}</strong> — ${escapeHtml(it.doc.title.slice(0, 42))}</span>
            </label>`;
          })
          .join('')}
      </div>
    </div>

    <div class="cai-card">
      <strong>Ranked Candidate Thesis / Paper Research Questions</strong>
      ${
        analysis.candidateRqs.length === 0
          ? `<div class="cai-muted">Add library papers to synthesize grounded research questions.</div>`
          : analysis.candidateRqs
              .map(
                (rq) => `
            <div class="cai-card cai-card-alt">
              <div class="cai-row-between">
                <span class="cai-badge cai-badge-accent">RQ #${rq.rank} • Novelty/Leverage ${rq.noveltyScore}/100</span>
                <span class="cai-badge">${escapeHtml(rq.moderatorOrGap)}</span>
              </div>
              <div style="font-weight:700;font-size:13px;">${escapeHtml(rq.rqText)}</div>
              <div class="cai-muted"><strong>Recommended Design:</strong> ${escapeHtml(rq.studyDesign)}</div>
              <div class="cai-row">
                <span class="cai-muted">Anchors:</span>
                ${rq.anchorDocIds
                  .map(
                    (a) =>
                      `<button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(a.docId)}" data-jump-page="${a.page}">[@${escapeHtml(a.citekey)}, p.${a.page}]</button>`
                  )
                  .join(' ')}
              </div>
            </div>`
              )
              .join('')
      }
    </div>

    <div class="cai-grid-2">
      <div class="cai-card">
        <strong>Extracted Limitations, Boundary Conditions &amp; Open Problems (${analysis.findings.length})</strong>
        ${analysis.findings
          .map(
            (f) => `
          <div class="cai-card cai-card-alt" style="padding:8px 10px;">
            <div class="cai-row-between">
              <span class="cai-badge">${escapeHtml(f.kind)}</span>
              <button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(f.docId)}" data-jump-page="${f.page}" data-jump-quote="${escapeHtml(f.excerpt)}" title="Open p.${f.page} and mark this sentence">@${escapeHtml(f.citekey)} p.${f.page}</button>
            </div>
            <div style="font-size:12px;">${escapeHtml(f.excerpt)}</div>
          </div>`
          )
          .join('')}
      </div>
      <div class="cai-card">
        <strong>Untested Method × Domain Moderator Combinations</strong>
        ${analysis.untestedPairs
          .map(
            (up) => `
          <div class="cai-card cai-card-alt" style="padding:8px 10px;">
            <div><strong>${escapeHtml(up.method)}</strong> × <strong>${escapeHtml(up.domain)}</strong></div>
            <div class="cai-muted">Zero indexed library passages currently combine this estimator/architecture with this target setting.</div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;
}

/** The search hit shown at this position in the last results list (for its Note / Card buttons). */
export function getShownSearchHit(idx: number): SemanticPassageHit | undefined {
  return shownSearchHits[idx];
}

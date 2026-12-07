// CPU search and research lab. Built-in search combines BM25 keyword ranking with hashed
// word vectors (no neural model is bundled) using Reciprocal Rank Fusion and MMR diversity.
// An optional local model (Ollama / llama.cpp, user-configured) can draft answers, which are
// then checked sentence by sentence against the cited passages (llm_citation_check.ts).
import { getShownSearchHit } from './cpu_lab_ui_search';
import {
  analyzeResearchGapsAndQuestions,
  assembleThematicRelatedWork,
  critiqueManuscriptReviewer2,
  extractSevenSlotPaperBrief,
  synthesizeGroundedMultiPaperQa,
  verifyManuscriptClaim,
} from './cpu_lab_copilot';
import { extractAcronymGlossaryFromText, extractReferenceCitationsFromText } from './cpu_lab_extractors';
import { fetchLiveLocalEmbeddingVec, generateLocalCpuLlmText, pingLocalCpuEndpoint } from './cpu_lab_model';
import { buildCorpusPassages, safeCitekey, semanticSearchCorpus } from './cpu_lab_search';
import { loadLabState, saveLabState } from './cpu_lab_state';
import type { BriefSlotId, CpuAiLabPersistedState } from './cpu_lab_state';
import { copyTextToClipboard, ensureCpuAiLabStyles, escapeHtml } from './cpu_lab_styles';
import type {
  CopilotToolId,
  CpuSemanticLlmCtx,
  DocPassageInput,
  MatryoshkaDim,
  RetrievalTaskKind,
} from './cpu_lab_types';
import {
  renderEngineAndBenchmarkDrawerHtml,
  renderFactCheckToolHtml,
  renderFeatureCatalogDrawerHtml,
  renderGapRadarToolHtml,
  renderGroundedQaToolHtml,
  renderLocalConnectorDrawerHtml,
  renderSearchToolHtml,
} from './cpu_lab_ui_search';
import { checkModelCitations } from './llm_citation_check';
export { CPU_AI_LAB_FEATURE_CATALOG } from './suite_catalogs';

// Public API: the tools live in the modules above; these re-exports keep existing imports working.
export type { PaperBriefSlotEntry } from './cpu_lab_copilot';
export { extractAcronymGlossaryFromText, extractReferenceCitationsFromText } from './cpu_lab_extractors';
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
export { groupSearchHitsByPaper } from './cpu_lab_ui_search';

// ============================================================================
// UI Renderers for Copilot Tools 5–8 & Main Tab Controller
// ============================================================================

function buildSampleDraftFromCorpus(items: DocPassageInput[]): string {
  const topic = items[0]?.doc.title ?? 'hybrid dense-lexical retrieval and local-first scholarly synthesis';
  return (
    `Recent advances in scholarly document intelligence clearly prove that ${topic.toLowerCase()} eliminates reading bottlenecks across scientific workflows. ` +
    `In this work, we introduce an architecture using MRL and RRF to index multi-column academic corpora on commodity CPUs without GPU hardware. ` +
    `Our experiments dramatically outperform every prior baseline and guarantee optimal retention and causal identification across all domains.`
  );
}

function renderReviewer2ToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
  const effectiveDraft = state.rev2ManuscriptText || buildSampleDraftFromCorpus(ctx.items);
  const audit = critiqueManuscriptReviewer2(
    effectiveDraft,
    state.rev2SectionKind,
    ctx.items,
    state.engine.dim
  );

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row-between">
        <strong>Draft critique (heuristic checks on clarity, causal claims, hedging and citations)</strong>
        <div class="cai-row">
          <select class="cai-select" id="cai-rev2-section" style="width:auto;">
            <option value="abstract" ${state.rev2SectionKind === 'abstract' ? 'selected' : ''}>Abstract</option>
            <option value="introduction" ${state.rev2SectionKind === 'introduction' ? 'selected' : ''}>Introduction</option>
            <option value="methods" ${state.rev2SectionKind === 'methods' ? 'selected' : ''}>Methods / Identification</option>
            <option value="full" ${state.rev2SectionKind === 'full' ? 'selected' : ''}>Full Section Excerpt</option>
          </select>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-rev2-sample">Load Sample Draft</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-rev2-llm">Local LLM Referee Report</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-rev2-export">Export Audit to Notes</button>
        </div>
      </div>
      <textarea class="cai-textarea" id="cai-rev2-input" placeholder="Paste your Abstract, Introduction, or Methods section here...">${escapeHtml(effectiveDraft)}</textarea>
      <div class="cai-row-between">
        <span class="cai-muted">Audits clarity, theoretical gap, causal/validity threats, hedging ratio, and uncited <code>@citekey</code> papers in your library.</span>
        <button type="button" class="cai-btn cai-btn-primary" id="cai-btn-run-rev2">Critique my draft</button>
      </div>
    </div>

    ${
      state.rev2LlmReport
        ? `<div class="cai-card">
            <div class="cai-row-between">
              <strong>Local CPU LLM Referee #2 Report (${escapeHtml(state.connector.chatModel)})</strong>
              <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-clear-rev2-llm">Dismiss</button>
            </div>
            <div class="cai-quote-box" style="white-space:pre-wrap;">${escapeHtml(state.rev2LlmReport)}</div>
          </div>`
        : ''
    }

    <div class="cai-card">
      <div class="cai-row-between">
        <strong>Pre-Submission Scorecard: ${audit.overallScore}/100</strong>
        <span class="cai-badge cai-badge-accent">${escapeHtml(audit.recommendation)}</span>
      </div>
      <div class="cai-grid-3">
        ${audit.axes
          .map(
            (ax) => `
          <div class="cai-card cai-card-alt" style="padding:8px 10px;">
            <div class="cai-row-between">
              <strong>${escapeHtml(ax.label)}</strong>
              <span class="cai-mono">${ax.score}/100</span>
            </div>
            <div class="cai-bar-track"><div class="cai-bar-fill" style="width:${ax.score}%;"></div></div>
            <div class="cai-muted">${escapeHtml(ax.verdict)}</div>
          </div>`
          )
          .join('')}
      </div>
    </div>

    <div class="cai-grid-2">
      <div class="cai-card">
        <strong>Forgotten Library Citations (@citekey Papers You Forgot to Cite)</strong>
        ${
          audit.missingCitations.length === 0
            ? `<div class="cai-muted">All topically matching library papers are already cited (or library is empty).</div>`
            : audit.missingCitations
                .map(
                  (mc) => `
              <div class="cai-card cai-card-alt" style="padding:8px 10px;">
                <div class="cai-row-between">
                  <button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(mc.docId)}" data-jump-page="1">@${escapeHtml(mc.citekey)} (${mc.year ?? 'n.d.'})</button>
                  <div class="cai-row">
                    <span class="cai-badge">Rel ${(mc.relevanceScore * 100).toFixed(0)}%</span>
                    <button type="button" class="cai-btn cai-btn-sm" data-copy-cite="\\cite{${escapeHtml(mc.citekey)}}">Copy \\cite</button>
                    <button type="button" class="cai-btn cai-btn-sm" data-insert-draft-cite="[@${escapeHtml(mc.citekey)}]">+ Insert [@]</button>
                  </div>
                </div>
                <div style="font-weight:600;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">${escapeHtml(mc.title)}</div>
                <div class="cai-muted">${escapeHtml(mc.reason)}</div>
              </div>`
                )
                .join('')
        }
      </div>

      <div class="cai-card">
        <strong>Actionable Revision Checklist (${audit.checklist.length} items)</strong>
        ${
          audit.checklist.length === 0
            ? `<div class="cai-muted">No major structural or validity warnings triggered!</div>`
            : audit.checklist
                .map((chk) => {
                  const done = Boolean(state.rev2CheckedIds[chk.id]);
                  return `
              <label class="cai-card cai-card-alt" style="padding:8px 10px;cursor:pointer;opacity:${done ? '0.65' : '1'};">
                <div class="cai-row-between">
                  <span style="display:flex;align-items:center;gap:6px;font-weight:700;">
                    <input type="checkbox" data-rev2-chk="${escapeHtml(chk.id)}" ${done ? 'checked' : ''} />
                    [${escapeHtml(chk.severity)}] ${escapeHtml(chk.category)}
                  </span>
                </div>
                <div style="font-size:12px;">${escapeHtml(chk.instruction)}</div>
                ${chk.evidenceSnippet ? `<div class="cai-muted cai-mono">“${escapeHtml(chk.evidenceSnippet)}”</div>` : ''}
              </label>`;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

function renderRelatedWorkToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
  const defaultIds =
    state.rwSelectedDocIds.length > 0
      ? state.rwSelectedDocIds
      : ctx.items.slice(0, Math.min(6, ctx.items.length)).map((it) => it.doc.id);

  const assembled = assembleThematicRelatedWork(
    ctx.items,
    defaultIds,
    state.rwCiteStyle,
    state.rwClusterCount,
    state.engine.dim
  );

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row-between">
        <strong>Thematic Related-Work Draft Assembler (Select 2–15 Papers)</strong>
        <div class="cai-row">
          <select class="cai-select" id="cai-rw-style" style="width:auto;">
            <option value="author_year" ${state.rwCiteStyle === 'author_year' ? 'selected' : ''}>Author-Year [@citekey]</option>
            <option value="apa" ${state.rwCiteStyle === 'apa' ? 'selected' : ''}>APA 7th (Author, Year)</option>
            <option value="latex" ${state.rwCiteStyle === 'latex' ? 'selected' : ''}>LaTeX \\cite{citekey}</option>
          </select>
          <select class="cai-select" id="cai-rw-clusters" style="width:auto;">
            <option value="auto" ${state.rwClusterCount === 'auto' ? 'selected' : ''}>Auto Sub-Themes</option>
            <option value="2" ${state.rwClusterCount === 2 ? 'selected' : ''}>2 Sub-Themes</option>
            <option value="3" ${state.rwClusterCount === 3 ? 'selected' : ''}>3 Sub-Themes</option>
            <option value="4" ${state.rwClusterCount === 4 ? 'selected' : ''}>4 Sub-Themes</option>
          </select>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-rw-llm">Polish via Local LLM</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-rw-copy">Copy Draft</button>
          <button type="button" class="cai-btn cai-btn-sm cai-btn-primary" id="cai-btn-rw-notes">Send to Notes</button>
        </div>
      </div>
      <div class="cai-row" style="flex-wrap:nowrap;">
        <input type="text" class="cai-input" id="cai-rw-topic" placeholder="Optional topic query to auto-select top relevant papers..." value="${escapeHtml(state.rwTopicHint)}" />
        <button type="button" class="cai-btn" id="cai-btn-rw-autoselect">Auto-Select by Topic</button>
        <button type="button" class="cai-btn" id="cai-btn-rw-all15">Select Up to 15</button>
      </div>
      <div class="cai-muted">Selected Papers: <strong>${defaultIds.length}</strong> (recommended: 2–15)</div>
      <div class="cai-paper-checklist">
        ${ctx.items
          .map((it) => {
            const isSel = defaultIds.includes(it.doc.id);
            return `<label style="display:flex;align-items:center;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));cursor:pointer;">
              <input type="checkbox" data-rw-doc="${escapeHtml(it.doc.id)}" ${isSel ? 'checked' : ''} />
              <span><strong>@${escapeHtml(safeCitekey(it.doc))}</strong> (${it.doc.year ?? 'n.d.'}) — ${escapeHtml(it.doc.title.slice(0, 38))}</span>
            </label>`;
          })
          .join('')}
      </div>
    </div>

    ${
      state.rwLlmDraft
        ? `<div class="cai-card">
            <div class="cai-row-between">
              <strong>Local CPU LLM Polished Related-Work Draft</strong>
              <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-clear-rw-llm">Dismiss</button>
            </div>
            <div class="cai-quote-box" style="white-space:pre-wrap;">${escapeHtml(state.rwLlmDraft)}</div>
          </div>`
        : ''
    }

    ${
      assembled.clusters.length === 0
        ? `<div class="cai-card"><div class="cai-muted">Select at least 2 papers to cluster into thematic Related-Work paragraphs.</div></div>`
        : assembled.clusters
            .map(
              (cl) => `
          <div class="cai-card">
            <div class="cai-row-between">
              <strong>Sub-Theme ${cl.clusterIndex}: ${escapeHtml(cl.themeLabel)}</strong>
              <div class="cai-row">
                ${cl.docs
                  .map(
                    (d) =>
                      `<button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(d.id)}" data-jump-page="1">@${escapeHtml(safeCitekey(d))}</button>`
                  )
                  .join(' ')}
              </div>
            </div>
            <div class="cai-quote-box">${escapeHtml(cl.paragraph)}</div>
          </div>`
            )
            .join('') +
          `<div class="cai-card">
            <div class="cai-row-between">
              <strong>Complete Markdown / LaTeX Literature Review Draft</strong>
              <span class="cai-badge cai-mono">BibTeX keys: ${escapeHtml(assembled.bibKeys.join(', '))}</span>
            </div>
            <textarea class="cai-textarea" readonly style="min-height:135px;">${escapeHtml(assembled.fullDraft)}</textarea>
          </div>`
    }
  `;
}

function renderBriefToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
  const activeItem =
    ctx.items.find((it) => it.doc.id === state.briefSelectedDocId) ?? ctx.items[0];

  if (!activeItem) {
    return `<div class="cai-card"><div class="cai-muted">No documents in library yet. Import a paper to generate a structured 7-Slot Brief.</div></div>`;
  }

  const doc = activeItem.doc;
  const slots = extractSevenSlotPaperBrief(activeItem, state.briefEdits[doc.id]);

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row-between">
        <strong>Paper Structured 7-Slot Brief</strong>
        <div class="cai-row">
          <button type="button" class="cai-btn cai-btn-sm cai-btn-primary" id="cai-btn-brief-all-matrix">Send All 7 Slots to Synthesis Matrix</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-brief-flashcards">Generate FSRS Flashcards</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-brief-notes">Export Brief to Notes</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-brief-reset">Reset Auto-Extraction</button>
        </div>
      </div>
      <div class="cai-row">
        <label class="cai-muted">Target Paper:</label>
        <select class="cai-select" id="cai-brief-doc-select" style="max-width:520px;">
          ${ctx.items
            .map(
              (it) =>
                `<option value="${escapeHtml(it.doc.id)}" ${it.doc.id === doc.id ? 'selected' : ''}>@${escapeHtml(safeCitekey(it.doc))} (${it.doc.year ?? 'n.d.'}) — ${escapeHtml(it.doc.title)}</option>`
            )
            .join('')}
        </select>
        <button type="button" class="cai-btn cai-btn-sm" data-jump-doc="${escapeHtml(doc.id)}" data-jump-page="1">Open PDF p.1</button>
      </div>
    </div>

    <div class="cai-grid-2">
      ${slots
        .map(
          (sl) => `
        <div class="cai-card">
          <div class="cai-row-between">
            <strong>${escapeHtml(sl.label)}</strong>
            <div class="cai-row">
              <button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(doc.id)}" data-jump-page="${sl.sourcePage}">p.${sl.sourcePage}</button>
              <button type="button" class="cai-btn cai-btn-sm" data-slot-matrix="${escapeHtml(sl.id)}">→ Matrix</button>
              <button type="button" class="cai-btn cai-btn-sm" data-slot-card="${escapeHtml(sl.id)}">+ Card</button>
            </div>
          </div>
          <textarea class="cai-textarea" data-brief-slot-input="${escapeHtml(sl.id)}" style="min-height:70px;">${escapeHtml(sl.value)}</textarea>
        </div>`
        )
        .join('')}
    </div>
  `;
}

function buildGlossarySourceText(state: CpuAiLabPersistedState, items: DocPassageInput[]): string {
  if (state.glossMode === 'custom' && state.glossCustomText.trim()) {
    return state.glossCustomText;
  }
  const targetItems =
    state.glossMode === 'doc'
      ? items.filter((it) => it.doc.id === (state.glossDocId || items[0]?.doc.id))
      : items;
  const passages = buildCorpusPassages(targetItems);
  const body = passages.map((p) => p.text).join('\n');
  if (body.trim()) return body;
  return (
    `Matryoshka Representation Learning (MRL) and Reciprocal Rank Fusion (RRF) accelerate Retrieval-Augmented Generation (RAG). ` +
    `Free Spaced Repetition Scheduler (FSRS) models memory stability.\n` +
    `Kusupati, A., et al. (2022). Matryoshka Representation Learning. NeurIPS. https://doi.org/10.48550/arXiv.2205.13147\n` +
    `Cormack, G. V., Clarke, C. L., & Buettcher, S. (2009). Reciprocal rank fusion outperforms condorcet and individual rank learning methods. SIGIR. https://doi.org/10.1145/1571941.1572114`
  );
}

function renderGlossaryAndRefsToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
  const sourceText = buildGlossarySourceText(state, ctx.items);
  const libraryDocs = ctx.items.map((it) => it.doc);
  const glossaryAll = extractAcronymGlossaryFromText(sourceText);
  const filt = state.glossFilter.trim().toLowerCase();
  const glossary = filt
    ? glossaryAll.filter((g) => g.acronym.toLowerCase().includes(filt) || g.expansion.toLowerCase().includes(filt))
    : glossaryAll;
  const refs = extractReferenceCitationsFromText(sourceText, libraryDocs);
  const missingCount = refs.filter((r) => !r.matchedDocId).length;

  return `
    <div class="cai-card cai-card-alt">
      <div class="cai-row-between">
        <strong>Acronym / Technical Glossary Extractor &amp; Missing-Reference Detector</strong>
        <div class="cai-row">
          <select class="cai-select" id="cai-gloss-mode" style="width:auto;">
            <option value="corpus" ${state.glossMode === 'corpus' ? 'selected' : ''}>Entire Library Corpus</option>
            <option value="doc" ${state.glossMode === 'doc' ? 'selected' : ''}>Single Library Paper</option>
            <option value="custom" ${state.glossMode === 'custom' ? 'selected' : ''}>Paste Custom Text / Bibliography</option>
          </select>
          ${
            state.glossMode === 'doc'
              ? `<select class="cai-select" id="cai-gloss-doc" style="max-width:260px;">
                  ${ctx.items
                    .map(
                      (it) =>
                        `<option value="${escapeHtml(it.doc.id)}" ${it.doc.id === state.glossDocId ? 'selected' : ''}>@${escapeHtml(safeCitekey(it.doc))} — ${escapeHtml(it.doc.title.slice(0, 34))}</option>`
                    )
                    .join('')}
                </select>`
              : ''
          }
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-gloss-notes">Export Glossary &amp; Refs to Notes</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-gloss-cards">Acronyms → Flashcards</button>
        </div>
      </div>
      ${
        state.glossMode === 'custom'
          ? `<textarea class="cai-textarea" id="cai-gloss-custom-text" placeholder="Paste paper text with ACRONYM (Full Expansion) definitions and/or a References bibliography section...">${escapeHtml(state.glossCustomText || sourceText)}</textarea>
             <div class="cai-row"><button type="button" class="cai-btn cai-btn-primary" id="cai-btn-run-gloss">Extract Acronyms &amp; References</button></div>`
          : ''
      }
    </div>

    <div class="cai-grid-2">
      <div class="cai-card">
        <div class="cai-row-between">
          <strong>Extracted Acronym &amp; Technical Glossary (${glossary.length})</strong>
          <input type="text" class="cai-input" id="cai-gloss-filter" placeholder="Filter acronyms..." value="${escapeHtml(state.glossFilter)}" style="max-width:170px;" />
        </div>
        ${
          glossary.length === 0
            ? `<div class="cai-muted">No parenthetical acronym definitions detected in current text. Switch to "Paste Custom Text" to test arbitrary sections.</div>`
            : `<table class="cai-table">
                <thead>
                  <tr><th>Acronym</th><th>Full Expansion</th><th>Count</th></tr>
                </thead>
                <tbody>
                  ${glossary
                    .map(
                      (g) => `
                    <tr>
                      <td class="cai-mono"><strong>${escapeHtml(g.acronym)}</strong></td>
                      <td>${escapeHtml(g.expansion)}</td>
                      <td class="cai-mono">${g.count}×</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>`
        }
      </div>

      <div class="cai-card">
        <div class="cai-row-between">
          <strong>Reference Detector (${refs.length} parsed • ${missingCount} missing from library)</strong>
          ${
            missingCount > 0
              ? `<button type="button" class="cai-btn cai-btn-sm cai-btn-primary" id="cai-btn-add-all-missing">+ Add All Missing (${missingCount})</button>`
              : ''
          }
        </div>
        ${
          refs.length === 0
            ? `<div class="cai-muted">No bibliography lines or inline author-year references detected in current text. Paste a References block in Custom mode to audit missing citations!</div>`
            : refs
                .map((r, rIdx) => {
                  const matchedDoc = r.matchedDocId ? libraryDocs.find((d) => d.id === r.matchedDocId) : undefined;
                  return `
              <div class="cai-card cai-card-alt" style="padding:8px 10px;">
                <div class="cai-row-between">
                  <span style="font-weight:700;font-size:12px;">${escapeHtml(r.authors)} (${r.year ?? 'n.d.'})</span>
                  ${
                    matchedDoc
                      ? `<button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(matchedDoc.id)}" data-jump-page="1">✓ In Library (@${escapeHtml(safeCitekey(matchedDoc))})</button>`
                      : `<button type="button" class="cai-btn cai-btn-sm cai-btn-primary" data-add-missing-idx="${rIdx}">+ Add Missing Ref</button>`
                  }
                </div>
                <div style="font-size:12px;">${escapeHtml(r.titleGuess)}</div>
                ${r.doi ? `<div class="cai-muted cai-mono">DOI: ${escapeHtml(r.doi)}</div>` : ''}
              </div>`;
                })
                .join('')
        }
      </div>
    </div>
  `;
}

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
    container.querySelector('#cai-toggle-engine')?.addEventListener('click', () => {
      state.engine.showEngineDrawer = !state.engine.showEngineDrawer;
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-toggle-connector')?.addEventListener('click', () => {
      state.connector.showConnectorDrawer = !state.connector.showConnectorDrawer;
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-toggle-catalog')?.addEventListener('click', () => {
      state.showCatalogDrawer = !state.showCatalogDrawer;
      saveLabState(state);
      renderAll();
    });

    // Sub-tab switching
    container.querySelectorAll<HTMLButtonElement>('[data-tool-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.toolTab as CopilotToolId | undefined;
        if (next) {
          state.activeTool = next;
          saveLabState(state);
          renderAll();
        }
      });
    });

    // Feature catalog filter & jump
    const catInput = container.querySelector<HTMLInputElement>('#cai-catalog-filter');
    catInput?.addEventListener('input', () => {
      const pos = catInput.selectionStart ?? catInput.value.length;
      state.catalogFilter = catInput.value;
      saveLabState(state);
      renderAll();
      const next = container.querySelector<HTMLInputElement>('#cai-catalog-filter');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
    container.querySelectorAll<HTMLButtonElement>('[data-jump-feature-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.jumpFeatureTool;
        if (target === 'engine') state.engine.showEngineDrawer = true;
        else if (target === 'connector') state.connector.showConnectorDrawer = true;
        else if (target) state.activeTool = target as CopilotToolId;
        state.showCatalogDrawer = false;
        saveLabState(state);
        renderAll();
      });
    });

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

    // Local CPU Connector controls
    const syncConnectorInputs = (): void => {
      const prov = container.querySelector<HTMLSelectElement>('#cai-conn-provider');
      const url = container.querySelector<HTMLInputElement>('#cai-conn-url');
      const chatM = container.querySelector<HTMLInputElement>('#cai-conn-chat-model');
      const embM = container.querySelector<HTMLInputElement>('#cai-conn-embed-model');
      const thr = container.querySelector<HTMLInputElement>('#cai-conn-threads');
      const ctxLen = container.querySelector<HTMLSelectElement>('#cai-conn-ctx');
      const en = container.querySelector<HTMLInputElement>('#cai-conn-enabled');
      const le = container.querySelector<HTMLInputElement>('#cai-conn-live-emb');
      if (prov) state.connector.provider = prov.value as 'ollama' | 'openai_compat';
      if (url) state.connector.endpointUrl = url.value.trim();
      if (chatM) state.connector.chatModel = chatM.value.trim();
      if (embM) state.connector.embedModel = embM.value.trim();
      if (thr) state.connector.cpuThreads = Math.max(1, Math.min(64, Number(thr.value) || 4));
      if (ctxLen) state.connector.contextLength = Number(ctxLen.value) || 4096;
      if (en) state.connector.enabled = en.checked;
      if (le) state.connector.useLiveEmbeddings = le.checked;
      saveLabState(state);
    };

    container.querySelector('#cai-conn-provider')?.addEventListener('change', (ev) => {
      const nextProv = (ev.target as HTMLSelectElement).value as 'ollama' | 'openai_compat';
      state.connector.provider = nextProv;
      if (nextProv === 'ollama' && state.connector.endpointUrl.includes('8080')) {
        state.connector.endpointUrl = 'http://127.0.0.1:11434';
      } else if (nextProv === 'openai_compat' && state.connector.endpointUrl.includes('11434')) {
        state.connector.endpointUrl = 'http://127.0.0.1:8080/v1';
      }
      saveLabState(state);
      renderAll();
    });
    ['#cai-conn-url', '#cai-conn-chat-model', '#cai-conn-embed-model', '#cai-conn-threads', '#cai-conn-ctx', '#cai-conn-enabled', '#cai-conn-live-emb'].forEach(
      (sel) => container.querySelector(sel)?.addEventListener('change', syncConnectorInputs)
    );
    container.querySelectorAll<HTMLButtonElement>('[data-model-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.modelPreset ?? '';
        if (m.includes('embed')) state.connector.embedModel = m;
        else state.connector.chatModel = m;
        saveLabState(state);
        renderAll();
      });
    });
    container.querySelector('#cai-btn-ping-endpoint')?.addEventListener('click', async () => {
      syncConnectorInputs();
      ctx.onToast(`Testing local CPU endpoint (${state.connector.endpointUrl})...`);
      const res = await pingLocalCpuEndpoint(state.connector);
      state.connector.lastPingMs = res.latencyMs;
      state.connector.lastStatus = res.online ? 'online' : 'offline';
      state.connector.lastStatusMsg = res.message;
      if (res.models.length > 0) state.connector.discoveredModels = res.models;
      if (res.online) state.connector.enabled = true;
      saveLabState(state);
      ctx.onToast(res.message);
      renderAll();
    });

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

    // Tool 2: Grounded Q&A wiring
    const runQaNow = (): void => {
      const inp = container.querySelector<HTMLInputElement>('#cai-qa-input');
      if (inp) state.qaQuestion = inp.value;
      saveLabState(state);
      renderAll();
    };
    container.querySelector('#cai-btn-run-qa')?.addEventListener('click', runQaNow);
    container.querySelector<HTMLInputElement>('#cai-qa-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') runQaNow();
    });
    container.querySelector('#cai-btn-clear-qa-llm')?.addEventListener('click', () => {
      state.qaLlmOverride = '';
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-qa-llm')?.addEventListener('click', async () => {
      const inp = container.querySelector<HTMLInputElement>('#cai-qa-input');
      if (inp) state.qaQuestion = inp.value;
      const { hits } = synthesizeGroundedMultiPaperQa(state.qaQuestion, ctx.items, state.engine);
      if (hits.length === 0) {
        ctx.onToast('No passages available to ground Q&A.');
        return;
      }
      ctx.onToast(`Querying local CPU model (${state.connector.chatModel})...`);
      const contextBlock = hits
        .slice(0, 6)
        .map((h) => `[@${h.citekey}, p.${h.page}] (${h.title}): "${h.snippet}"`)
        .join('\n\n');
      const out = await generateLocalCpuLlmText(
        state.connector,
        'Answer only from the provided passages. End every sentence with the citation [@citekey, p.X] of the passage it comes from. If the passages do not answer the question, say so.',
        `Question: ${state.qaQuestion}\n\nRetrieved Passages:\n${contextBlock}`
      );
      if (out.ok && out.text) {
        state.qaLlmOverride = out.text;
        ctx.onToast('Local model answered. Each sentence is checked against the passage it cites.');
      } else {
        ctx.onToast(`Local LLM offline (${out.error ?? 'unreachable'}) — showing the quoted-passage answer only.`);
      }
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-qa-export')?.addEventListener('click', () => {
      const q = state.qaQuestion || 'Multi-Paper Synthesis Question';
      const { sentences } = synthesizeGroundedMultiPaperQa(q, ctx.items, state.engine);
      const md = [
        `---`,
        `title: "Grounded Q&A — ${q.replace(/"/g, "'")}"`,
        `tags: [folio-ai-lab, cited-qa]`,
        `---`,
        `# ${q}`,
        ``,
        ...(state.qaLlmOverride
          ? [
              `## Local model answer (unverified; checked by word overlap)\n`,
              ...checkModelCitations(
                state.qaLlmOverride,
                synthesizeGroundedMultiPaperQa(q, ctx.items, state.engine).hits.slice(0, 6).map((h) => ({ citekey: h.citekey, page: h.page, snippet: h.snippet }))
              ).map((c) => `- ${c.sentence} — *${c.status === 'supported' ? `matches cited passage (${c.overlapPct}% word overlap)` : c.status === 'weak' ? `cited passage does not say this (${c.overlapPct}% overlap)` : c.status === 'unknown-source' ? 'cites a passage the model was not given' : 'no citation'}*`),
              ``,
            ]
          : []),
        `## Answer lines quoted from your library`,
        ...sentences.map((s) => `- **${s.section}:** ${s.statement}\n  - *Quote (${s.verificationKind}):* "${s.verbatimQuote}"`),
      ].join('\n');
      if (ctx.onSendToNotes) {
        ctx.onSendToNotes(md, `Grounded Q&A: ${q.slice(0, 44)}`);
        ctx.onToast('Exported Grounded Q&A to Obsidian Note.');
      } else {
        copyTextToClipboard(md, ctx.onToast, 'Obsidian Q&A Note');
      }
    });

    // Tool 3: Fact-Checker wiring
    container.querySelector('#cai-btn-run-fact')?.addEventListener('click', () => {
      const ta = container.querySelector<HTMLTextAreaElement>('#cai-fact-input');
      if (ta) state.factClaim = ta.value;
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-export-fact')?.addEventListener('click', () => {
      const ta = container.querySelector<HTMLTextAreaElement>('#cai-fact-input');
      const cl = ta ? ta.value : state.factClaim;
      const res = verifyManuscriptClaim(cl, ctx.items, state.engine);
      const md = [
        `# Claim Verification Report`,
        `**Claim:** ${cl}`,
        `**Calibrated Rewrite:** ${res.calibratedRewrite}`,
        `## Supporting Evidence (${res.supporting.length})`,
        ...res.supporting.map((c) => `- [@${c.citekey}, p.${c.page}] (${c.confidencePct}%): "${c.quote}"`),
        `## Contrasting / Boundary Conditions (${res.contrasting.length})`,
        ...res.contrasting.map((c) => `- [@${c.citekey}, p.${c.page}] (${c.confidencePct}%): "${c.quote}"`),
      ].join('\n\n');
      if (ctx.onSendToNotes) ctx.onSendToNotes(md, `Fact-Check: ${cl.slice(0, 40)}`);
      else copyTextToClipboard(md, ctx.onToast, 'Fact-Check Report');
    });

    // Tool 4: Gap Radar wiring
    container.querySelector('#cai-btn-run-gaps')?.addEventListener('click', () => {
      const inp = container.querySelector<HTMLInputElement>('#cai-gap-focus');
      if (inp) state.gapFocusQuery = inp.value;
      saveLabState(state);
      renderAll();
    });
    container.querySelectorAll<HTMLInputElement>('[data-gap-doc]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.gapDoc ?? '';
        const set = new Set(state.gapSelectedDocIds);
        if (cb.checked) set.add(id);
        else set.delete(id);
        state.gapSelectedDocIds = Array.from(set);
        saveLabState(state);
        renderAll();
      });
    });
    container.querySelector('#cai-btn-gap-send-notes')?.addEventListener('click', () => {
      const res = analyzeResearchGapsAndQuestions(ctx.items, state.gapSelectedDocIds, state.gapFocusQuery);
      const md = [
        `# Research Gap & Candidate RQ Radar`,
        `## Candidate Thesis / Paper Research Questions`,
        ...res.candidateRqs.map((r) => `${r.rank}. **${r.rqText}**\n   - *Design:* ${r.studyDesign}\n   - *Anchors:* ${r.anchorCitekeys.map((k) => `@${k}`).join(', ')}`),
        `## Extracted Limitations & Open Problems`,
        ...res.findings.map((f) => `- **[${f.kind}] @${f.citekey} (p.${f.page}):** ${f.excerpt}`),
      ].join('\n\n');
      if (ctx.onSendToNotes) ctx.onSendToNotes(md, 'Research-gap finder');
      else copyTextToClipboard(md, ctx.onToast, 'Gap Radar Report');
    });
    container.querySelector('#cai-btn-gap-send-matrix')?.addEventListener('click', () => {
      const res = analyzeResearchGapsAndQuestions(ctx.items, state.gapSelectedDocIds, state.gapFocusQuery);
      if (!ctx.onSendToMatrix) {
        ctx.onToast('Matrix callback not wired in this view — copied limitations summary.');
        return;
      }
      let sent = 0;
      for (const f of res.findings) {
        ctx.onSendToMatrix(f.docId, 'limitations', f.excerpt);
        sent++;
      }
      ctx.onToast(`Sent ${sent} limitation & boundary statements to Synthesis Matrix.`);
    });

    // Tool 5: Reviewer #2 wiring
    container.querySelector('#cai-btn-run-rev2')?.addEventListener('click', () => {
      const ta = container.querySelector<HTMLTextAreaElement>('#cai-rev2-input');
      const sec = container.querySelector<HTMLSelectElement>('#cai-rev2-section');
      if (ta) state.rev2ManuscriptText = ta.value;
      if (sec) state.rev2SectionKind = sec.value as CpuAiLabPersistedState['rev2SectionKind'];
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-rev2-sample')?.addEventListener('click', () => {
      state.rev2ManuscriptText = buildSampleDraftFromCorpus(ctx.items);
      saveLabState(state);
      renderAll();
    });
    container.querySelectorAll<HTMLButtonElement>('[data-insert-draft-cite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cite = btn.dataset.insertDraftCite ?? '';
        const ta = container.querySelector<HTMLTextAreaElement>('#cai-rev2-input');
        const cur = (ta ? ta.value : state.rev2ManuscriptText) || buildSampleDraftFromCorpus(ctx.items);
        state.rev2ManuscriptText = `${cur.replace(/[.!?]\s*$/, '')} ${cite}.`;
        saveLabState(state);
        ctx.onToast(`Inserted ${cite} into manuscript draft.`);
        renderAll();
      });
    });
    container.querySelectorAll<HTMLInputElement>('[data-rev2-chk]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const id = cb.dataset.rev2Chk ?? '';
        state.rev2CheckedIds[id] = cb.checked;
        saveLabState(state);
        renderAll();
      });
    });
    container.querySelector('#cai-btn-clear-rev2-llm')?.addEventListener('click', () => {
      state.rev2LlmReport = '';
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-rev2-llm')?.addEventListener('click', async () => {
      const ta = container.querySelector<HTMLTextAreaElement>('#cai-rev2-input');
      if (ta) state.rev2ManuscriptText = ta.value;
      ctx.onToast(`Running draft critique with your local model (${state.connector.chatModel})…`);
      const out = await generateLocalCpuLlmText(
        state.connector,
        'You are Reviewer #2 at a top peer-reviewed venue. Provide concise, constructive critiques on clarity, identification/validity threats, overclaiming, and missing methodological details.',
        state.rev2ManuscriptText || buildSampleDraftFromCorpus(ctx.items)
      );
      if (out.ok && out.text) {
        state.rev2LlmReport = out.text;
        ctx.onToast('Local LLM Referee #2 critique complete.');
      } else {
        ctx.onToast('Local model unreachable. Showing the built-in heuristic critique instead.');
      }
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-rev2-export')?.addEventListener('click', () => {
      const draft = state.rev2ManuscriptText || buildSampleDraftFromCorpus(ctx.items);
      const audit = critiqueManuscriptReviewer2(draft, state.rev2SectionKind, ctx.items, state.engine.dim);
      const md = [
        `# Draft critique, heuristic (${audit.overallScore}/100 — ${audit.recommendation})`,
        ...audit.axes.map((a) => `- **${a.label} (${a.score}/100):** ${a.verdict}`),
        `## Forgotten Library Citations`,
        ...audit.missingCitations.map((m) => `- \`@${m.citekey}\` — ${m.title} (${m.reason})`),
        `## Actionable Revision Checklist`,
        ...audit.checklist.map((c) => `- [${state.rev2CheckedIds[c.id] ? 'x' : ' '}] **[${c.severity}] ${c.category}:** ${c.instruction}`),
      ].join('\n');
      if (ctx.onSendToNotes) ctx.onSendToNotes(md, 'Draft critique');
      else copyTextToClipboard(md, ctx.onToast, 'Reviewer #2 Report');
    });

    // Tool 6: Related-Work Assembler wiring
    container.querySelector('#cai-rw-style')?.addEventListener('change', (ev) => {
      state.rwCiteStyle = (ev.target as HTMLSelectElement).value as CpuAiLabPersistedState['rwCiteStyle'];
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-rw-clusters')?.addEventListener('change', (ev) => {
      const v = (ev.target as HTMLSelectElement).value;
      state.rwClusterCount = v === 'auto' ? 'auto' : (Number(v) as 2 | 3 | 4);
      saveLabState(state);
      renderAll();
    });
    container.querySelectorAll<HTMLInputElement>('[data-rw-doc]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const base =
          state.rwSelectedDocIds.length > 0
            ? state.rwSelectedDocIds
            : ctx.items.slice(0, Math.min(6, ctx.items.length)).map((it) => it.doc.id);
        const set = new Set(base);
        const id = cb.dataset.rwDoc ?? '';
        if (cb.checked) {
          if (set.size >= 15) {
            ctx.onToast('Maximum 15 papers per Related-Work synthesis.');
            cb.checked = false;
            return;
          }
          set.add(id);
        } else {
          set.delete(id);
        }
        state.rwSelectedDocIds = Array.from(set);
        saveLabState(state);
        renderAll();
      });
    });
    container.querySelector('#cai-btn-rw-all15')?.addEventListener('click', () => {
      state.rwSelectedDocIds = ctx.items.slice(0, 15).map((it) => it.doc.id);
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-rw-autoselect')?.addEventListener('click', () => {
      const inp = container.querySelector<HTMLInputElement>('#cai-rw-topic');
      state.rwTopicHint = inp ? inp.value : state.rwTopicHint;
      if (!state.rwTopicHint.trim()) {
        state.rwSelectedDocIds = ctx.items.slice(0, Math.min(8, ctx.items.length)).map((it) => it.doc.id);
      } else {
        const hits = semanticSearchCorpus(state.rwTopicHint, ctx.items, { dim: state.engine.dim, topK: 15, mmrLambda: 0.65 });
        const ids = Array.from(new Set(hits.map((h) => h.docId))).slice(0, 10);
        if (ids.length > 0) state.rwSelectedDocIds = ids;
      }
      saveLabState(state);
      renderAll();
    });
    const getCurrentRwDraft = (): string => {
      const ids =
        state.rwSelectedDocIds.length > 0
          ? state.rwSelectedDocIds
          : ctx.items.slice(0, Math.min(6, ctx.items.length)).map((it) => it.doc.id);
      return state.rwLlmDraft || assembleThematicRelatedWork(ctx.items, ids, state.rwCiteStyle, state.rwClusterCount, state.engine.dim).fullDraft;
    };
    container.querySelector('#cai-btn-rw-copy')?.addEventListener('click', () => {
      copyTextToClipboard(getCurrentRwDraft(), ctx.onToast, 'Related-Work Draft');
    });
    container.querySelector('#cai-btn-rw-notes')?.addEventListener('click', () => {
      const md = getCurrentRwDraft();
      if (ctx.onSendToNotes) {
        ctx.onSendToNotes(md, 'Thematic Related-Work Draft');
        ctx.onToast('Sent Thematic Related-Work Draft to Notes.');
      } else {
        copyTextToClipboard(md, ctx.onToast, 'Related-Work Draft');
      }
    });
    container.querySelector('#cai-btn-clear-rw-llm')?.addEventListener('click', () => {
      state.rwLlmDraft = '';
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-rw-llm')?.addEventListener('click', async () => {
      const baseDraft = getCurrentRwDraft();
      ctx.onToast(`Polishing Related-Work prose via local CPU LLM (${state.connector.chatModel})...`);
      const out = await generateLocalCpuLlmText(
        state.connector,
        'Polish the following academic Related Work paragraphs for smooth transitions while strictly preserving every inline citation key unchanged.',
        baseDraft
      );
      if (out.ok && out.text) {
        state.rwLlmDraft = out.text;
        ctx.onToast('Local LLM Related-Work polish complete.');
      } else {
        ctx.onToast('Local LLM offline — deterministic thematic draft preserved.');
      }
      saveLabState(state);
      renderAll();
    });

    // Tool 7: 7-Slot Paper Brief wiring
    container.querySelector('#cai-brief-doc-select')?.addEventListener('change', (ev) => {
      state.briefSelectedDocId = (ev.target as HTMLSelectElement).value;
      saveLabState(state);
      renderAll();
    });
    const activeBriefItem = ctx.items.find((it) => it.doc.id === state.briefSelectedDocId) ?? ctx.items[0];
    container.querySelectorAll<HTMLTextAreaElement>('[data-brief-slot-input]').forEach((ta) => {
      ta.addEventListener('change', () => {
        if (!activeBriefItem) return;
        const slotId = ta.dataset.briefSlotInput as BriefSlotId;
        if (!state.briefEdits[activeBriefItem.doc.id]) state.briefEdits[activeBriefItem.doc.id] = {};
        state.briefEdits[activeBriefItem.doc.id][slotId] = ta.value;
        saveLabState(state);
      });
    });
    container.querySelector('#cai-btn-brief-reset')?.addEventListener('click', () => {
      if (activeBriefItem) {
        delete state.briefEdits[activeBriefItem.doc.id];
        saveLabState(state);
        renderAll();
      }
    });
    container.querySelectorAll<HTMLButtonElement>('[data-slot-matrix]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeBriefItem) return;
        const slotId = btn.dataset.slotMatrix as BriefSlotId;
        const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
        const found = slots.find((s) => s.id === slotId);
        if (!found) return;
        if (ctx.onSendToMatrix) {
          ctx.onSendToMatrix(activeBriefItem.doc.id, found.matrixColId, found.value);
          ctx.onToast(`Sent "${found.label}" to Synthesis Matrix (@${safeCitekey(activeBriefItem.doc)}).`);
        } else {
          copyTextToClipboard(found.value, ctx.onToast, found.label);
        }
      });
    });
    container.querySelector('#cai-btn-brief-all-matrix')?.addEventListener('click', () => {
      if (!activeBriefItem) return;
      const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
      if (ctx.onSendToMatrix) {
        for (const sl of slots) {
          ctx.onSendToMatrix(activeBriefItem.doc.id, sl.matrixColId, `[${sl.label}] ${sl.value}`);
        }
        ctx.onToast(`Synced all 7 structured slots for @${safeCitekey(activeBriefItem.doc)} to Synthesis Matrix.`);
      } else {
        copyTextToClipboard(slots.map((s) => `${s.label}: ${s.value}`).join('\n'), ctx.onToast, '7-Slot Brief');
      }
    });
    container.querySelectorAll<HTMLButtonElement>('[data-slot-card]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeBriefItem) return;
        const slotId = btn.dataset.slotCard as BriefSlotId;
        const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
        const found = slots.find((s) => s.id === slotId);
        if (!found) return;
        const ck = safeCitekey(activeBriefItem.doc);
        const front = `[${found.label}] In @${ck} (${activeBriefItem.doc.title}), what is the ${found.label.toLowerCase()}?`;
        const back = `${found.value} (p.${found.sourcePage})`;
        if (ctx.onCreateFlashcard) {
          ctx.onCreateFlashcard(activeBriefItem.doc, front, back);
          ctx.onToast(`Created FSRS flashcard: ${found.label} (@${ck})`);
        } else {
          copyTextToClipboard(`Q: ${front}\nA: ${back}`, ctx.onToast, 'Flashcard');
        }
      });
    });
    container.querySelector('#cai-btn-brief-flashcards')?.addEventListener('click', () => {
      if (!activeBriefItem) return;
      const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
      const ck = safeCitekey(activeBriefItem.doc);
      if (ctx.onCreateFlashcard) {
        for (const sl of slots) {
          ctx.onCreateFlashcard(
            activeBriefItem.doc,
            `[${sl.label} — @${ck}] ${activeBriefItem.doc.title}`,
            `${sl.value} (p.${sl.sourcePage})`
          );
        }
        ctx.onToast(`Generated 7 FSRS flashcards from @${ck} Structured Brief.`);
      } else {
        copyTextToClipboard(slots.map((s) => `Q: ${s.label} (@${ck})\nA: ${s.value}`).join('\n\n'), ctx.onToast, '7 Flashcards');
      }
    });
    container.querySelector('#cai-btn-brief-notes')?.addEventListener('click', () => {
      if (!activeBriefItem) return;
      const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
      const ck = safeCitekey(activeBriefItem.doc);
      const md = [
        `# 7-Slot Literature Brief — @${ck}`,
        `**Title:** ${activeBriefItem.doc.title}`,
        `**Authors:** ${activeBriefItem.doc.authors_display} (${activeBriefItem.doc.year ?? 'n.d.'})`,
        ``,
        ...slots.map((s) => `### ${s.label} (p.${s.sourcePage})\n${s.value}`),
      ].join('\n\n');
      if (ctx.onSendToNotes) ctx.onSendToNotes(md, `7-Slot Brief: @${ck}`);
      else copyTextToClipboard(md, ctx.onToast, '7-Slot Brief Note');
    });

    // Tool 8: Glossary & Missing-Reference Detector wiring
    container.querySelector('#cai-gloss-mode')?.addEventListener('change', (ev) => {
      state.glossMode = (ev.target as HTMLSelectElement).value as CpuAiLabPersistedState['glossMode'];
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-gloss-doc')?.addEventListener('change', (ev) => {
      state.glossDocId = (ev.target as HTMLSelectElement).value;
      saveLabState(state);
      renderAll();
    });
    container.querySelector('#cai-btn-run-gloss')?.addEventListener('click', () => {
      const ta = container.querySelector<HTMLTextAreaElement>('#cai-gloss-custom-text');
      if (ta) state.glossCustomText = ta.value;
      saveLabState(state);
      renderAll();
    });
    container.querySelector<HTMLInputElement>('#cai-gloss-filter')?.addEventListener('input', (ev) => {
      const el = ev.target as HTMLInputElement;
      const pos = el.selectionStart ?? el.value.length;
      state.glossFilter = el.value;
      saveLabState(state);
      renderAll();
      const next = container.querySelector<HTMLInputElement>('#cai-gloss-filter');
      if (next) {
        next.focus();
        next.setSelectionRange(pos, pos);
      }
    });
    const curGlossText = buildGlossarySourceText(state, ctx.items);
    const curRefs = extractReferenceCitationsFromText(curGlossText, ctx.items.map((i) => i.doc));
    container.querySelectorAll<HTMLButtonElement>('[data-add-missing-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.addMissingIdx || '0');
        const ref = curRefs[idx];
        if (!ref) return;
        if (ctx.onAddMissingRef) {
          ctx.onAddMissingRef(ref);
          ctx.onToast(`Added missing reference: ${ref.titleGuess.slice(0, 48)}`);
        } else {
          copyTextToClipboard(ref.raw, ctx.onToast, 'Missing Reference');
        }
      });
    });
    container.querySelector('#cai-btn-add-all-missing')?.addEventListener('click', () => {
      const missing = curRefs.filter((r) => !r.matchedDocId);
      if (ctx.onAddMissingRef) {
        for (const r of missing) ctx.onAddMissingRef(r);
        ctx.onToast(`Queued ${missing.length} missing reference(s) into Library.`);
      } else {
        copyTextToClipboard(missing.map((m) => m.raw).join('\n'), ctx.onToast, 'Missing References');
      }
    });
    container.querySelector('#cai-btn-gloss-cards')?.addEventListener('click', () => {
      const gloss = extractAcronymGlossaryFromText(curGlossText);
      const targetDoc = ctx.items.find((i) => i.doc.id === state.glossDocId)?.doc ?? ctx.items[0]?.doc;
      if (ctx.onCreateFlashcard && targetDoc && gloss.length > 0) {
        for (const g of gloss.slice(0, 15)) {
          ctx.onCreateFlashcard(targetDoc, `What does the technical acronym "${g.acronym}" stand for?`, `${g.expansion} (appears ${g.count}×)`);
        }
        ctx.onToast(`Created ${Math.min(15, gloss.length)} acronym FSRS flashcards.`);
      } else {
        copyTextToClipboard(gloss.map((g) => `${g.acronym}: ${g.expansion}`).join('\n'), ctx.onToast, 'Acronym Glossary');
      }
    });
    container.querySelector('#cai-btn-gloss-notes')?.addEventListener('click', () => {
      const gloss = extractAcronymGlossaryFromText(curGlossText);
      const md = [
        `# Technical Acronym Glossary & Reference Audit`,
        `## Acronyms (${gloss.length})`,
        `| Acronym | Expansion | Occurrences |`,
        `|---|---|---|`,
        ...gloss.map((g) => `| **${g.acronym}** | ${g.expansion} | ${g.count} |`),
        ``,
        `## Extracted References (${curRefs.length})`,
        ...curRefs.map((r) => `- ${r.matchedDocId ? '✓ In Library' : '⚠ Missing'} — **${r.authors} (${r.year ?? 'n.d.'})**: ${r.titleGuess}${r.doi ? ` (DOI: \`${r.doi}\`)` : ''}`),
      ].join('\n');
      if (ctx.onSendToNotes) ctx.onSendToNotes(md, 'Acronym Glossary & Reference Audit');
      else copyTextToClipboard(md, ctx.onToast, 'Glossary & Reference Note');
    });
  };

  renderAll();
}

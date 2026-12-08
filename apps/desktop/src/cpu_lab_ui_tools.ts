// CPU lab tool renderers for copilot tools 5 to 8: Reviewer #2, related-work assembler, paper brief, glossary and missing references.

import {
  assembleThematicRelatedWork,
  critiqueManuscriptReviewer2,
  extractSevenSlotPaperBrief,
} from './cpu_lab_copilot';
import { extractAcronymGlossaryFromText, extractReferenceCitationsFromText } from './cpu_lab_extractors';
import { buildCorpusPassages, safeCitekey } from './cpu_lab_search';
import type { CpuAiLabPersistedState } from './cpu_lab_state';
import { escapeHtml } from './cpu_lab_styles';
import type { CpuSemanticLlmCtx, DocPassageInput } from './cpu_lab_types';

// ============================================================================
// UI Renderers for Copilot Tools 5–8 & Main Tab Controller
// ============================================================================

export function buildSampleDraftFromCorpus(items: DocPassageInput[]): string {
  const topic = items[0]?.doc.title ?? 'hybrid dense-lexical retrieval and local-first scholarly synthesis';
  return (
    `Recent advances in scholarly document intelligence clearly prove that ${topic.toLowerCase()} eliminates reading bottlenecks across scientific workflows. ` +
    `In this work, we introduce an architecture using MRL and RRF to index multi-column academic corpora on commodity CPUs without GPU hardware. ` +
    `Our experiments dramatically outperform every prior baseline and guarantee optimal retention and causal identification across all domains.`
  );
}

export function renderReviewer2ToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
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
      <textarea class="cai-textarea" id="cai-rev2-input" aria-label="Draft text to critique" placeholder="Paste your Abstract, Introduction, or Methods section here...">${escapeHtml(effectiveDraft)}</textarea>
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
                    <span class="cai-badge" title="Cosine similarity of hashed word vectors between your draft and this passage (0 to 1); not a neural relevance score">Similarity ${mc.relevanceScore.toFixed(2)}</span>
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
                    <input type="checkbox" aria-label="Done: ${escapeHtml(chk.instruction)}" data-rev2-chk="${escapeHtml(chk.id)}" ${done ? 'checked' : ''} />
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

export function renderRelatedWorkToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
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
        <input type="text" class="cai-input" id="cai-rw-topic" aria-label="Topic for auto-selecting papers" placeholder="Optional topic query to auto-select top relevant papers..." value="${escapeHtml(state.rwTopicHint)}" />
        <button type="button" class="cai-btn" id="cai-btn-rw-autoselect">Auto-Select by Topic</button>
        <button type="button" class="cai-btn" id="cai-btn-rw-all15">Select Up to 15</button>
      </div>
      <div class="cai-muted">Selected Papers: <strong>${defaultIds.length}</strong> (recommended: 2–15)</div>
      <div class="cai-paper-checklist">
        ${ctx.items
          .map((it) => {
            const isSel = defaultIds.includes(it.doc.id);
            return `<label style="display:flex;align-items:center;gap:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));cursor:pointer;">
              <input type="checkbox" aria-label="Include @${escapeHtml(safeCitekey(it.doc))}" data-rw-doc="${escapeHtml(it.doc.id)}" ${isSel ? 'checked' : ''} />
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
            <textarea class="cai-textarea" readonly aria-label="Related-work draft" style="min-height:135px;">${escapeHtml(assembled.fullDraft)}</textarea>
          </div>`
    }
  `;
}

export function renderBriefToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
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
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-brief-notes" title="Add the brief to your notes and the vault inbox">Export Brief to Notes</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-brief-notion" title="Add or update this paper's row in the Paper Briefs database (Notion suite)">Send to Notion database</button>
          <button type="button" class="cai-btn cai-btn-sm" id="cai-btn-brief-clips" title="Add the 7 slots to the Clipboard Stack as 7 clips with page and citekey">Add 7 slots to Clipboard Stack</button>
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
              <button type="button" class="cai-cite-link" data-jump-doc="${escapeHtml(doc.id)}" data-jump-page="${sl.sourcePage}" data-jump-quote="${escapeHtml(sl.value)}" title="Open p.${sl.sourcePage} and mark this sentence">p.${sl.sourcePage}</button>
              <button type="button" class="cai-btn cai-btn-sm" data-slot-matrix="${escapeHtml(sl.id)}">→ Matrix</button>
              <button type="button" class="cai-btn cai-btn-sm" data-slot-card="${escapeHtml(sl.id)}">+ Card</button>
              <button type="button" class="cai-btn cai-btn-sm" data-slot-clip="${escapeHtml(sl.id)}" title="Add this slot to the Clipboard Stack">+ Clip</button>
            </div>
          </div>
          <textarea class="cai-textarea" data-brief-slot-input="${escapeHtml(sl.id)}" aria-label="${escapeHtml(sl.label)}" style="min-height:70px;">${escapeHtml(sl.value)}</textarea>
        </div>`
        )
        .join('')}
    </div>
  `;
}

export function buildGlossarySourceText(state: CpuAiLabPersistedState, items: DocPassageInput[]): string {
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

export function renderGlossaryAndRefsToolHtml(state: CpuAiLabPersistedState, ctx: CpuSemanticLlmCtx): string {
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
          ? `<textarea class="cai-textarea" id="cai-gloss-custom-text" aria-label="Text to scan for acronyms and references" placeholder="Paste paper text with ACRONYM (Full Expansion) definitions and/or a References bibliography section...">${escapeHtml(state.glossCustomText || sourceText)}</textarea>
             <div class="cai-row"><button type="button" class="cai-btn cai-btn-primary" id="cai-btn-run-gloss">Extract Acronyms &amp; References</button></div>`
          : ''
      }
    </div>

    <div class="cai-grid-2">
      <div class="cai-card">
        <div class="cai-row-between">
          <strong>Extracted Acronym &amp; Technical Glossary (${glossary.length})</strong>
          <input type="text" class="cai-input" id="cai-gloss-filter" aria-label="Filter acronyms" placeholder="Filter acronyms..." value="${escapeHtml(state.glossFilter)}" style="max-width:170px;" />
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

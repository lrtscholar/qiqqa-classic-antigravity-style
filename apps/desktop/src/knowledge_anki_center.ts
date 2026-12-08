// Anki studio centre sub-view markup: study, create, browse and stats.

import { isTauriRuntime, type SrsCardItem } from './bridge';
import { html, type SafeHtml } from './html_util';
import { computeFsrs6PreviewAllRatings } from './fsrs6_core';
import { renderObsidianMarkdownToHtml } from './knowledge_markdown';
import { isCardDueToday } from './knowledge_actions';
import type {
  AnkiCardExtraMeta,
  AnkiFlagColor,
  AnkiSuiteState,
  KnowledgeSuiteCtx,
  PersistedKnowledgeSuitesState,
} from './knowledge_types';
import { ankiUi } from './knowledge_anki_ui_state';
import { escapeHtml, DEFAULT_ANKI_DECK } from './knowledge_util';
import { diffTypedAnswer, expectedAnswerText, typedAnswerIsCorrect } from './knowledge_type_answer';

/** Anki-style typed-answer feedback: green matches, red extra characters, grey missing ones. */
function renderTypedAnswerComparisonHtml(typed: string, back: string): SafeHtml {
  const expected = expectedAnswerText(back);
  const correct = typedAnswerIsCorrect(typed, expected);
  const diff = diffTypedAnswer(typed, expected).map((p) => html`<span class="fks-typed-${p.kind}">${p.text}</span>`);
  return html`<div class="fks-typed-compare" role="status">
    <div class="fks-typed-verdict ${correct ? 'is-correct' : 'is-wrong'}">${correct ? '✓ Correct' : typed.trim() ? '✗ Not quite' : 'Nothing typed'}</div>
    ${typed.trim() && !correct ? html`<div class="fks-typed-line"><span class="fks-typed-label">You typed</span> <code>${diff}</code></div>` : ''}
    <div class="fks-typed-line"><span class="fks-typed-label">Answer</span> <code>${expected}</code></div>
  </div>`;
}
import {
  build30DayDueForecastSvgHtml,
  build365ReviewHeatmapHtml,
  buildOcclusionBackdropSvg,
  buildRetrievabilityCurveSvgHtml,
  cardBelongsToDeckFilter,
  renderAnkiClozeMarkdown,
  renderOcclusionCardStageHtml,
} from './knowledge_anki_render';

/** Builds the centre sub-view (study, create, browse or stats) for the Anki studio. */
export function renderAnkiCenterHtml({
  activeQueue,
  allDecks,
  anki,
  ctx,
  currentStudyCard,
  isRevealed,
  leechCards,
  state,
}: {
  activeQueue: SrsCardItem[];
  allDecks: string[];
  anki: AnkiSuiteState;
  ctx: KnowledgeSuiteCtx;
  currentStudyCard: SrsCardItem;
  isRevealed: boolean;
  leechCards: SrsCardItem[];
  state: PersistedKnowledgeSuitesState;
}): string {
  // Build Center Sub-View HTML
  let mainSubHtml = '';

  if (anki.subView === 'study') {
    if (!currentStudyCard) {
      mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:24px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;">
        <div class="fks-anki-card-box" style="text-align:center;">
          <h2 style="margin-top:0;">🎉 Deck Caught Up!</h2>
          <p style="color:var(--q-muted);">Zero scheduled cards remain due right now in <b>${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}</b>.</p>
          <div style="display:flex;justify-content:center;gap:8px;margin-top:12px;flex-wrap:wrap;">
            <button class="fks-btn fks-btn-primary" id="ank-empty-start-cram">🔥 Launch Custom Cram / Exam Mode</button>
            <button class="fks-btn" id="ank-empty-go-create">+ Create or Auto-Generate Cards</button>
            ${ankiUi.ankiUndoStack.length > 0 ? `<button class="fks-btn" id="ank-undo-btn">↶ Undo Last Rating (Ctrl+Z)</button>` : ''}
          </div>
        </div>
      </div>`;
    } else {
      const meta: AnkiCardExtraMeta = anki.cardMeta[currentStudyCard.id] ?? {
        tags: [],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        createdAtMs: Date.now(),
      };
      const isLeech = (currentStudyCard.lapses ?? 0) >= 4;
      // Typing applies to question/answer cards; cloze and occlusion cards reveal in place.
      const typeAnswer = meta.typeAnswer === true && currentStudyCard.card_kind !== 'cloze' && currentStudyCard.card_kind !== 'image_occlusion';
      const previews = computeFsrs6PreviewAllRatings(
        currentStudyCard,
        meta,
        anki.desiredRetention
      );

      // Source PDF link check
      let sourceDocId = meta.docId;
      let sourcePage = meta.docPage;
      if (!sourceDocId && currentStudyCard.source_anchor_id) {
        const [dPart, pPart] = currentStudyCard.source_anchor_id.split('#p=');
        if (dPart) sourceDocId = dPart;
        if (pPart) sourcePage = parseInt(pPart, 10) || undefined;
      }
      const matchedDoc = sourceDocId
        ? ctx.docs.find((d) => d.id === sourceDocId)
        : undefined;

      const flagColors: Record<AnkiFlagColor, string> = {
        none: 'transparent',
        red: '#ef4444',
        orange: '#f97316',
        green: '#10b981',
        blue: '#3b82f6',
      };

      const frontRendered =
        currentStudyCard.card_kind === 'cloze'
          ? renderAnkiClozeMarkdown(currentStudyCard.front, isRevealed, state.obsidian.notes, ctx.docs)
          : renderObsidianMarkdownToHtml(currentStudyCard.front, state.obsidian.notes, ctx.docs, 1);

      const occlusionHtml =
        currentStudyCard.card_kind === 'image_occlusion'
          ? renderOcclusionCardStageHtml(meta, isRevealed)
          : '';

      const backRendered = renderObsidianMarkdownToHtml(
        currentStudyCard.back,
        state.obsidian.notes,
        ctx.docs,
        1
      );

      mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:12px 20px;">
        <div class="fks-anki-card-box" style="${meta.flag !== 'none' ? `border-top:4px solid ${flagColors[meta.flag]};` : ''}">
          <!-- Card Header Metadata & Provenance -->
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:12px;padding-bottom:8px;border-bottom:1px solid color-mix(in srgb,var(--q-veryverydark) 16%,transparent);">
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
              ${anki.cramActive ? `<span class="fks-badge fks-badge-warn">🔥 Cram Mode (${activeQueue.length} left)</span>` : `<span class="fks-badge">${activeQueue.length} due</span>`}
              <span class="fks-badge">${escapeHtml(currentStudyCard.deck_id || DEFAULT_ANKI_DECK)}</span>
              <span class="fks-badge">${escapeHtml(currentStudyCard.card_kind)}</span>
              ${isLeech ? `<span class="fks-badge fks-badge-danger" title="lapses >= 4">🩸 Leech (${currentStudyCard.lapses} lapses)</span>` : ''}
            </div>
            <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
              ${
                matchedDoc || sourceDocId
                  ? `<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-open-source-pdf">↗ Open Source PDF${sourcePage ? ` (p. ${sourcePage})` : ''}</button>`
                  : ''
              }
              <select class="fks-select" id="ank-flag-select" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));padding:2px 5px;" title="Card Flag Color">
                <option value="none" ${meta.flag === 'none' ? 'selected' : ''}>🏳️ No Flag</option>
                <option value="red" ${meta.flag === 'red' ? 'selected' : ''}>🚩 Red Flag</option>
                <option value="orange" ${meta.flag === 'orange' ? 'selected' : ''}>🟧 Orange Flag</option>
                <option value="green" ${meta.flag === 'green' ? 'selected' : ''}>🟩 Green Flag</option>
                <option value="blue" ${meta.flag === 'blue' ? 'selected' : ''}>🟦 Blue Flag</option>
              </select>
              ${
                currentStudyCard.card_kind !== 'cloze' && currentStudyCard.card_kind !== 'image_occlusion'
                  ? `<button class="fks-btn fks-btn-xs ${meta.typeAnswer ? 'fks-btn-primary' : ''}" id="ank-toggle-type" aria-pressed="${meta.typeAnswer ? 'true' : 'false'}" title="Type the answer before revealing it">⌨ Type answer</button>`
                  : ''
              }
              <button class="fks-btn fks-btn-xs" id="ank-bury-btn" title="Bury Until Tomorrow (B)">Bury (B)</button>
              <button class="fks-btn fks-btn-xs" id="ank-suspend-btn" title="Suspend Card (S)">Suspend (S)</button>
              ${ankiUi.ankiUndoStack.length > 0 ? `<button class="fks-btn fks-btn-xs" id="ank-undo-btn" title="Undo last rating (Ctrl+Z)">↶ Undo (Ctrl+Z)</button>` : ''}
            </div>
          </div>

          <!-- Front Prompt & Occlusion Canvas -->
          <div style="font-size:15px;line-height:1.6;">
            ${frontRendered}
            ${occlusionHtml}
          </div>

          ${
            !isRevealed
              ? `<div style="margin-top:22px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px;">
                  ${
                    typeAnswer
                      ? `<input class="fks-input fks-type-answer" id="ank-type-answer" aria-label="Type the answer, then press Enter" placeholder="Type the answer, then press Enter" value="${escapeHtml(ankiUi.typedAnswers[currentStudyCard.id] ?? '')}" autocomplete="off" spellcheck="false" />`
                      : ''
                  }
                  <button class="fks-btn fks-btn-primary" id="ank-show-answer" style="padding:9px 28px;font-size:13.5px;">${typeAnswer ? 'Check Answer (Enter)' : 'Show Answer (Space)'}</button>
                </div>`
              : `<div style="margin-top:16px;padding-top:14px;border-top:2px dashed color-mix(in srgb,var(--q-veryverydark) 22%,transparent);">
                  ${typeAnswer ? renderTypedAnswerComparisonHtml(ankiUi.typedAnswers[currentStudyCard.id] ?? '', currentStudyCard.back) : ''}
                  <div style="font-size:14px;line-height:1.6;">${backRendered}</div>
                  <div style="margin-top:10px;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);display:flex;justify-content:space-between;">
                    <span>FSRS-6 State: S = ${(currentStudyCard.stability || 0).toFixed(2)}d · D = ${(currentStudyCard.difficulty || 5).toFixed(2)} · Reps = ${currentStudyCard.reps} · Lapses = ${currentStudyCard.lapses ?? 0}</span>
                    <span>Desired Retention: ${Math.round(anki.desiredRetention * 100)}%</span>
                  </div>
                  <div class="fks-rating-bar">
                    <button class="fks-rate-btn" data-ank-rate="1" style="border-color:#dc2626;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-danger-text);">${escapeHtml(previews[1].label)}</span>
                      <span>Again (1)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="2" style="border-color:#d97706;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-warn-text);">${escapeHtml(previews[2].label)}</span>
                      <span>Hard (2)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="3" style="border-color:#059669;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-ok-text);">${escapeHtml(previews[3].label)}</span>
                      <span>Good (3)</span>
                    </button>
                    <button class="fks-rate-btn" data-ank-rate="4" style="border-color:#2563eb;">
                      <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-info-text);">${escapeHtml(previews[4].label)}</span>
                      <span>Easy (4)</span>
                    </button>
                  </div>
                </div>`
          }
        </div>
      </div>`;
    }
  } else if (anki.subView === 'create') {
    const deckOptionsHtml = allDecks
      .map(
        (d) =>
          `<option value="${escapeHtml(d)}" ${d === (anki.selectedDeck === 'ALL' ? DEFAULT_ANKI_DECK : anki.selectedDeck) ? 'selected' : ''}>${escapeHtml(d)}</option>`
      )
      .join('');

    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:14px 18px;display:flex;flex-direction:column;gap:14px;">
      <!-- 1-Click Auto-Generate Deck from Library Paper -->
      <div style="padding:12px 14px;border-radius:8px;background:color-mix(in srgb,var(--q-link) 9%,var(--q-surface));border:1px solid color-mix(in srgb,var(--q-link) 35%,transparent);">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div>
            <strong>⚡ 1-Click Auto-Generate FSRS Deck from Library Paper</strong>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Extracts anchored Reader highlights, abstract claims &amp; portal equations with live <code>↗ Open Source PDF</code> provenance.</div>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <select class="fks-select" id="ank-autogen-doc" style="max-width:280px;">
              ${
                ctx.docs.length === 0
                  ? `<option value="">No papers in Library yet</option>`
                  : ctx.docs
                      .map(
                        (d) =>
                          `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 40))}</option>`
                      )
                      .join('')
              }
            </select>
            <button class="fks-btn fks-btn-primary" id="ank-autogen-run">⚡ Generate Cards</button>
          </div>
        </div>
      </div>

      <!-- 4 Card Creators Tabs -->
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="fks-btn ${anki.creatorKind === 'basic' ? 'fks-btn-primary' : ''}" data-ank-creator="basic">1. Basic Card</button>
        <button class="fks-btn ${anki.creatorKind === 'bidirectional' ? 'fks-btn-primary' : ''}" data-ank-creator="bidirectional">2. Bidirectional (Forward + Reverse)</button>
        <button class="fks-btn ${anki.creatorKind === 'cloze' ? 'fks-btn-primary' : ''}" data-ank-creator="cloze">3. Cloze Deletion ({{c1::…}})</button>
        <button class="fks-btn ${anki.creatorKind === 'occlusion' ? 'fks-btn-primary' : ''}" data-ank-creator="occlusion">4. Visual Image / Formula Occlusion</button>
      </div>

      ${
        anki.creatorKind === 'occlusion'
          ? `<div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <label>Target Deck: <select class="fks-select" id="ank-occ-deck">${deckOptionsHtml}</select></label>
                <label>Diagram / Formula Canvas:
                  <select class="fks-select" id="ank-occ-preset">
                    <option value="iv_causal_dag" ${ankiUi.creatorOcclusionPreset === 'iv_causal_dag' ? 'selected' : ''}>Instrumental Variables Causal DAG</option>
                    <option value="transformer_attention" ${ankiUi.creatorOcclusionPreset === 'transformer_attention' ? 'selected' : ''}>Transformer Scaled Dot-Product Attention</option>
                    <option value="euler_bellman" ${ankiUi.creatorOcclusionPreset === 'euler_bellman' ? 'selected' : ''}>Bellman &amp; Stochastic Euler Equations</option>
                    <option value="prisma_flow" ${ankiUi.creatorOcclusionPreset === 'prisma_flow' ? 'selected' : ''}>PRISMA Systematic Review Flow</option>
                    <option value="custom_image" ${ankiUi.creatorOcclusionPreset === 'custom_image' ? 'selected' : ''}>Custom Uploaded Image</option>
                  </select>
                </label>
                <button class="fks-btn fks-btn-xs" id="ank-occ-upload">🖼️ Upload Image…</button>
                ${
                  ctx.docs.some((d) => d.doc_kind === 'pdf')
                    ? `<span style="display:inline-flex;gap:4px;align-items:center;">
                        <select class="fks-select" id="ank-occ-pdf-doc" aria-label="Paper to snapshot" style="max-width:220px;">
                          ${ctx.docs
                            .filter((d) => d.doc_kind === 'pdf')
                            .map((d) => `<option value="${escapeHtml(d.id)}" ${d.id === ankiUi.creatorSourceDocId ? 'selected' : ''}>${escapeHtml(d.citekey ? `@${d.citekey}` : d.title.slice(0, 40))}</option>`)
                            .join('')}
                        </select>
                        <input type="number" class="fks-input" id="ank-occ-pdf-page" aria-label="Page" min="1" value="${ankiUi.creatorSourcePage}" style="width:62px;" />
                        <button class="fks-btn fks-btn-xs" id="ank-occ-pdf-snap" title="Use this PDF page as the occlusion image">📄 Snapshot PDF page</button>
                      </span>`
                    : ''
                }
                <label style="display:inline-flex;align-items:center;gap:4px;font-weight:600;">
                  <input type="checkbox" id="ank-occ-hideall" ${ankiUi.creatorHideAllGuessOne ? 'checked' : ''} /> "Hide All, Guess One"
                </label>
              </div>
              <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">
                <b>Drag anywhere on the canvas below</b> to draw new occlusion mask rectangles over formulas or nodes:
              </div>
              <div class="fks-occlusion-stage" id="ank-occ-editor-stage" style="cursor:crosshair;">
                ${buildOcclusionBackdropSvg(ankiUi.creatorOcclusionPreset, ankiUi.creatorCustomImageUrl)}
                ${ankiUi.creatorOcclusionMasks
                  .map(
                    (m, i) => `<div style="position:absolute;left:${m.x}%;top:${m.y}%;width:${m.w}%;height:${m.h}%;background:rgba(234,88,12,0.82);color:#fff;border:2px solid #fff;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;pointer-events:none;">
                      #${i + 1}: ${escapeHtml(m.label)}
                    </div>`
                  )
                  .join('')}
                <div id="ank-occ-rubberband" style="display:none;position:absolute;border:2px dashed #ea580c;background:rgba(234,88,12,0.28);pointer-events:none;"></div>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                ${ankiUi.creatorOcclusionMasks
                  .map(
                    (m, idx) => `<span class="fks-badge">Mask #${idx + 1}: <input class="fks-input" data-occ-mask-label="${escapeHtml(m.id)}" aria-label="Mask ${idx + 1} label" value="${escapeHtml(m.label)}" style="width:110px;padding:1px 4px;font-size:max(11px, calc(11px * var(--q-fs, 1)));margin:0 4px;" /> <span data-occ-mask-del="${escapeHtml(m.id)}" style="cursor:pointer;">×</span></span>`
                  )
                  .join('')}
                <button class="fks-btn fks-btn-xs" id="ank-occ-add-box">+ Mask Box</button>
              </div>
              <input class="fks-input" id="ank-occ-prompt" value="Identify the highlighted masked component in the diagram:" placeholder="Prompt / Title" />
              <div style="display:flex;justify-content:flex-end;">
                <button class="fks-btn fks-btn-primary" id="ank-occ-save">Create ${ankiUi.creatorOcclusionMasks.length} Occlusion Card(s)</button>
              </div>
            </div>`
          : `<div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);display:flex;flex-direction:column;gap:10px;">
              <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <label>Deck: <select class="fks-select" id="ank-new-deck">${deckOptionsHtml}</select></label>
                <label>Link @Paper:
                  <select class="fks-select" id="ank-new-doc">
                    <option value="">None</option>
                    ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 30))}</option>`).join('')}
                  </select>
                </label>
                <label>Page: <input type="number" class="fks-input" id="ank-new-page" value="1" min="1" style="width:58px;" /></label>
                <label>Tags: <input class="fks-input" id="ank-new-tags" placeholder="econometrics, theorem" style="width:140px;" /></label>
              </div>

              ${
                anki.creatorKind === 'cloze'
                  ? `<div style="display:flex;justify-content:space-between;align-items:center;">
                      <span style="font-weight:700;">Cloze Text (select phrase &amp; click Wrap Cloze):</span>
                      <div style="display:flex;gap:5px;">
                        <input class="fks-input" id="ank-cloze-hint" placeholder="Optional hint" style="width:115px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
                        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-wrap-cloze-btn">[Wrap Cloze {{c1::…}}]</button>
                      </div>
                    </div>`
                  : `<div style="font-weight:700;">${anki.creatorKind === 'bidirectional' ? 'Concept / Term (Side A — generates A→B and B→A):' : 'Front (Question / Equation Prompt):'}</div>`
              }
              <textarea class="fks-textarea" id="ank-new-front" rows="3" placeholder="${anki.creatorKind === 'cloze' ? 'The Gauss-Markov theorem establishes that OLS is {{c1::BLUE::optimality}} under spherical errors.' : 'Enter prompt with Markdown or $KaTeX$ math…'}"></textarea>

              <div style="font-weight:700;">${anki.creatorKind === 'cloze' ? 'Back Extra / Commentary:' : anki.creatorKind === 'bidirectional' ? 'Definition / Counterpart (Side B):' : 'Back (Answer & Proof):'}</div>
              <textarea class="fks-textarea" id="ank-new-back" rows="3" placeholder="Supporting explanation, citation, or $$display equation$$…"></textarea>

              <div style="display:flex;justify-content:${anki.creatorKind === 'cloze' ? 'flex-end' : 'space-between'};align-items:center;gap:8px;">
                ${anki.creatorKind === 'cloze' ? '' : `<label class="fks-check-row"><input type="checkbox" id="ank-new-typeans" /> Type the answer when studying</label>`}
                <button class="fks-btn fks-btn-primary" id="ank-save-card-btn">
                  ${anki.creatorKind === 'bidirectional' ? '+ Add Forward & Reverse Cards (2)' : '+ Add Card to Deck'}
                </button>
              </div>
            </div>`
      }
    </div>`;
  } else if (anki.subView === 'browse') {
    const bq = anki.browserQuery.trim().toLowerCase();
    const filteredCards = anki.cards.filter((c) => {
      if (!cardBelongsToDeckFilter(c, anki.selectedDeck)) return false;
      const m = anki.cardMeta[c.id];
      if (anki.browserFilter === 'due' && !isCardDueToday(c, m)) return false;
      if (anki.browserFilter === 'new' && (c.reps ?? 0) > 0) return false;
      if (anki.browserFilter === 'leech' && (c.lapses ?? 0) < 4) return false;
      if (anki.browserFilter === 'suspended' && !m?.suspended) return false;
      if (anki.browserFilter === 'flagged' && (!m || m.flag === 'none')) return false;
      if (anki.browserFilter === 'cloze' && c.card_kind !== 'cloze') return false;
      if (anki.browserFilter === 'occlusion' && c.card_kind !== 'image_occlusion') return false;
      if (!bq) return true;
      return (
        c.front.toLowerCase().includes(bq) ||
        c.back.toLowerCase().includes(bq) ||
        (c.deck_id || '').toLowerCase().includes(bq) ||
        (m?.tags || []).some((t) => t.toLowerCase().includes(bq))
      );
    });

    mainSubHtml = `<div style="flex:1;overflow:auto;padding:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <input class="fks-input" id="ank-browse-q" value="${escapeHtml(anki.browserQuery)}" placeholder="Search front, back, #tags…" style="width:210px;" />
          <select class="fks-select" id="ank-browse-filter">
            <option value="all" ${anki.browserFilter === 'all' ? 'selected' : ''}>All Cards (${anki.cards.length})</option>
            <option value="due" ${anki.browserFilter === 'due' ? 'selected' : ''}>Due Today</option>
            <option value="new" ${anki.browserFilter === 'new' ? 'selected' : ''}>New Unseen</option>
            <option value="leech" ${anki.browserFilter === 'leech' ? 'selected' : ''}>🩸 Leeches (lapses ≥ 4) (${leechCards.length})</option>
            <option value="suspended" ${anki.browserFilter === 'suspended' ? 'selected' : ''}>Suspended</option>
            <option value="flagged" ${anki.browserFilter === 'flagged' ? 'selected' : ''}>Flagged</option>
            <option value="cloze" ${anki.browserFilter === 'cloze' ? 'selected' : ''}>Cloze Only</option>
            <option value="occlusion" ${anki.browserFilter === 'occlusion' ? 'selected' : ''}>Occlusion Only</option>
          </select>
        </div>
        <span class="fks-badge">${filteredCards.length} matching cards</span>
      </div>
      <table class="fks-table">
        <thead>
          <tr>
            <th>Deck</th>
            <th>Kind</th>
            <th>Front Prompt</th>
            <th>FSRS (S / D / Lapses)</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${filteredCards
            .map((c) => {
              const m = anki.cardMeta[c.id];
              const leech = (c.lapses ?? 0) >= 4;
              return `<tr>
                <td>${escapeHtml(c.deck_id || DEFAULT_ANKI_DECK)}</td>
                <td><span class="fks-badge">${escapeHtml(c.card_kind)}</span></td>
                <td style="max-width:300px;">${escapeHtml(c.front.slice(0, 95))}${c.front.length > 95 ? '…' : ''}</td>
                <td>S=${(c.stability || 0).toFixed(1)}d · D=${(c.difficulty || 5).toFixed(1)} · L=${c.lapses ?? 0} ${leech ? '<span class="fks-badge fks-badge-danger">🩸 Leech</span>' : ''}</td>
                <td>${m?.suspended ? '<span class="fks-badge fks-badge-warn">Suspended</span>' : isCardDueToday(c, m) ? '<span class="fks-badge fks-badge-ok">Due</span>' : 'Scheduled'}</td>
                <td style="white-space:nowrap;">
                  ${m?.docId ? `<button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(m.docId)}" data-fks-doc-page="${m.docPage ?? 1}">↗ PDF</button>` : ''}
                  <button class="fks-btn fks-btn-xs" data-ank-toggle-susp="${escapeHtml(c.id)}">${m?.suspended ? 'Unsuspend' : 'Suspend'}</button>
                  <button class="fks-btn fks-btn-xs" data-ank-del-card="${escapeHtml(c.id)}" aria-label="Delete card" title="Delete card">×</button>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
  } else if (anki.subView === 'stats') {
    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px;">
      ${build365ReviewHeatmapHtml(anki.reviewHistoryByDay)}
      ${build30DayDueForecastSvgHtml(anki)}
      ${buildRetrievabilityCurveSvgHtml(anki)}
    </div>`;
  } else {
    // Export / Import & AnkiConnect (127.0.0.1:8765) Push ('sync')
    mainSubHtml = `<div style="flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:14px;">
      <div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
        <h3 style="margin-top:0;">📦 Anki packages and text files</h3>
        <p style="font-size:12px;color:var(--q-muted);">${
          isTauriRuntime()
            ? 'An .apkg package opens in Anki Desktop, AnkiMobile and AnkiDroid with decks, tags and cloze notes; cards arrive there as new cards. Importing an .apkg updates cards that came from the same Anki notes.'
            : 'Anki .apkg packages are written and read by the desktop app. In the browser, use the tab-separated text file: Anki imports it with File › Import, and exports it as “Notes in Plain Text”.'
        } The exports cover the deck picked on the left (“${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}”).</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${isTauriRuntime() ? '<button class="fks-btn fks-btn-primary" id="ank-export-apkg">⬇ Export Anki package (.apkg)</button><button class="fks-btn" id="ank-import-apkg">⬆ Import Anki package (.apkg)</button>' : ''}
          <button class="fks-btn ${isTauriRuntime() ? '' : 'fks-btn-primary'}" id="ank-export-tsv">⬇ Export tab-separated (.txt)</button>
          <button class="fks-btn" id="ank-import-tsv">⬆ Import tab-separated (.txt)</button>
        </div>
        <p style="font-size:12px;color:var(--q-muted);margin-bottom:4px;">A Folio backup keeps FSRS review history, image-occlusion masks and flags, which Anki files cannot hold.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="fks-btn" id="ank-export-backup">⬇ Save Folio backup (.json)</button>
          <button class="fks-btn" id="ank-import-backup">⬆ Restore Folio backup</button>
        </div>
      </div>

      <div style="padding:14px;border-radius:8px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 24%,transparent);">
        <h3 style="margin-top:0;">🔌 Sync with Anki through AnkiConnect</h3>
        <p style="font-size:12px;color:var(--q-muted);">Works with Anki Desktop running on this computer with the AnkiConnect add-on (<code>2055492159</code>). Send adds new cards and updates cards sent before; Pull brings an Anki deck in and updates cards that came from it.</p>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input class="fks-input" id="ank-connect-url" aria-label="AnkiConnect address" value="${escapeHtml(anki.ankiConnectUrl)}" style="width:230px;" />
          <button class="fks-btn" id="ank-connect-ping">Check connection</button>
          <button class="fks-btn fks-btn-primary" id="ank-connect-push">Send “${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}” to Anki</button>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px;">
          <input class="fks-input" id="ank-connect-pull-deck" aria-label="Anki deck to pull" placeholder="Anki deck name${anki.selectedDeck === 'ALL' ? '' : ` (default: ${escapeHtml(anki.selectedDeck)})`}" style="width:260px;" />
          <button class="fks-btn" id="ank-connect-pull">⬇ Pull deck from Anki</button>
        </div>
        <pre style="margin-top:10px;padding:8px 10px;border-radius:6px;background:color-mix(in srgb,var(--q-veryverydark) 8%,var(--q-surface));font-size:max(11px, calc(11.5px * var(--q-fs, 1)));white-space:pre-wrap;">${escapeHtml(anki.lastAnkiConnectLog)}</pre>
      </div>
    </div>`;
  }
  return mainSubHtml;
}

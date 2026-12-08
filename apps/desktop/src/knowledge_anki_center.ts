// Anki studio centre sub-view markup: study, create, browse and stats.

import type { SrsCardItem } from './bridge';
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
import { escapeHtml } from './knowledge_util';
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
      mainSubHtml = `<div class="is-aeee101">
        <div class="is-91a8701 fks-anki-card-box">
          <h2 class="is-d462248">🎉 Deck Caught Up!</h2>
          <p class="is-81b933e">Zero scheduled cards remain due right now in <b>${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}</b>.</p>
          <div class="is-a46fad9">
            <button class="fks-btn fks-btn-primary" id="ank-empty-start-cram">🔥 Launch Custom Cram / Exam Mode</button>
            <button class="fks-btn" id="ank-empty-go-create">+ Create or Auto-Generate Cards</button>
            ${ankiUi.ankiUndoStack.length > 0 ? `<button class="fks-btn" id="ank-undo-btn">↶ Undo Last Rating (Z)</button>` : ''}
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

      mainSubHtml = `<div class="is-8cb2c4a">
        <div class="fks-anki-card-box" style="${meta.flag !== 'none' ? `border-top:4px solid ${flagColors[meta.flag]};` : ''}">
          <!-- Card Header Metadata & Provenance -->
          <div class="is-08c3d8a">
            <div class="is-a720e0b">
              ${anki.cramActive ? `<span class="fks-badge fks-badge-warn">🔥 Cram Mode (${activeQueue.length} left)</span>` : `<span class="fks-badge">${activeQueue.length} due</span>`}
              <span class="fks-badge">${escapeHtml(currentStudyCard.deck_id || 'Research::Core Claims')}</span>
              <span class="fks-badge">${escapeHtml(currentStudyCard.card_kind)}</span>
              ${isLeech ? `<span class="fks-badge fks-badge-danger" title="lapses >= 4">🩸 Leech (${currentStudyCard.lapses} lapses)</span>` : ''}
            </div>
            <div class="is-a720e0b">
              ${
                matchedDoc || sourceDocId
                  ? `<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-open-source-pdf">↗ Open Source PDF${sourcePage ? ` (p. ${sourcePage})` : ''}</button>`
                  : ''
              }
              <select class="is-65dacbc fks-select" id="ank-flag-select" title="Card Flag Color">
                <option value="none" ${meta.flag === 'none' ? 'selected' : ''}>🏳️ No Flag</option>
                <option value="red" ${meta.flag === 'red' ? 'selected' : ''}>🚩 Red Flag</option>
                <option value="orange" ${meta.flag === 'orange' ? 'selected' : ''}>🟧 Orange Flag</option>
                <option value="green" ${meta.flag === 'green' ? 'selected' : ''}>🟩 Green Flag</option>
                <option value="blue" ${meta.flag === 'blue' ? 'selected' : ''}>🟦 Blue Flag</option>
              </select>
              <button class="fks-btn fks-btn-xs" id="ank-bury-btn" title="Bury Until Tomorrow (B)">Bury (B)</button>
              <button class="fks-btn fks-btn-xs" id="ank-suspend-btn" title="Suspend Card (S)">Suspend (S)</button>
              ${ankiUi.ankiUndoStack.length > 0 ? `<button class="fks-btn fks-btn-xs" id="ank-undo-btn" title="Undo Last Rating (Z)">↶ Undo (Z)</button>` : ''}
            </div>
          </div>

          <!-- Front Prompt & Occlusion Canvas -->
          <div class="is-fd03a44">
            ${frontRendered}
            ${occlusionHtml}
          </div>

          ${
            !isRevealed
              ? `<div class="is-e79ba7c">
                  <button class="is-45c5575 fks-btn fks-btn-primary" id="ank-show-answer">Show Answer (Space)</button>
                </div>`
              : `<div class="is-0002f2f">
                  <div class="is-14d8745">${backRendered}</div>
                  <div class="is-3955a7d">
                    <span>FSRS-6 State: S = ${(currentStudyCard.stability || 0).toFixed(2)}d · D = ${(currentStudyCard.difficulty || 5).toFixed(2)} · Reps = ${currentStudyCard.reps} · Lapses = ${currentStudyCard.lapses ?? 0}</span>
                    <span>Desired Retention: ${Math.round(anki.desiredRetention * 100)}%</span>
                  </div>
                  <div class="fks-rating-bar">
                    <button class="is-b94d32a fks-rate-btn" data-ank-rate="1">
                      <span class="is-6a8e5cb">${escapeHtml(previews[1].label)}</span>
                      <span>Again (1)</span>
                    </button>
                    <button class="is-0ff0d71 fks-rate-btn" data-ank-rate="2">
                      <span class="is-df4ddc3">${escapeHtml(previews[2].label)}</span>
                      <span>Hard (2)</span>
                    </button>
                    <button class="is-2708d82 fks-rate-btn" data-ank-rate="3">
                      <span class="is-6ffa514">${escapeHtml(previews[3].label)}</span>
                      <span>Good (3)</span>
                    </button>
                    <button class="is-283945c fks-rate-btn" data-ank-rate="4">
                      <span class="is-07d4379">${escapeHtml(previews[4].label)}</span>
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
          `<option value="${escapeHtml(d)}" ${d === (anki.selectedDeck === 'ALL' ? 'Research::Core Claims' : anki.selectedDeck) ? 'selected' : ''}>${escapeHtml(d)}</option>`
      )
      .join('');

    mainSubHtml = `<div class="is-254bf9c">
      <!-- 1-Click Auto-Generate Deck from Library Paper -->
      <div class="is-637cab4">
        <div class="is-083eb7a">
          <div>
            <strong>⚡ 1-Click Auto-Generate FSRS Deck from Library Paper</strong>
            <div class="is-d85a8c0">Extracts anchored Reader highlights, abstract claims &amp; portal equations with live <code>↗ Open Source PDF</code> provenance.</div>
          </div>
          <div class="is-c87525a">
            <select class="is-2f3f7d7 fks-select" id="ank-autogen-doc">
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
      <div class="is-6157e89">
        <button class="fks-btn ${anki.creatorKind === 'basic' ? 'fks-btn-primary' : ''}" data-ank-creator="basic">1. Basic Card</button>
        <button class="fks-btn ${anki.creatorKind === 'bidirectional' ? 'fks-btn-primary' : ''}" data-ank-creator="bidirectional">2. Bidirectional (Forward + Reverse)</button>
        <button class="fks-btn ${anki.creatorKind === 'cloze' ? 'fks-btn-primary' : ''}" data-ank-creator="cloze">3. Cloze Deletion ({{c1::…}})</button>
        <button class="fks-btn ${anki.creatorKind === 'occlusion' ? 'fks-btn-primary' : ''}" data-ank-creator="occlusion">4. Visual Image / Formula Occlusion</button>
      </div>

      ${
        anki.creatorKind === 'occlusion'
          ? `<div class="is-07f75a3">
              <div class="is-06307df">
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
                <label class="is-cc6cadb">
                  <input type="checkbox" id="ank-occ-hideall" ${ankiUi.creatorHideAllGuessOne ? 'checked' : ''} /> "Hide All, Guess One"
                </label>
              </div>
              <div class="is-d85a8c0">
                <b>Drag anywhere on the canvas below</b> to draw new occlusion mask rectangles over formulas or nodes:
              </div>
              <div class="is-840b5e0 fks-occlusion-stage" id="ank-occ-editor-stage">
                ${buildOcclusionBackdropSvg(ankiUi.creatorOcclusionPreset, ankiUi.creatorCustomImageUrl)}
                ${ankiUi.creatorOcclusionMasks
                  .map(
                    (m, i) => `<div style="position:absolute;left:${m.x}%;top:${m.y}%;width:${m.w}%;height:${m.h}%;background:rgba(234,88,12,0.82);color:#fff;border:2px solid #fff;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;pointer-events:none;">
                      #${i + 1}: ${escapeHtml(m.label)}
                    </div>`
                  )
                  .join('')}
                <div id="ank-occ-rubberband" class="is-74ed6c1"></div>
              </div>
              <div class="is-8360799">
                ${ankiUi.creatorOcclusionMasks
                  .map(
                    (m, idx) => `<span class="fks-badge">Mask #${idx + 1}: <input class="is-e1fbc76 fks-input" data-occ-mask-label="${escapeHtml(m.id)}" aria-label="Mask ${idx + 1} label" value="${escapeHtml(m.label)}" /> <span data-occ-mask-del="${escapeHtml(m.id)}" class="is-3b6a3a6">×</span></span>`
                  )
                  .join('')}
                <button class="fks-btn fks-btn-xs" id="ank-occ-add-box">+ Mask Box</button>
              </div>
              <input class="fks-input" id="ank-occ-prompt" value="Identify the highlighted masked component in the diagram:" placeholder="Prompt / Title" />
              <div class="is-b5c9733">
                <button class="fks-btn fks-btn-primary" id="ank-occ-save">Create ${ankiUi.creatorOcclusionMasks.length} Occlusion Card(s)</button>
              </div>
            </div>`
          : `<div class="is-07f75a3">
              <div class="is-58703f1">
                <label>Deck: <select class="fks-select" id="ank-new-deck">${deckOptionsHtml}</select></label>
                <label>Link @Paper:
                  <select class="fks-select" id="ank-new-doc">
                    <option value="">None</option>
                    ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 30))}</option>`).join('')}
                  </select>
                </label>
                <label>Page: <input type="number" class="is-6d96246 fks-input" id="ank-new-page" value="1" min="1" /></label>
                <label>Tags: <input class="is-830eb98 fks-input" id="ank-new-tags" placeholder="econometrics, theorem" /></label>
              </div>

              ${
                anki.creatorKind === 'cloze'
                  ? `<div class="is-13313b1">
                      <span class="is-e3ec02a">Cloze Text (select phrase &amp; click Wrap Cloze):</span>
                      <div class="is-31a824a">
                        <input class="is-0bfcf3f fks-input" id="ank-cloze-hint" placeholder="Optional hint" />
                        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-wrap-cloze-btn">[Wrap Cloze {{c1::…}}]</button>
                      </div>
                    </div>`
                  : `<div class="is-e3ec02a">${anki.creatorKind === 'bidirectional' ? 'Concept / Term (Side A — generates A→B and B→A):' : 'Front (Question / Equation Prompt):'}</div>`
              }
              <textarea class="fks-textarea" id="ank-new-front" rows="3" placeholder="${anki.creatorKind === 'cloze' ? 'The Gauss-Markov theorem establishes that OLS is {{c1::BLUE::optimality}} under spherical errors.' : 'Enter prompt with Markdown or $KaTeX$ math…'}"></textarea>

              <div class="is-e3ec02a">${anki.creatorKind === 'cloze' ? 'Back Extra / Commentary:' : anki.creatorKind === 'bidirectional' ? 'Definition / Counterpart (Side B):' : 'Back (Answer & Proof):'}</div>
              <textarea class="fks-textarea" id="ank-new-back" rows="3" placeholder="Supporting explanation, citation, or $$display equation$$…"></textarea>

              <div class="is-b5c9733">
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

    mainSubHtml = `<div class="is-03d5d53">
      <div class="is-1ba2648">
        <div class="is-c87525a">
          <input class="is-4854a4d fks-input" id="ank-browse-q" value="${escapeHtml(anki.browserQuery)}" placeholder="Search front, back, #tags…" />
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
                <td>${escapeHtml(c.deck_id || 'Research::Core Claims')}</td>
                <td><span class="fks-badge">${escapeHtml(c.card_kind)}</span></td>
                <td class="is-aef3df2">${escapeHtml(c.front.slice(0, 95))}${c.front.length > 95 ? '…' : ''}</td>
                <td>S=${(c.stability || 0).toFixed(1)}d · D=${(c.difficulty || 5).toFixed(1)} · L=${c.lapses ?? 0} ${leech ? '<span class="fks-badge fks-badge-danger">🩸 Leech</span>' : ''}</td>
                <td>${m?.suspended ? '<span class="fks-badge fks-badge-warn">Suspended</span>' : isCardDueToday(c, m) ? '<span class="fks-badge fks-badge-ok">Due</span>' : 'Scheduled'}</td>
                <td class="is-86abdab">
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
    mainSubHtml = `<div class="is-58d5002">
      ${build365ReviewHeatmapHtml(anki.reviewHistoryByDay)}
      ${build30DayDueForecastSvgHtml(anki)}
      ${buildRetrievabilityCurveSvgHtml(anki)}
    </div>`;
  } else {
    // Export / Import & AnkiConnect (127.0.0.1:8765) Push ('sync')
    mainSubHtml = `<div class="is-9920e51">
      <div class="is-9ea6e4c">
        <h3 class="is-d462248">📦 Anki Tab-Separated (.txt) &amp; JSON .apkg-Manifest Export / Import</h3>
        <p class="is-5174fec">Export decks as standard Anki Desktop tab-separated files or full FSRS-6 + Occlusion <code>.apkg.json</code> manifests.</p>
        <div class="is-3de8f98">
          <button class="fks-btn fks-btn-primary" id="ank-export-tsv">⬇ Export Anki Tab-Separated (.txt)</button>
          <button class="fks-btn fks-btn-primary" id="ank-export-apkg">⬇ Export .apkg-Manifest (.apkg.json)</button>
          <button class="fks-btn" id="ank-import-tsv">⬆ Import TSV (.txt)</button>
          <button class="fks-btn" id="ank-import-apkg">⬆ Import .apkg-Manifest (.json)</button>
        </div>
      </div>

      <div class="is-9ea6e4c">
        <h3 class="is-d462248">🔌 AnkiConnect (127.0.0.1:8765) Live JSON-RPC v6 Push</h3>
        <p class="is-5174fec">Pushes cards in the selected deck directly to a local Anki Desktop instance running the AnkiConnect add-on (<code>2055492159</code>).</p>
        <div class="is-06307df">
          <input class="is-45d1f59 fks-input" id="ank-connect-url" aria-label="AnkiConnect address" value="${escapeHtml(anki.ankiConnectUrl)}" />
          <button class="fks-btn" id="ank-connect-ping">Ping AnkiConnect</button>
          <button class="fks-btn fks-btn-primary" id="ank-connect-push">🚀 Push "${escapeHtml(anki.selectedDeck === 'ALL' ? 'All Decks' : anki.selectedDeck)}" to Anki</button>
        </div>
        <pre class="is-b2210ca">${escapeHtml(anki.lastAnkiConnectLog)}</pre>
      </div>
    </div>`;
  }
  return mainSubHtml;
}

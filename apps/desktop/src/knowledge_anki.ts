// Anki-style study studio: FSRS-6 reviews, card creation (cloze and occlusion), browser, stats and AnkiConnect sync.
import type { SrsCardItem } from './bridge';
import { html } from './html_util';
import { icon } from './icons';
import type { FsrsRating } from './fsrs6_core';
import { computeAnkiStreakDays, isCardDueToday } from './knowledge_actions';
import { loadSuiteState } from './knowledge_state';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { checkRatingHistory, rateStudyCard, undoRating } from './knowledge_anki_rating';
import { ankiUi } from './knowledge_anki_ui_state';
import { escapeHtml } from './knowledge_util';
import { renderAnkiCenterHtml } from './knowledge_anki_center';
import { wireAnkiStudyControls } from './knowledge_anki_study';
import { wireAnkiCardCreators } from './knowledge_anki_creator';
import { wireAnkiBrowser, wireAnkiExportImport } from './knowledge_anki_io';
import { cardBelongsToDeckFilter, computeDeckCounts, getAllDeckPaths } from './knowledge_anki_render';

export function renderAnkiSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const anki = state.anki;
  checkRatingHistory(state);
  const allDecks = getAllDeckPaths(anki);
  const allCounts = computeDeckCounts(anki, 'ALL');
  const leechCards = anki.cards.filter((c) => (c.lapses ?? 0) >= 4);

  // Determine active study queue (either Custom Cram Mode or FSRS Scheduled Due Queue)
  const activeQueue: SrsCardItem[] = anki.cramActive
    ? anki.cramQueueIds
        .map((id) => anki.cards.find((c) => c.id === id))
        .filter((c): c is SrsCardItem => Boolean(c))
    : anki.cards.filter(
        (c) =>
          cardBelongsToDeckFilter(c, anki.selectedDeck) &&
          isCardDueToday(c, anki.cardMeta[c.id])
      );

  const currentStudyCard = activeQueue[0] ?? null;
  if (currentStudyCard && ankiUi.studyAnswerRevealedCardId !== currentStudyCard.id) {
    ankiUi.studyAnswerRevealedCardId = null;
  }
  const isRevealed =
    currentStudyCard !== null && ankiUi.studyAnswerRevealedCardId === currentStudyCard.id;

  let ratingPending = false;
  const applyRatingToCurrentCard = async (rating: FsrsRating) => {
    if (!currentStudyCard || ratingPending) return;
    ratingPending = true;
    const result = await rateStudyCard(state, currentStudyCard.id, rating);
    ratingPending = false;
    if (typeof result === 'string') {
      ctx.onToast(result === 'changed' ? 'Study data changed. Check the latest card before rating it.'
        : 'Could not save the rating. Check storage and retry.');
      return rerender();
    }
    if (result.completed) ctx.onToast('Completed Custom Cram / Exam Session.');
    ankiUi.studyAnswerRevealedCardId = null;
    delete ankiUi.typedAnswers[currentStudyCard.id];
    ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
    if (result.lapses >= 4 && rating === 1) {
      ctx.onToast(`🩸 Leech Alert: card reached ${result.lapses} lapses! Consider rewriting as simpler Cloze.`);
    }
    rerender();
  };

  const undoLastAnkiRating = async () => {
    if (ratingPending) return;
    ratingPending = true;
    const status = await undoRating();
    ratingPending = false;
    if (status === 'empty') return ctx.onToast('Nothing to undo.');
    if (status === 'saved') {
      ankiUi.studyAnswerRevealedCardId = null;
      ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
      ctx.onToast('Undid last FSRS-6 review rating.');
    } else {
      ctx.onToast(status === 'changed' ? 'This rating is out of date. Your saved study data is unchanged.'
        : 'Could not undo the rating. Check storage and retry.');
    }
    rerender();
  };
  const mainSubHtml = renderAnkiCenterHtml({ activeQueue, allDecks, anki, ctx, currentStudyCard, isRevealed, leechCards, state });

  // Collect all unique card tags for Cram filter
  const allAnkiTags = Array.from(
    new Set(Object.values(anki.cardMeta).flatMap((m) => m.tags))
  ).sort();

  host.innerHTML = `
    <!-- Left Hierarchical Deck Explorer & FSRS Controls -->
    <aside class="is-23724e1 fks-sidebar">
      <div class="fks-section-title">
        <span>Decks</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-new-subdeck">+ Subdeck</button>
      </div>

      <!-- All Decks Root -->
      ${html`<button type="button" class="fks-note-item ${anki.selectedDeck === 'ALL' ? 'is-active' : ''}"
          data-ank-select-deck="ALL" aria-pressed="${String(anki.selectedDeck === 'ALL')}">
        <span>${icon('cards', 14)} All decks</span>
        <span class="is-1ecdca2">
          <span class="fks-deck-count fks-deck-new" title="New cards">N ${allCounts.newCnt}</span>
          <span class="fks-deck-count fks-deck-learn" title="Cards in learning">L ${allCounts.learnCnt}</span>
          <span class="fks-deck-count fks-deck-due" title="Cards due">D ${allCounts.dueCnt}</span>
        </span>
      </button>`}

      <div class="is-1f53cf1">
        ${allDecks
          .map((deckPath) => {
            const depth = deckPath.split('::').length - 1;
            const shortName = deckPath.split('::').pop() || deckPath;
            const c = computeDeckCounts(anki, deckPath);
            return html`<button type="button" class="fks-note-item ${anki.selectedDeck === deckPath ? 'is-active' : ''}"
                data-ank-select-deck="${deckPath}" aria-pressed="${String(anki.selectedDeck === deckPath)}" style="padding-left:${8 + Math.min(depth, 6) * 14}px;">
              <span class="is-fb7680b" title="${deckPath}">${depth > 0 ? '↳' : icon('folder', 14)} ${shortName}</span>
              <span class="is-1ecdca2">
                <span class="fks-deck-count fks-deck-new" title="New cards">N ${c.newCnt}</span>
                <span class="fks-deck-count fks-deck-learn" title="Cards in learning">L ${c.learnCnt}</span>
                <span class="fks-deck-count fks-deck-due" title="Cards due">D ${c.dueCnt}</span>
              </span>
            </button>`;
          })
          .join('')}
      </div>

      <!-- Desired Retention Slider (75% .. 97%) -->
      <div class="is-06abdaa">
        <div class="is-491c4b6">
          <span>Desired retention</span>
          <span class="is-2c71f71">${Math.round(anki.desiredRetention * 100)}%</span>
        </div>
        <input type="range" id="ank-retention-slider" aria-label="Desired retention (percent)" min="75" max="97" step="1" value="${Math.round(anki.desiredRetention * 100)}" class="is-ad929ba" />
        <div class="is-ee8c3a8">
          <span>75% (Fewer reps)</span>
          <span>90% Default</span>
          <span>97% (Exam)</span>
        </div>
      </div>

      <!-- Custom Cram / Filtered Exam Mode -->
      <div class="is-dea3fd5">
        <div class="fks-section-title"><span>Cram session</span></div>
        <select class="is-ca07412 fks-select" id="ank-cram-tag">
          <option value="">Any Tag</option>
          ${allAnkiTags.map((t) => `<option value="${escapeHtml(t)}" ${t === anki.cramTag ? 'selected' : ''}>#${escapeHtml(t)}</option>`).join('')}
        </select>
        <label class="is-17699c8">
          <input type="checkbox" id="ank-cram-leeches" ${anki.cramLeechesOnly ? 'checked' : ''} /> Leeches Only (${leechCards.length})
        </label>
        ${
          anki.cramActive
            ? `<button class="fks-btn fks-btn-xs" id="ank-stop-cram">⏹ Exit Cram Session</button>`
            : html`<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-start-cram" title="Study cards regardless of due date">${icon('play', 14)} Start cram session</button>`
        }
      </div>
    </aside>

    <!-- Main Anki Workspace -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div class="fks-view-options" role="group" aria-label="Study view">
          ${([
            ['study', 'cards', `Study (${activeQueue.length})`],
            ['create', 'plus', 'Create cards'],
            ['browse', 'search', 'Browse'],
            ['stats', 'chart', 'Heatmap & forecast'],
            ['sync', 'sync', 'Export & AnkiConnect'],
          ] as const).map(([view, glyph, label]) => html`<button class="fks-btn fks-btn-xs ${anki.subView === view ? 'fks-btn-primary' : ''}"
            data-ank-view="${view}" aria-pressed="${String(anki.subView === view)}">${icon(glyph, 14)} ${label}</button>`).join('')}
        </div>
        <div class="is-25b5288">
          <span class="fks-badge fks-badge-ok">Streak ${computeAnkiStreakDays(anki.reviewHistoryByDay)}d</span>
          ${leechCards.length > 0 ? `<span class="fks-badge fks-badge-danger">${leechCards.length} Leech${leechCards.length > 1 ? 'es' : ''}</span>` : ''}
        </div>
      </div>
      ${mainSubHtml}
    </section>
  `;
  wireAnkiStudyControls({ anki, applyRatingToCurrentCard, ctx, currentStudyCard, host, isRevealed, rerender, state, undoLastAnkiRating });
  wireAnkiCardCreators({ anki, ctx, host, rerender, state });
  wireAnkiBrowser({ anki, ctx, host, rerender, state });
  wireAnkiExportImport({ anki, ctx, host, rerender, state });
}


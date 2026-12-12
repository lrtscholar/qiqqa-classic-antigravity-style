// Anki-style study studio: FSRS-6 reviews, card creation (cloze and occlusion), browser, stats and AnkiConnect sync.
import type { SrsCardItem } from './bridge';
import { computeFsrs6PreviewAllRatings } from './fsrs6_core';
import type { FsrsRating } from './fsrs6_core';
import { computeAnkiStreakDays, isCardDueToday } from './knowledge_actions';
import { loadSuiteState, persistSuiteView } from './knowledge_state';
import type { AnkiCardExtraMeta, KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { ankiUi } from './knowledge_anki_ui_state';
import { escapeHtml, todayIsoDate } from './knowledge_util';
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
    const existingMeta: AnkiCardExtraMeta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    const today = todayIsoDate();

    // Push Undo Snapshot (with the cram queue, so undo puts the card back in the session)
    const undo = {
      cramQueueIds: anki.cramActive ? [...anki.cramQueueIds] : undefined,
      cardSnapshot: { ...currentStudyCard },
      metaSnapshot: {
        ...existingMeta,
        tags: [...existingMeta.tags],
      },
      dayIso: today,
      prevDayCount: anki.reviewHistoryByDay[today] ?? 0,
    };

    const previews = computeFsrs6PreviewAllRatings(
      currentStudyCard,
      existingMeta,
      anki.desiredRetention
    );
    const chosen = previews[rating];

    currentStudyCard.stability = chosen.nextStability;
    currentStudyCard.difficulty = chosen.nextDifficulty;
    currentStudyCard.reps = (currentStudyCard.reps ?? 0) + 1;
    currentStudyCard.lapses = chosen.nextLapses;
    currentStudyCard.state = chosen.nextState;
    currentStudyCard.due_at_ms = chosen.nextDueMs;

    existingMeta.lastReviewMs = Date.now();
    anki.cardMeta[currentStudyCard.id] = existingMeta;
    anki.reviewHistoryByDay[today] = (anki.reviewHistoryByDay[today] ?? 0) + 1;

    if (anki.cramActive) {
      if (rating === 1) {
        // Re-append missed card to end of cram session
        anki.cramQueueIds = [...anki.cramQueueIds.slice(1), currentStudyCard.id];
      } else {
        anki.cramQueueIds = anki.cramQueueIds.slice(1);
        if (anki.cramQueueIds.length === 0) {
          anki.cramActive = false;
        }
      }
    }

    if (!await persistSuiteView(state)) return;
    ankiUi.ankiUndoStack.push(undo);
    if (undo.cramQueueIds && !anki.cramActive) ctx.onToast('Completed Custom Cram / Exam Session.');
    ankiUi.studyAnswerRevealedCardId = null;
    delete ankiUi.typedAnswers[currentStudyCard.id];
    ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
    if (chosen.nextLapses >= 4 && rating === 1) {
      ctx.onToast(`🩸 Leech Alert: card reached ${chosen.nextLapses} lapses! Consider rewriting as simpler Cloze.`);
    }
    rerender();
  };

  const undoLastAnkiRating = async () => {
    if (ratingPending) return;
    const snap = ankiUi.ankiUndoStack.at(-1);
    if (!snap) {
      ctx.onToast('Nothing to undo.');
      return;
    }
    ratingPending = true;
    const idx = anki.cards.findIndex((c) => c.id === snap.cardSnapshot.id);
    if (idx >= 0) {
      anki.cards[idx] = snap.cardSnapshot;
      anki.cardMeta[snap.cardSnapshot.id] = snap.metaSnapshot;
    }
    anki.reviewHistoryByDay[snap.dayIso] = snap.prevDayCount;
    if (snap.cramQueueIds) {
      anki.cramQueueIds = snap.cramQueueIds;
      anki.cramActive = true;
    }
    if (!await persistSuiteView(state)) return;
    if (ankiUi.ankiUndoStack.at(-1) === snap) ankiUi.ankiUndoStack.pop();
    ankiUi.studyAnswerRevealedCardId = null;
    ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
    ctx.onToast('Undid last FSRS-6 review rating.');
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
        <span>🗂️ Deck Hierarchy</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-new-subdeck">+ Subdeck</button>
      </div>

      <!-- All Decks Root -->
      <div class="fks-note-item ${anki.selectedDeck === 'ALL' ? 'is-active' : ''}" data-ank-select-deck="ALL">
        <span>📚 All Decks</span>
        <span class="is-1ecdca2">
          <span class="fks-deck-count fks-deck-new" title="New cards">N ${allCounts.newCnt}</span>
          <span class="fks-deck-count fks-deck-learn" title="Cards in learning">L ${allCounts.learnCnt}</span>
          <span class="fks-deck-count fks-deck-due" title="Cards due">D ${allCounts.dueCnt}</span>
        </span>
      </div>

      <div class="is-1f53cf1">
        ${allDecks
          .map((deckPath) => {
            const depth = deckPath.split('::').length - 1;
            const shortName = deckPath.split('::').pop() || deckPath;
            const c = computeDeckCounts(anki, deckPath);
            return `<div class="fks-note-item ${anki.selectedDeck === deckPath ? 'is-active' : ''}" data-ank-select-deck="${escapeHtml(deckPath)}" style="padding-left:${8 + depth * 14}px;">
              <span class="is-fb7680b">${depth > 0 ? '↳ ' : '📁 '}${escapeHtml(shortName)}</span>
              <span class="is-1ecdca2">
                <span class="fks-deck-count fks-deck-new" title="New cards">N ${c.newCnt}</span>
                <span class="fks-deck-count fks-deck-learn" title="Cards in learning">L ${c.learnCnt}</span>
                <span class="fks-deck-count fks-deck-due" title="Cards due">D ${c.dueCnt}</span>
              </span>
            </div>`;
          })
          .join('')}
      </div>

      <!-- Desired Retention Slider (75% .. 97%) -->
      <div class="is-06abdaa">
        <div class="is-491c4b6">
          <span>🎯 Desired Retention</span>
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
        <div class="fks-section-title"><span>🔥 Custom Cram / Exam Mode</span></div>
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
            : `<button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-start-cram">▶ Start Cram Regardless of Due</button>`
        }
      </div>
    </aside>

    <!-- Main Anki Workspace -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div class="is-a720e0b">
          <button class="fks-btn fks-btn-xs ${anki.subView === 'study' ? 'fks-btn-primary' : ''}" data-ank-view="study">🧠 FSRS-6 Study (${activeQueue.length})</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'create' ? 'fks-btn-primary' : ''}" data-ank-view="create">✚ Create &amp; Occlusion (4)</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'browse' ? 'fks-btn-primary' : ''}" data-ank-view="browse">🔎 Browser &amp; Leeches</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'stats' ? 'fks-btn-primary' : ''}" data-ank-view="stats">📈 Heatmap &amp; Forecast</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'sync' ? 'fks-btn-primary' : ''}" data-ank-view="sync">🔌 Export &amp; AnkiConnect</button>
        </div>
        <div class="is-25b5288">
          <span class="fks-badge fks-badge-ok">🔥 Streak: ${computeAnkiStreakDays(anki.reviewHistoryByDay)}d</span>
          ${leechCards.length > 0 ? `<span class="fks-badge fks-badge-danger">🩸 ${leechCards.length} Leech${leechCards.length > 1 ? 'es' : ''}</span>` : ''}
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


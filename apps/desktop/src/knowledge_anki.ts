// Anki-style study studio: FSRS-6 reviews, card creation (cloze and occlusion), browser, stats and AnkiConnect sync.
import type { SrsCardItem } from './bridge';
import { computeFsrs6PreviewAllRatings } from './fsrs6_core';
import type { FsrsRating } from './fsrs6_core';
import { computeAnkiStreakDays, isCardDueToday } from './knowledge_actions';
import { saveSuiteState } from './knowledge_state';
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

  const applyRatingToCurrentCard = (rating: FsrsRating) => {
    if (!currentStudyCard) return;
    const existingMeta: AnkiCardExtraMeta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    const today = todayIsoDate();

    // Push Undo Snapshot (with the cram queue, so undo puts the card back in the session)
    ankiUi.ankiUndoStack.push({
      cramQueueIds: anki.cramActive ? [...anki.cramQueueIds] : undefined,
      cardSnapshot: { ...currentStudyCard },
      metaSnapshot: {
        ...existingMeta,
        tags: [...existingMeta.tags],
      },
      dayIso: today,
      prevDayCount: anki.reviewHistoryByDay[today] ?? 0,
    });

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
          ctx.onToast('Completed Custom Cram / Exam Session.');
        }
      }
    }

    ankiUi.studyAnswerRevealedCardId = null;
    delete ankiUi.typedAnswers[currentStudyCard.id];
    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
    if (chosen.nextLapses >= 4 && rating === 1) {
      ctx.onToast(`🩸 Leech Alert: card reached ${chosen.nextLapses} lapses! Consider rewriting as simpler Cloze.`);
    }
    rerender();
  };

  const undoLastAnkiRating = () => {
    const snap = ankiUi.ankiUndoStack.pop();
    if (!snap) {
      ctx.onToast('Nothing to undo.');
      return;
    }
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
    ankiUi.studyAnswerRevealedCardId = null;
    saveSuiteState(state);
    ctx.onMutateSrsCards?.([...anki.cards]);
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
    <aside class="fks-sidebar" style="width:272px;">
      <div class="fks-section-title">
        <span>🗂️ Deck Hierarchy</span>
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="ank-new-subdeck">+ Subdeck</button>
      </div>

      <!-- All Decks Root -->
      <div class="fks-note-item ${anki.selectedDeck === 'ALL' ? 'is-active' : ''}" data-ank-select-deck="ALL">
        <span>📚 All Decks</span>
        <span style="display:inline-flex;gap:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;">
          <span style="color:#2563eb;" title="New">${allCounts.newCnt}</span>
          <span style="color:#d97706;" title="Learning">${allCounts.learnCnt}</span>
          <span style="color:#059669;" title="Due">${allCounts.dueCnt}</span>
        </span>
      </div>

      <div style="display:flex;flex-direction:column;gap:2px;">
        ${allDecks
          .map((deckPath) => {
            const depth = deckPath.split('::').length - 1;
            const shortName = deckPath.split('::').pop() || deckPath;
            const c = computeDeckCounts(anki, deckPath);
            return `<div class="fks-note-item ${anki.selectedDeck === deckPath ? 'is-active' : ''}" data-ank-select-deck="${escapeHtml(deckPath)}" style="padding-left:${8 + depth * 14}px;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${depth > 0 ? '↳ ' : '📁 '}${escapeHtml(shortName)}</span>
              <span style="display:inline-flex;gap:4px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;">
                <span style="color:#2563eb;">${c.newCnt}</span>
                <span style="color:#d97706;">${c.learnCnt}</span>
                <span style="color:#059669;">${c.dueCnt}</span>
              </span>
            </div>`;
          })
          .join('')}
      </div>

      <!-- Desired Retention Slider (75% .. 97%) -->
      <div style="margin-top:6px;padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);">
        <div style="display:flex;justify-content:space-between;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:700;">
          <span>🎯 Desired Retention</span>
          <span style="color:var(--q-link);">${Math.round(anki.desiredRetention * 100)}%</span>
        </div>
        <input type="range" id="ank-retention-slider" aria-label="Desired retention (percent)" min="75" max="97" step="1" value="${Math.round(anki.desiredRetention * 100)}" style="width:100%;margin-top:4px;cursor:pointer;" />
        <div style="display:flex;justify-content:space-between;font-size:max(11px, calc(10px * var(--q-fs, 1)));color:var(--q-muted);">
          <span>75% (Fewer reps)</span>
          <span>90% Default</span>
          <span>97% (Exam)</span>
        </div>
      </div>

      <!-- Custom Cram / Filtered Exam Mode -->
      <div style="padding:8px;border-radius:6px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);display:flex;flex-direction:column;gap:5px;">
        <div class="fks-section-title"><span>🔥 Custom Cram / Exam Mode</span></div>
        <select class="fks-select" id="ank-cram-tag" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));">
          <option value="">Any Tag</option>
          ${allAnkiTags.map((t) => `<option value="${escapeHtml(t)}" ${t === anki.cramTag ? 'selected' : ''}>#${escapeHtml(t)}</option>`).join('')}
        </select>
        <label style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));display:flex;align-items:center;gap:5px;cursor:pointer;">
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
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs ${anki.subView === 'study' ? 'fks-btn-primary' : ''}" data-ank-view="study">🧠 FSRS-6 Study (${activeQueue.length})</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'create' ? 'fks-btn-primary' : ''}" data-ank-view="create">✚ Create &amp; Occlusion (4)</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'browse' ? 'fks-btn-primary' : ''}" data-ank-view="browse">🔎 Browser &amp; Leeches</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'stats' ? 'fks-btn-primary' : ''}" data-ank-view="stats">📈 Heatmap &amp; Forecast</button>
          <button class="fks-btn fks-btn-xs ${anki.subView === 'sync' ? 'fks-btn-primary' : ''}" data-ank-view="sync">🔌 Export &amp; AnkiConnect</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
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


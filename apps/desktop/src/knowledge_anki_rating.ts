// Rating history is per window. Validate the values an undo would touch
// against the latest record, even if a storage event has not arrived yet.
import { computeFsrs6PreviewAllRatings, type FsrsRating } from './fsrs6_core';
import { ankiUi, resetStudySession } from './knowledge_anki_ui_state';
import { loadSuiteState, saveSuiteState, trackKnowledgeEdit, withKnowledgeWrite } from './knowledge_state';
import type { AnkiCardExtraMeta, AnkiUndoSnapshot, PersistedKnowledgeSuitesState } from './knowledge_types';
import { todayIsoDate } from './knowledge_util';

function version(state: PersistedKnowledgeSuitesState, id: string, day: string): string {
  const { anki } = state;
  return JSON.stringify([state.knowledgeRestoreId, anki.cards.find((card) => card.id === id),
    anki.cardMeta[id], anki.reviewHistoryByDay[day], anki.cramActive, anki.cramQueueIds]);
}

function matches(state: PersistedKnowledgeSuitesState, undo: AnkiUndoSnapshot): boolean {
  return version(state, undo.cardSnapshot.id, undo.dayIso) === undo.after;
}

export function checkRatingHistory(state: PersistedKnowledgeSuitesState): void {
  const last = ankiUi.ankiUndoStack.at(-1);
  if (last && !matches(state, last)) resetStudySession();
}

type Failure = 'changed' | 'failed';
type Rated = { completed: boolean; lapses: number };

export function rateStudyCard(view: PersistedKnowledgeSuitesState, id: string, rating: FsrsRating): Promise<Rated | Failure> {
  const day = todayIsoDate();
  const shown = version(view, id, day);
  const retention = view.anki.desiredRetention;
  return trackKnowledgeEdit(() => withKnowledgeWrite<Rated | Failure>(() => {
    const current = loadSuiteState();
    const { anki } = current;
    const card = anki.cards.find((item) => item.id === id);
    if (!card || version(current, id, day) !== shown || retention !== anki.desiredRetention
      || (anki.cramActive && anki.cramQueueIds[0] !== id)) return 'changed';
    const undo: AnkiUndoSnapshot = {
      cardSnapshot: structuredClone(card),
      metaSnapshot: structuredClone(anki.cardMeta[id]),
      cramQueueIds: anki.cramActive ? [...anki.cramQueueIds] : undefined,
      dayIso: day, prevDayCount: anki.reviewHistoryByDay[day], after: '',
    };
    const meta: AnkiCardExtraMeta = anki.cardMeta[id] ?? {
      tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: Date.now(),
    };
    const chosen = computeFsrs6PreviewAllRatings(card, meta, retention)[rating];
    card.stability = chosen.nextStability;
    card.difficulty = chosen.nextDifficulty;
    card.reps = (card.reps ?? 0) + 1;
    card.lapses = chosen.nextLapses;
    card.state = chosen.nextState;
    card.due_at_ms = chosen.nextDueMs;
    meta.lastReviewMs = Date.now();
    anki.cardMeta[id] = meta;
    anki.reviewHistoryByDay[day] = (undo.prevDayCount ?? 0) + 1;
    if (anki.cramActive) {
      anki.cramQueueIds = anki.cramQueueIds.slice(1);
      if (rating === 1) anki.cramQueueIds.push(id);
      if (!anki.cramQueueIds.length) anki.cramActive = false;
    }
    undo.after = version(current, id, day);
    if (!saveSuiteState(current)) return 'failed';
    ankiUi.ankiUndoStack.push(undo);
    return { completed: !!undo.cramQueueIds && !anki.cramActive, lapses: chosen.nextLapses };
  }, 'failed'));
}

export function undoRating(): Promise<Failure | 'empty' | 'saved'> {
  const snap = ankiUi.ankiUndoStack.at(-1);
  if (!snap) return Promise.resolve('empty');
  return trackKnowledgeEdit(() => withKnowledgeWrite<Failure | 'saved'>(() => {
    const current = loadSuiteState();
    if (ankiUi.ankiUndoStack.at(-1) !== snap) return 'changed';
    const { anki } = current;
    const id = snap.cardSnapshot.id;
    const index = anki.cards.findIndex((card) => card.id === id);
    if (index === -1 || !matches(current, snap)) {
      resetStudySession();
      return 'changed';
    }
    anki.cards[index] = snap.cardSnapshot;
    if (snap.metaSnapshot) anki.cardMeta[id] = snap.metaSnapshot;
    else delete anki.cardMeta[id];
    if (snap.prevDayCount === undefined) delete anki.reviewHistoryByDay[snap.dayIso];
    else anki.reviewHistoryByDay[snap.dayIso] = snap.prevDayCount;
    if (snap.cramQueueIds) {
      anki.cramQueueIds = snap.cramQueueIds;
      anki.cramActive = true;
    }
    if (!saveSuiteState(current)) return 'failed';
    ankiUi.ankiUndoStack.pop();
    return 'saved';
  }, 'failed'));
}

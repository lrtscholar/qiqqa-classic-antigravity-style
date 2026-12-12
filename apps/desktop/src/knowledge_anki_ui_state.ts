// Module-scoped interactive state for the Anki studio (window key handler, undo stack, answer reveal and
// occlusion creator). One shared object so every Anki module reads and writes the same values.
import type { AnkiUndoSnapshot, OcclusionDiagramPreset, OcclusionMaskRect } from './knowledge_types';

export const ankiUi: {
  cleanupWindowKeydown: (() => void) | null;
  ankiUndoStack: AnkiUndoSnapshot[];
  studyAnswerRevealedCardId: string | null;
  creatorOcclusionPreset: OcclusionDiagramPreset;
  creatorCustomImageUrl: string;
  creatorHideAllGuessOne: boolean;
  creatorOcclusionMasks: OcclusionMaskRect[];
  /** Library paper and page the custom occlusion image was snapshotted from (provenance). */
  creatorSourceDocId: string;
  creatorSourcePage: number;
  /** What the learner typed for a type-in-answer card, by card id. */
  typedAnswers: Record<string, string>;
} = {
  cleanupWindowKeydown: null,
  ankiUndoStack: [],
  studyAnswerRevealedCardId: null,
  creatorOcclusionPreset: 'iv_causal_dag',
  creatorCustomImageUrl: '',
  creatorHideAllGuessOne: true,
  creatorOcclusionMasks: [
    { id: 'cmask-1', x: 8, y: 44, w: 22, h: 20, label: 'Instrument Z' },
    { id: 'cmask-2', x: 40, y: 44, w: 24, h: 20, label: 'Treatment D' },
  ],
  creatorSourceDocId: '',
  creatorSourcePage: 1,
  typedAnswers: {},
};

export function resetStudySession(): void {
  ankiUi.ankiUndoStack.length = 0;
  ankiUi.studyAnswerRevealedCardId = null;
  ankiUi.typedAnswers = {};
}

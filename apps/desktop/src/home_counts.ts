// Home (F1) counts that leave out the sample content shipped for first-run orientation, so the
// dashboard never reports sample words or sample flashcards as the user's own work.
import { INITIAL_MANUSCRIPT_BODY, INITIAL_NOTE_MARKDOWN } from './data';

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Words in the user's note and manuscript; untouched sample text counts as zero. */
export function countOwnWords(noteMarkdown: string, manuscriptBody: string): number {
  return (
    (noteMarkdown === INITIAL_NOTE_MARKDOWN ? 0 : words(noteMarkdown)) +
    (manuscriptBody === INITIAL_MANUSCRIPT_BODY ? 0 : words(manuscriptBody))
  );
}

/** Due flashcards that are not the bundled sample cards. */
export function countOwnCards(cards: { source_label?: string }[]): number {
  return cards.filter((c) => !(c.source_label ?? '').startsWith('Sample card')).length;
}

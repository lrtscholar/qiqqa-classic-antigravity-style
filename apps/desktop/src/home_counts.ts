// Home (F1) counts that leave out the sample content shipped for first-run orientation, so the
// dashboard never reports sample words or sample flashcards as the user's own work.
import { INITIAL_MANUSCRIPT_BODY } from './data';

function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Words in the vault's notes plus the manuscript; the untouched sample manuscript counts as zero. */
export function countOwnWords(vaultWords: number, manuscriptBody: string): number {
  return (
    Math.max(0, vaultWords) +
    (manuscriptBody === INITIAL_MANUSCRIPT_BODY ? 0 : words(manuscriptBody))
  );
}

/** Flashcards due by `now` that are not sample cards from older releases. */
export function countOwnCards(cards: { source_label?: string; due_at_ms?: number }[], now = Date.now()): number {
  return cards.filter((c) => !(c.source_label ?? '').startsWith('Sample card') && (c.due_at_ms ?? 0) <= now).length;
}

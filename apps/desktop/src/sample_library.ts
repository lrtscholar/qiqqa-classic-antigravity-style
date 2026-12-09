// Marks the bundled sample library wherever its records show up outside the Library view, so their
// example ratings, favourites and notes are never mistaken for the user's own.
import { SEED_DOCUMENTS } from './data';
import { html, type SafeHtml } from './html_util';

const SEED_DOC_IDS = new Set(SEED_DOCUMENTS.map((d) => d.id));

export function isSampleDoc(id: string): boolean {
  return SEED_DOC_IDS.has(id);
}

/** A "Sample library" chip when any of `ids` is a sample record; otherwise empty markup. */
export function sampleLibraryChip(ids: Iterable<string>): SafeHtml {
  for (const id of ids) {
    if (SEED_DOC_IDS.has(id)) {
      return html`<span class="q-sample-chip" role="note" title="Some papers shown here are from the sample library. Their ratings, favourites, notes and highlights were written as examples, not by you.">Sample library</span>`;
    }
  }
  return html``;
}

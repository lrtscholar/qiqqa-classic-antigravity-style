// Releases up to v1.1 filled a fresh profile with made-up notes, database rows and flashcards.
// This removes those samples from saved data, but only while they are untouched: an item whose
// text the user edited is theirs and stays. Fingerprints are FNV-1a hashes of the sample text
// (dates normalised), so the sample content itself no longer ships.
import type { PersistedKnowledgeSuitesState } from './knowledge_types';

const SAMPLE_FINGERPRINTS: {
  notes: Record<string, string>;
  canvases: Record<string, string>;
  dbs: Record<string, Record<string, string>>;
  cards: Record<string, string>;
} = {"notes":{"note-moc-causal":"1avzsqt","note-zettel-20a":"yinxg2","note-zettel-20b":"1kzql1h","note-lit-retrieval":"163y2y4","note-daily-D":"10vrsc","note-fleeting-inbox":"j0r9pu"},"canvases":{"canvas-main-synthesis":"mfemtq"},"dbs":{"db-publications":{"pub-row-1":"59ukz0","pub-row-2":"axxsh3","pub-row-3":"1kubovh"},"db-experiments":{"exp-row-1":"jp3h3n","exp-row-2":"1qorwq3"},"db-grants":{"gr-row-1":"zjp7sl","gr-row-2":"1oqg8lo"},"db-referee":{"ref-row-1":"fkveuu","ref-row-2":"1fhbp5h"},"db-qualitative":{"qual-row-1":"1fxrhzt","qual-row-2":"jl61mi"}},"cards":{"anki-seed-1":"1lr4yhm","anki-seed-2":"fnl2ea","anki-seed-3":"1c7os7t","anki-seed-4":"ma7qur","anki-seed-5":"1vxhcik","anki-seed-6":"13ho28t"}};

export function fnv1a36(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const normDates = (s: string) => s.replace(/\d{4}-\d{2}-\d{2}/g, 'D');

/** Drops untouched sample items in place; returns how many were removed. */
export function purgeUntouchedSamples(st: PersistedKnowledgeSuitesState): number {
  let removed = 0;
  const notes = st.obsidian.notes.filter((n) => {
    const fp = SAMPLE_FINGERPRINTS.notes[normDates(n.id)];
    const sample = fp !== undefined && fp === fnv1a36(normDates(n.body));
    if (sample) removed++;
    return !sample;
  });
  if (notes.length !== st.obsidian.notes.length) {
    st.obsidian.notes = notes;
    if (!notes.some((n) => n.id === st.obsidian.activeNoteId)) st.obsidian.activeNoteId = notes[0]?.id ?? '';
  }
  const canvases = st.obsidian.canvases.filter((c) => {
    const fp = SAMPLE_FINGERPRINTS.canvases[c.id];
    const sample = fp !== undefined && fp === fnv1a36(c.nodes.map((n) => n.id + (n.text ?? '') + (n.label ?? '')).join('|'));
    if (sample) removed++;
    return !sample;
  });
  if (canvases.length !== st.obsidian.canvases.length) {
    st.obsidian.canvases = canvases.length ? canvases : [{ id: 'canvas-1', title: 'Canvas 1', nodes: [], edges: [] }];
    if (!st.obsidian.canvases.some((c) => c.id === st.obsidian.activeCanvasId)) st.obsidian.activeCanvasId = st.obsidian.canvases[0].id;
  }
  for (const db of st.notion.databases) {
    const fps = SAMPLE_FINGERPRINTS.dbs[db.id];
    if (!fps) continue;
    const kept = db.rows.filter((r) => {
      const fp = fps[r.id];
      const sample = fp !== undefined && fp === fnv1a36(String(r.cells.title ?? '') + '\u0001' + r.notesMd);
      if (sample) removed++;
      return !sample;
    });
    db.rows = kept;
  }
  const cards = st.anki.cards.filter((c) => {
    const fp = SAMPLE_FINGERPRINTS.cards[c.id];
    const sample = fp !== undefined && fp === fnv1a36(c.front);
    if (sample) {
      removed++;
      delete st.anki.cardMeta[c.id];
    }
    return !sample;
  });
  st.anki.cards = cards;
  return removed;
}

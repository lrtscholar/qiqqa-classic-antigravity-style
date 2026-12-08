// Releases up to v1.1 filled a fresh profile with made-up notes, database rows, a canvas and
// flashcards (card-1..3 came in through the old Flashcards tab). This removes those samples from saved data once, and only items that are exactly
// as shipped: every field the user can change is part of the fingerprint, so any edit (text,
// tags, position, a review) keeps the item. Dates are compared relative to the day the sample
// was created, because the samples were dated "today" when they were made. Fingerprints are
// FNV-1a hashes, so the sample content itself no longer ships.
import type { DbRowRecord, JsonCanvasBoard, PersistedKnowledgeSuitesState, VaultNote } from './knowledge_types';
import type { AnkiCardExtraMeta } from './knowledge_types';
import type { SrsCardItem } from './bridge';

const SAMPLE_FINGERPRINTS: {
  notes: Record<string, string>;
  canvases: Record<string, string>;
  rows: Record<string, string>;
  cards: Record<string, string>;
} = {"notes":{"note-moc-causal":"15spe0v","note-zettel-20a":"cezbsj","note-zettel-20b":"14t3svu","note-lit-retrieval":"6swq0b","note-daily-D":"1x76vx8","note-fleeting-inbox":"t1zu8d"},"canvases":{"canvas-main-synthesis":"17friu5"},"rows":{"db-publications/pub-row-1":"1r70svo","db-publications/pub-row-2":"1vuh6wa","db-publications/pub-row-3":"5bj4b8","db-experiments/exp-row-1":"w5t5kd","db-experiments/exp-row-2":"1cnpmmo","db-grants/gr-row-1":"67p47k","db-grants/gr-row-2":"d24l53","db-referee/ref-row-1":"1yk0tm1","db-referee/ref-row-2":"zse41v","db-qualitative/qual-row-1":"18j4s6t","db-qualitative/qual-row-2":"18vby4g"},"cards":{"anki-seed-1":"11lrtrr","anki-seed-2":"17azcj2","anki-seed-3":"158i0nk","anki-seed-4":"1716c1n","anki-seed-5":"z1cq4w","anki-seed-6":"msuq4a","card-1":"igfftu","card-2":"1ahbyu8","card-3":"1wloh8z"}};

export function fnv1a36(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** JSON with sorted keys, so the fingerprint does not depend on property order. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as Record<string, unknown>)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const DAY = 86_400_000;
function dayStart(iso: string): number {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 0 : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Rewrites YYYY-MM dates and YYYY-MM-DD dates as offsets from the creation day (`D+3`, `M+0`). */
function relativeDates(text: string, createdIso: string): string {
  const base = dayStart(createdIso);
  const baseDate = new Date(base);
  return text
    .replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_m, y: string, mo: string, d: string) => {
      const t = Date.UTC(Number(y), Number(mo) - 1, Number(d));
      return `D${Math.round((t - base) / DAY)}`;
    })
    .replace(/\b(\d{4})-(\d{2})\b/g, (_m, y: string, mo: string) => {
      const months = (Number(y) - baseDate.getUTCFullYear()) * 12 + (Number(mo) - 1 - baseDate.getUTCMonth());
      return `M${months}`;
    });
}

export function noteFingerprint(n: VaultNote): string | null {
  // Any edit moves updatedAt, so only notes never saved since they were made can be samples.
  if (n.updatedAt !== n.createdAt) return null;
  const { createdAt, updatedAt: _u, ...rest } = n;
  return fnv1a36(relativeDates(canonical(rest), createdAt));
}

export function rowFingerprint(r: DbRowRecord): string {
  const { createdAt, ...rest } = r;
  return fnv1a36(relativeDates(canonical(rest), createdAt));
}

export function canvasFingerprint(c: JsonCanvasBoard): string {
  return fnv1a36(canonical({ nodes: c.nodes, edges: c.edges, title: c.title }));
}

export function cardFingerprint(c: SrsCardItem, meta: AnkiCardExtraMeta | undefined): string {
  const { due_at_ms: _d, ...rest } = c;
  const m = meta ? { tags: meta.tags, flag: meta.flag, suspended: meta.suspended, buriedUntilDay: meta.buriedUntilDay } : null;
  return fnv1a36(canonical({ card: rest, meta: m }));
}

/** Drops sample items that are exactly as shipped, once (`samplesPurged`); returns how many went. */
export function purgeUntouchedSamples(st: PersistedKnowledgeSuitesState): number {
  if (st.samplesPurged) return 0;
  st.samplesPurged = true;
  let removed = 0;
  const notes = st.obsidian.notes.filter((n) => {
    const fp = SAMPLE_FINGERPRINTS.notes[n.id.replace(/\d{4}-\d{2}-\d{2}/g, 'D')];
    const sample = fp !== undefined && fp === noteFingerprint(n);
    if (sample) removed++;
    return !sample;
  });
  if (notes.length !== st.obsidian.notes.length) {
    st.obsidian.notes = notes;
    if (!notes.some((n) => n.id === st.obsidian.activeNoteId)) st.obsidian.activeNoteId = notes[0]?.id ?? '';
  }
  const canvases = st.obsidian.canvases.filter((c) => {
    const fp = SAMPLE_FINGERPRINTS.canvases[c.id];
    const sample = fp !== undefined && fp === canvasFingerprint(c);
    if (sample) removed++;
    return !sample;
  });
  if (canvases.length !== st.obsidian.canvases.length) {
    st.obsidian.canvases = canvases.length ? canvases : [{ id: 'canvas-1', title: 'Canvas 1', nodes: [], edges: [] }];
    if (!st.obsidian.canvases.some((c) => c.id === st.obsidian.activeCanvasId)) st.obsidian.activeCanvasId = st.obsidian.canvases[0].id;
  }
  for (const db of st.notion.databases) {
    db.rows = db.rows.filter((r) => {
      const fp = SAMPLE_FINGERPRINTS.rows[`${db.id}/${r.id}`];
      const sample = fp !== undefined && fp === rowFingerprint(r);
      if (sample) removed++;
      return !sample;
    });
  }
  st.anki.cards = st.anki.cards.filter((c) => {
    const fp = SAMPLE_FINGERPRINTS.cards[c.id];
    const sample = fp !== undefined && fp === cardFingerprint(c, st.anki.cardMeta[c.id]);
    if (sample) {
      removed++;
      delete st.anki.cardMeta[c.id];
    }
    return !sample;
  });
  return removed;
}

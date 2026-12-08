// Converts Anki studio cards to and from Anki notes: the .apkg package codec in the desktop
// engine and AnkiConnect both speak in notes with HTML fields, while Folio cards hold plain text.

import type { SrsCardItem } from './bridge';
import type { AnkiCardExtraMeta, AnkiSuiteState } from './knowledge_types';
import { DEFAULT_ANKI_DECK, uid } from './knowledge_util';

/** One Anki note, as the desktop package codec reads and writes it. */
export interface AnkiPackageNote {
  guid: string;
  deck: string;
  cloze: boolean;
  front: string;
  back: string;
  tags: string[];
  extraFields?: [string, string][];
  ankiNoteId?: number | null;
  modifiedS?: number | null;
  noteType?: string | null;
  /** Field names of front and back (AnkiConnect pulls know them; .apkg notes use the first two). */
  frontField?: string;
  backField?: string;
}

export interface AnkiPackageContents {
  notes: AnkiPackageNote[];
  decks: string[];
  notesWithMedia: number;
}

/** A note as AnkiConnect's notesInfo returns it. */
export interface AnkiConnectNoteInfo {
  noteId: number;
  modelName: string;
  tags: string[];
  fields: Record<string, { value: string; order: number }>;
  mod?: number;
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Anki field HTML to the plain text a Folio card holds. Images and sounds become visible markers. */
export function ankiHtmlToText(html: string): string {
  return html
    .replace(
      /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi,
      (_m, a?: string, b?: string, c?: string) => `[image: ${a ?? b ?? c ?? ''}]`
    )
    .replace(/\[sound:([^\]]+)\]/g, (_m, f: string) => `[sound: ${f}]`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<(div|p|li|h[1-6]|tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
      if (code[0] === '#') {
        const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[code.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Folio card text to Anki field HTML: escaped, with line breaks kept. */
export function textToAnkiHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
}

/** Tags as Anki stores them: no spaces inside a tag, no empty tags. */
export function ankiTags(tags: string[]): string[] {
  return tags.map((t) => t.trim().replace(/\s+/g, '_')).filter(Boolean);
}

/** Hash of a card's front, back and tags, stored at each sync to tell local edits from edits in Anki. */
export function cardSyncHash(front: string, back: string, tags: string[] = []): string {
  let h = 0x811c9dc5;
  const t = `${front}\u0001${back}\u0001${[...ankiTags(tags)].sort().join(' ')}`;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/**
 * HTML for one side of a card: the HTML Anki stored, unchanged, while the card's text still reads
 * the same (so images, formatting and sounds survive a round trip); escaped text once edited here.
 */
export function sideHtml(meta: AnkiCardExtraMeta | undefined, side: 'front' | 'back', text: string): string {
  const field = side === 'front' ? meta?.ankiFrontField : meta?.ankiBackField;
  const original = field ? meta?.ankiFieldsHtml?.[field] : undefined;
  if (original !== undefined && ankiHtmlToText(original) === text) return original;
  return textToAnkiHtml(text);
}

export interface CardsToNotesResult {
  notes: AnkiPackageNote[];
  /** Image-occlusion cards: their masks need Anki's own Image Occlusion note type, so they stay in Folio. */
  skippedOcclusion: number;
}

/** Builds the notes to export for the given cards. */
export function cardsToAnkiNotes(cards: SrsCardItem[], meta: Record<string, AnkiCardExtraMeta>): CardsToNotesResult {
  const notes: AnkiPackageNote[] = [];
  let skippedOcclusion = 0;
  for (const c of cards) {
    if (c.card_kind === 'image_occlusion') {
      skippedOcclusion++;
      continue;
    }
    const m = meta[c.id];
    notes.push({
      guid: m?.ankiGuid || c.id,
      deck: c.deck_id || DEFAULT_ANKI_DECK,
      cloze: c.card_kind === 'cloze' || /\{\{c\d+::/.test(c.front),
      front: sideHtml(m, 'front', c.front),
      back: sideHtml(m, 'back', c.back),
      tags: ankiTags(m?.tags ?? []),
      extraFields: m?.ankiExtraFields ?? [],
      ankiNoteId: m?.ankiNoteId ?? null,
      frontField: m?.ankiFrontField,
      backField: m?.ankiBackField,
    });
  }
  return { notes, skippedOcclusion };
}

/** AnkiConnect notesInfo entries to package notes, all in the deck that was queried. */
export function noteInfosToPackageNotes(infos: AnkiConnectNoteInfo[], deck: string): AnkiPackageNote[] {
  return infos.map((info) => {
    const ordered = Object.entries(info.fields ?? {}).sort((a, b) => a[1].order - b[1].order);
    const cloze = /cloze/i.test(info.modelName) || /\{\{c\d+::/.test(ordered[0]?.[1].value ?? '');
    const backIdx = cloze
      ? Math.max(1, ordered.findIndex(([n]) => /^(back extra|extra)$/i.test(n)))
      : 1;
    const extra = ordered
      .filter((_f, i) => i !== 0 && i !== backIdx)
      .filter(([, f]) => f.value.trim())
      .map(([n, f]) => [n, f.value] as [string, string]);
    return {
      guid: '',
      deck,
      cloze,
      front: ordered[0]?.[1].value ?? '',
      back: ordered[backIdx]?.[1].value ?? '',
      tags: info.tags ?? [],
      extraFields: extra,
      ankiNoteId: info.noteId,
      modifiedS: info.mod ?? null,
      noteType: info.modelName,
      frontField: ordered[0]?.[0],
      backField: ordered[backIdx]?.[0],
    };
  });
}

export interface MergeResult {
  added: number;
  updated: number;
  unchanged: number;
  /** Changed both here and in Anki since the last sync: the Folio version was kept. */
  conflicts: number;
  /** Fronts of the conflicting cards, so the summary can name them. */
  conflictCards: string[];
}

/** What a card keeps about the Anki note it came from or was sent to. */
function noteLink(note: AnkiPackageNote): Partial<AnkiCardExtraMeta> {
  const frontField = note.frontField ?? (note.cloze ? 'Text' : 'Front');
  const backField = note.backField ?? (note.cloze ? 'Back Extra' : 'Back');
  return {
    ...(note.guid ? { ankiGuid: note.guid } : {}),
    ...(note.ankiNoteId ? { ankiNoteId: note.ankiNoteId } : {}),
    ...(note.modifiedS ? { ankiMod: note.modifiedS } : {}),
    ankiFrontField: frontField,
    ankiBackField: backField,
    ankiFieldsHtml: { [frontField]: note.front, [backField]: note.back },
    ankiExtraFields: note.extraFields ?? [],
  };
}

/**
 * Adds Anki notes to the Anki studio, or updates the card that came from the same note (same GUID,
 * same Anki note id, or a card Folio exported itself). A card edited here since the last sync is
 * not overwritten. The note's own HTML and extra fields are kept beside the card, so sending it
 * back does not lose images or fields. Review history of existing cards is kept.
 */
export function mergeAnkiNotes(
  anki: AnkiSuiteState,
  notes: AnkiPackageNote[],
  sourceLabel: string,
  now = Date.now()
): MergeResult {
  const result: MergeResult = { added: 0, updated: 0, unchanged: 0, conflicts: 0, conflictCards: [] };
  const byGuid = new Map<string, SrsCardItem>();
  const byNoteId = new Map<number, SrsCardItem>();
  for (const c of anki.cards) {
    const m = anki.cardMeta[c.id];
    byGuid.set(m?.ankiGuid || c.id, c);
    if (m?.ankiNoteId) byNoteId.set(m.ankiNoteId, c);
  }
  for (const note of notes) {
    const deck = note.deck.trim() || DEFAULT_ANKI_DECK;
    const front = ankiHtmlToText(note.front);
    const back = ankiHtmlToText(note.back);
    if (!front && !back) continue;
    const kind: SrsCardItem['card_kind'] = note.cloze ? 'cloze' : 'basic';
    const existing =
      (note.ankiNoteId ? byNoteId.get(note.ankiNoteId) : undefined) ?? (note.guid ? byGuid.get(note.guid) : undefined);
    if (existing) {
      const meta = anki.cardMeta[existing.id] ?? { tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: now };
      const here = cardSyncHash(existing.front, existing.back, meta.tags);
      const changed = here !== cardSyncHash(front, back, note.tags);
      // With no record of the last sync, a card that differs cannot be told apart from a local
      // edit, so it is kept as it is here.
      const editedHere = meta.ankiSyncHash === undefined || meta.ankiSyncHash !== here;
      if (!changed) {
        result.unchanged++;
      } else if (editedHere) {
        result.conflicts++;
        result.conflictCards.push(existing.front.split('\n')[0].slice(0, 60) || existing.id);
        anki.cardMeta[existing.id] = meta;
        continue;
      } else {
        existing.front = front;
        existing.back = back;
        existing.card_kind = existing.card_kind === 'image_occlusion' ? existing.card_kind : kind;
        meta.tags = [...note.tags];
        result.updated++;
      }
      Object.assign(meta, noteLink(note), { ankiSyncHash: cardSyncHash(existing.front, existing.back, meta.tags) });
      anki.cardMeta[existing.id] = meta;
      continue;
    }
    if (!anki.decks.includes(deck)) anki.decks.push(deck);
    const id = uid('srs-anki');
    const card: SrsCardItem = {
      id,
      deck_id: deck,
      source_anchor_id: null,
      card_kind: kind,
      source_label: sourceLabel,
      front,
      back,
      stability: 0,
      difficulty: 5,
      reps: 0,
      lapses: 0,
      state: 0,
      due_at_ms: now,
    };
    anki.cards.push(card);
    anki.cardMeta[id] = {
      tags: [...note.tags],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: now,
      ...noteLink(note),
      ankiSyncHash: cardSyncHash(front, back, note.tags),
    };
    if (note.guid) byGuid.set(note.guid, card);
    if (note.ankiNoteId) byNoteId.set(note.ankiNoteId, card);
    result.added++;
  }
  return result;
}

/** One card to send through AnkiConnect. */
export interface AnkiSendPlan {
  add: { card: SrsCardItem; note: AnkiPackageNote; fields: Record<string, string> }[];
  update: { card: SrsCardItem; note: AnkiPackageNote; noteId: number; fields: Record<string, string> }[];
  unchanged: number;
  skippedOcclusion: number;
}

/**
 * Splits cards into notes to add and notes to update. A card already linked to an Anki note is sent
 * only when its text changed since the last sync, and only its front and back fields (as the HTML
 * Anki stored, unless edited here); other fields are not touched.
 */
export function planAnkiSend(cards: SrsCardItem[], meta: Record<string, AnkiCardExtraMeta>): AnkiSendPlan {
  const plan: AnkiSendPlan = { add: [], update: [], unchanged: 0, skippedOcclusion: 0 };
  const { notes, skippedOcclusion } = cardsToAnkiNotes(cards, meta);
  plan.skippedOcclusion = skippedOcclusion;
  const sendable = cards.filter((c) => c.card_kind !== 'image_occlusion');
  notes.forEach((note, i) => {
    const card = sendable[i];
    const m = meta[card.id];
    const frontField = m?.ankiFrontField ?? (note.cloze ? 'Text' : 'Front');
    const backField = m?.ankiBackField ?? (note.cloze ? 'Back Extra' : 'Back');
    const fields = { [frontField]: note.front, [backField]: note.back };
    if (m?.ankiNoteId) {
      if (m.ankiSyncHash === cardSyncHash(card.front, card.back, m.tags)) plan.unchanged++;
      else plan.update.push({ card, note, noteId: m.ankiNoteId, fields });
    } else {
      plan.add.push({ card, note, fields });
    }
  });
  return plan;
}

/** Records that a card now matches the Anki note it was sent to. */
export function markSent(meta: AnkiCardExtraMeta, card: SrsCardItem, noteId: number, fields: Record<string, string>): void {
  meta.ankiNoteId = noteId;
  meta.ankiFrontField ??= Object.keys(fields)[0];
  meta.ankiBackField ??= Object.keys(fields)[1];
  meta.ankiFieldsHtml = { ...(meta.ankiFieldsHtml ?? {}), ...fields };
  meta.ankiSyncHash = cardSyncHash(card.front, card.back, meta.tags);
}

/**
 * Records that a card was written to an .apkg: Anki keeps the GUID, so a later import of that deck
 * can tell an edit made here (kept, reported as a conflict) from an edit made in Anki (taken).
 */
export function markExported(meta: AnkiCardExtraMeta, card: SrsCardItem, note: AnkiPackageNote): void {
  meta.ankiGuid = note.guid;
  meta.ankiFrontField ??= note.cloze ? 'Text' : 'Front';
  meta.ankiBackField ??= note.cloze ? 'Back Extra' : 'Back';
  meta.ankiFieldsHtml = {
    ...(meta.ankiFieldsHtml ?? {}),
    [meta.ankiFrontField]: note.front,
    [meta.ankiBackField]: note.back,
  };
  meta.ankiSyncHash = cardSyncHash(card.front, card.back, meta.tags);
}

/** True when AnkiConnect's notesInfo answer shows the note no longer exists in Anki. */
export function ankiNoteMissing(infos: unknown): boolean {
  if (!Array.isArray(infos) || infos.length === 0) return true;
  const first = infos[0] as { noteId?: unknown } | null;
  return !first || typeof first.noteId !== 'number';
}

/** Plain-language summary of a merge, for a toast or the sync log. */
export function describeMerge(r: MergeResult, what: string): string {
  const parts = [`${r.added} new`];
  if (r.updated) parts.push(`${r.updated} updated`);
  if (r.unchanged) parts.push(`${r.unchanged} already up to date`);
  if (r.conflicts) {
    const named = r.conflictCards.slice(0, 3).map((f) => `"${f}"`).join(', ');
    const more = r.conflictCards.length > 3 ? ` and ${r.conflictCards.length - 3} more` : '';
    parts.push(
      `${r.conflicts} changed here since the last sync and also differ in Anki (kept as they are here; send them to update Anki): ${named}${more}`
    );
  }
  return `${what}: ${parts.join(', ')}.`;
}

/** The AnkiConnect port from the address field; only this computer (127.0.0.1 / localhost) is allowed. */
export function ankiConnectPort(url: string): number | null {
  try {
    const u = new URL(url || 'http://127.0.0.1:8765');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return null;
    const port = u.port ? parseInt(u.port, 10) : 80;
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
  } catch {
    return null;
  }
}

/** AnkiConnect actions Folio sends; the desktop proxy refuses any other, and so does the browser build. */
export const ANKICONNECT_ACTIONS: readonly string[] = [
  'version',
  'deckNames',
  'createDeck',
  'addNotes',
  'findNotes',
  'notesInfo',
  'updateNoteFields',
  'updateNoteTags',
];

/** Calls one AnkiConnect action and returns its result; throws with Anki's error. */
export type AnkiConnectCall = <T = unknown>(action: string, params?: Record<string, unknown>) => Promise<T>;

export interface AnkiPushResult {
  added: number;
  updated: number;
  /** Added again because Anki no longer had the note they were linked to. */
  readded: number;
  refused: number;
  /** Linked cards whose changes Anki did not take, with the reason. */
  failed: string[];
  /** Linked cards whose fields were updated but whose tags were not. */
  tagsNotUpdated: string[];
}

const cardName = (c: SrsCardItem) => `"${c.front.split('\n')[0].slice(0, 40)}"`;
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Sends a plan through AnkiConnect. Linked cards are updated in place; one whose note Anki no longer
 * has is added again; any other refusal is reported and the link kept. New cards are added in one call.
 */
export async function pushPlanToAnki(
  plan: AnkiSendPlan,
  call: AnkiConnectCall,
  metaOf: (cardId: string) => AnkiCardExtraMeta
): Promise<AnkiPushResult> {
  const res: AnkiPushResult = { added: 0, updated: 0, readded: 0, refused: 0, failed: [], tagsNotUpdated: [] };
  const readd: AnkiSendPlan['add'] = [];
  for (const u of plan.update) {
    try {
      await call('updateNoteFields', { note: { id: u.noteId, fields: u.fields } });
    } catch (err) {
      let missing = false;
      try {
        missing = ankiNoteMissing(await call('notesInfo', { notes: [u.noteId] }));
      } catch (infoErr) {
        res.failed.push(`${cardName(u.card)} (${errText(err)}; could not check the note: ${errText(infoErr)})`);
        continue;
      }
      if (missing) {
        delete metaOf(u.card.id).ankiNoteId;
        readd.push({ card: u.card, note: u.note, fields: u.fields });
      } else {
        res.failed.push(`${cardName(u.card)} (${errText(err)})`);
      }
      continue;
    }
    markSent(metaOf(u.card.id), u.card, u.noteId, u.fields);
    res.updated++;
    try {
      await call('updateNoteTags', { note: u.noteId, tags: u.note.tags });
    } catch (err) {
      // The fields went in; keep the card marked changed so its tags are sent next time.
      delete metaOf(u.card.id).ankiSyncHash;
      res.tagsNotUpdated.push(`${cardName(u.card)} (${errText(err)})`);
    }
  }
  const toAdd = [...plan.add, ...readd];
  if (toAdd.length) {
    for (const deck of Array.from(new Set(toAdd.map((a) => a.note.deck)))) await call('createDeck', { deck });
    const ids = await call<(number | null)[]>('addNotes', {
      notes: toAdd.map((a) => ({
        deckName: a.note.deck,
        modelName: a.note.cloze ? 'Cloze' : 'Basic',
        fields: a.fields,
        tags: a.note.tags,
        options: { allowDuplicate: false },
      })),
    });
    toAdd.forEach((a, k) => {
      const id = ids?.[k];
      if (typeof id !== 'number') return;
      markSent(metaOf(a.card.id), a.card, id, a.fields);
      if (k >= plan.add.length) res.readded++;
      else res.added++;
    });
    res.refused = toAdd.length - res.added - res.readded;
  }
  return res;
}

/** Plain-language summary of a push, for the sync log. */
export function describePush(r: AnkiPushResult, plan: AnkiSendPlan): string {
  const list = (items: string[]) => items.slice(0, 3).join(', ') + (items.length > 3 ? ` and ${items.length - 3} more` : '');
  return (
    `Sent to Anki: ${r.added} added, ${r.updated} updated, ${plan.unchanged} unchanged and not sent` +
    (r.readded ? `, ${r.readded} added again because Anki no longer had their notes` : '') +
    (r.refused ? `, ${r.refused} refused by Anki (duplicates or a missing note type)` : '') +
    (r.failed.length ? `; Anki did not take the changes to ${r.failed.length} linked card(s): ${list(r.failed)}` : '') +
    (r.tagsNotUpdated.length
      ? `; the text of ${r.tagsNotUpdated.length} card(s) was updated but their tags were not, they will be sent again: ${list(r.tagsNotUpdated)}`
      : '') +
    (plan.skippedOcclusion ? `; ${plan.skippedOcclusion} image-occlusion card(s) stay in Folio` : '') +
    '.'
  );
}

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

function noteBackText(note: AnkiPackageNote): string {
  const parts = [ankiHtmlToText(note.back)];
  for (const [name, value] of note.extraFields ?? []) {
    const text = ankiHtmlToText(value);
    if (text) parts.push(`${name}: ${text}`);
  }
  return parts.filter(Boolean).join('\n\n');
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
      front: textToAnkiHtml(c.front),
      back: textToAnkiHtml(c.back),
      tags: (m?.tags ?? []).map((t) => t.replace(/\s+/g, '_')).filter(Boolean),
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
    };
  });
}

export interface MergeResult {
  added: number;
  updated: number;
  unchanged: number;
}

/**
 * Adds Anki notes to the Anki studio, or updates the card that came from the same note (same GUID,
 * same Anki note id, or a card Folio exported itself). Review history of existing cards is kept.
 */
export function mergeAnkiNotes(
  anki: AnkiSuiteState,
  notes: AnkiPackageNote[],
  sourceLabel: string,
  now = Date.now()
): MergeResult {
  const result: MergeResult = { added: 0, updated: 0, unchanged: 0 };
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
    const back = noteBackText(note);
    if (!front && !back) continue;
    const kind: SrsCardItem['card_kind'] = note.cloze ? 'cloze' : 'basic';
    const existing =
      (note.ankiNoteId ? byNoteId.get(note.ankiNoteId) : undefined) ?? (note.guid ? byGuid.get(note.guid) : undefined);
    if (existing) {
      const meta = anki.cardMeta[existing.id] ?? { tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: now };
      const tagsChanged = meta.tags.join(' ') !== note.tags.join(' ');
      const changed = existing.front !== front || existing.back !== back || tagsChanged;
      if (changed) {
        existing.front = front;
        existing.back = back;
        existing.card_kind = existing.card_kind === 'image_occlusion' ? existing.card_kind : kind;
        meta.tags = [...note.tags];
        result.updated++;
      } else {
        result.unchanged++;
      }
      if (note.guid) meta.ankiGuid = note.guid;
      if (note.ankiNoteId) meta.ankiNoteId = note.ankiNoteId;
      if (note.modifiedS) meta.ankiMod = note.modifiedS;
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
      ...(note.guid ? { ankiGuid: note.guid } : {}),
      ...(note.ankiNoteId ? { ankiNoteId: note.ankiNoteId } : {}),
      ...(note.modifiedS ? { ankiMod: note.modifiedS } : {}),
    };
    if (note.guid) byGuid.set(note.guid, card);
    if (note.ankiNoteId) byNoteId.set(note.ankiNoteId, card);
    result.added++;
  }
  return result;
}

/** Plain-language summary of a merge, for a toast or the sync log. */
export function describeMerge(r: MergeResult, what: string): string {
  const parts = [`${r.added} new`];
  if (r.updated) parts.push(`${r.updated} updated`);
  if (r.unchanged) parts.push(`${r.unchanged} already up to date`);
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

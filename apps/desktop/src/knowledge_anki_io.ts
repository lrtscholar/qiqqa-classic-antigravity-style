// Anki studio browser controls, TSV/APKG export and import, and AnkiConnect push.

import {
  desktopStep,
  invokeDesktopOrThrow,
  isTauriRuntime,
  pickNativeFiles,
  pickNativeSavePath,
  type SrsCardItem,
} from './bridge';
import {
  ankiConnectPort,
  ankiNoteMissing,
  cardsToAnkiNotes,
  markExported,
  describeMerge,
  markSent,
  mergeAnkiNotes,
  noteInfosToPackageNotes,
  planAnkiSend,
  type AnkiConnectNoteInfo,
  type AnkiPackageContents,
} from './knowledge_anki_package';
import { saveSuiteState } from './knowledge_state';
import type {
  AnkiCardExtraMeta,
  AnkiSuiteState,
  KnowledgeSuiteCtx,
  PersistedKnowledgeSuitesState,
} from './knowledge_types';
import { todayIsoDate, triggerTextDownload, uid, DEFAULT_ANKI_DECK } from './knowledge_util';
import { cardBelongsToDeckFilter } from './knowledge_anki_render';

export function wireAnkiBrowser({
  anki,
  ctx,
  host,
  rerender,
  state,
}: {
  anki: AnkiSuiteState;
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // Browser Controls
  const bqInput = host.querySelector<HTMLInputElement>('#ank-browse-q');
  bqInput?.addEventListener('input', () => {
    anki.browserQuery = bqInput.value;
    saveSuiteState(state);
    const pos = bqInput.selectionStart ?? bqInput.value.length;
    rerender();
    const next = host.querySelector<HTMLInputElement>('#ank-browse-q');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  host.querySelector<HTMLSelectElement>('#ank-browse-filter')?.addEventListener('change', (ev) => {
    anki.browserFilter = (ev.target as HTMLSelectElement).value as AnkiSuiteState['browserFilter'];
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLElement>('[data-ank-toggle-susp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ankToggleSusp || '';
      const meta = anki.cardMeta[id] ?? {
        tags: [],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        createdAtMs: Date.now(),
      };
      meta.suspended = !meta.suspended;
      anki.cardMeta[id] = meta;
      saveSuiteState(state);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-ank-del-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ankDelCard || '';
      anki.cards = anki.cards.filter((c) => c.id !== id);
      delete anki.cardMeta[id];
      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const docId = btn.dataset.fksOpenDoc;
      const p = btn.dataset.fksDocPage ? parseInt(btn.dataset.fksDocPage, 10) : undefined;
      if (docId) ctx.onOpenDoc(docId, p);
    });
  });
}

export function wireAnkiExportImport({
  anki,
  ctx,
  host,
  rerender,
  state,
}: {
  anki: AnkiSuiteState;
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // --- Export / Import & AnkiConnect Push ---
  host.querySelector('#ank-export-tsv')?.addEventListener('click', () => {
    const cardsToExport = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
    const lines = [
      '#separator:tab',
      '#html:false',
      '#deck column:1',
      '#tags column:4',
      ...cardsToExport.map((c) => {
        const tags = (anki.cardMeta[c.id]?.tags || []).join(' ');
        const clean = (s: string) => s.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
        return `${clean(c.deck_id || DEFAULT_ANKI_DECK)}\t${clean(c.front)}\t${clean(c.back)}\t${clean(tags)}`;
      }),
    ];
    triggerTextDownload(`folio-anki-deck-${todayIsoDate()}.txt`, lines.join('\n'));
    ctx.onToast(`Exported ${cardsToExport.length} cards as Anki Tab-Separated .txt`);
  });

  host.querySelector('#ank-export-apkg')?.addEventListener('click', () => {
    void exportApkg(anki, ctx, state);
  });

  host.querySelector('#ank-export-backup')?.addEventListener('click', () => {
    const backup = {
      format: 'folio-anki-backup-v1',
      exportedAt: new Date().toISOString(),
      desiredRetention: anki.desiredRetention,
      decks: anki.decks,
      cards: anki.cards,
      cardMeta: anki.cardMeta,
      reviewHistoryByDay: anki.reviewHistoryByDay,
    };
    triggerTextDownload(`folio-anki-backup-${todayIsoDate()}.json`, JSON.stringify(backup, null, 2), 'application/json');
    ctx.onToast(`Saved a Folio backup of ${anki.cards.length} card(s) with their review history.`);
  });

  host.querySelector('#ank-import-tsv')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.txt,.tsv';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      const lines = (await file.text()).split(/\r?\n/);
      let added = 0;
      const now = Date.now();
      for (const line of lines) {
        if (!line.trim() || line.startsWith('#')) continue;
        const cols = line.split('\t');
        if (cols.length < 2) continue;
        const hasDeckCol = cols.length >= 3;
        const deck = hasDeckCol ? cols[0].trim() : DEFAULT_ANKI_DECK;
        const front = (hasDeckCol ? cols[1] : cols[0]).replace(/<br>/gi, '\n').trim();
        const back = (hasDeckCol ? cols[2] : cols[1]).replace(/<br>/gi, '\n').trim();
        const tags = (cols[3] || '').split(/\s+/).filter(Boolean);
        if (!anki.decks.includes(deck)) anki.decks.push(deck);
        const cid = uid('srs-imp');
        anki.cards.unshift({
          id: cid,
          deck_id: deck,
          source_anchor_id: null,
          card_kind: front.includes('{{c') ? 'cloze' : 'basic',
          source_label: file.name,
          front,
          back,
          stability: 0,
          difficulty: 5.0,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
        });
        anki.cardMeta[cid] = {
          tags,
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          createdAtMs: now,
        };
        added++;
      }
      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      ctx.onToast(`Imported ${added} TSV cards.`);
      rerender();
    });
    inp.click();
  });

  host.querySelector('#ank-import-apkg')?.addEventListener('click', () => {
    void importApkg(anki, ctx, state, rerender);
  });

  host.querySelector('#ank-import-backup')?.addEventListener('click', () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      let parsed: { decks?: unknown; cards?: unknown; cardMeta?: unknown };
      try {
        parsed = JSON.parse(await file.text()) as typeof parsed;
      } catch {
        ctx.onToast(`${file.name} is not a Folio Anki backup (it is not valid JSON).`);
        return;
      }
      if (!Array.isArray(parsed.cards)) {
        ctx.onToast(`${file.name} is not a Folio Anki backup (it has no card list).`);
        return;
      }
      for (const d of Array.isArray(parsed.decks) ? parsed.decks : []) {
        if (typeof d === 'string' && d.trim() && !anki.decks.includes(d)) anki.decks.push(d);
      }
      const existingIds = new Set(anki.cards.map((c) => c.id));
      let added = 0;
      for (const c of parsed.cards as SrsCardItem[]) {
        if (!c || typeof c.id !== 'string' || typeof c.front !== 'string' || existingIds.has(c.id)) continue;
        anki.cards.push(c);
        existingIds.add(c.id);
        added++;
      }
      if (parsed.cardMeta && typeof parsed.cardMeta === 'object') {
        for (const [id, m] of Object.entries(parsed.cardMeta as Record<string, AnkiCardExtraMeta>)) {
          if (existingIds.has(id) && !anki.cardMeta[id]) anki.cardMeta[id] = m;
        }
      }
      saveSuiteState(state);
      ctx.onMutateSrsCards?.([...anki.cards]);
      ctx.onToast(`Restored ${added} card(s) from ${file.name}.`);
      rerender();
    });
    inp.click();
  });

  // AnkiConnect (127.0.0.1:8765) JSON-RPC v6
  const urlInp = host.querySelector<HTMLInputElement>('#ank-connect-url');
  urlInp?.addEventListener('change', () => {
    anki.ankiConnectUrl = urlInp.value.trim() || 'http://127.0.0.1:8765';
    saveSuiteState(state);
  });

  const log = (msg: string) => {
    anki.lastAnkiConnectLog = msg;
    ctx.onToast(msg);
    saveSuiteState(state);
    rerender();
  };

  host.querySelector('#ank-connect-ping')?.addEventListener('click', async () => {
    try {
      const version = await ankiConnect<number>(anki, 'version');
      const decks = await ankiConnect<string[]>(anki, 'deckNames');
      log(`Connected to Anki (AnkiConnect version ${version}). Anki decks: ${decks.join(', ') || 'none'}.`);
    } catch (err) {
      log(ankiConnectFailure(anki, err));
    }
  });

  host.querySelector('#ank-connect-push')?.addEventListener('click', async () => {
    const subset = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
    const plan = planAnkiSend(subset, anki.cardMeta);
    if (!plan.add.length && !plan.update.length) {
      log(
        plan.unchanged
          ? `Anki already has these ${plan.unchanged} card(s) as they are here; nothing to send.`
          : plan.skippedOcclusion
            ? 'Only image-occlusion cards are selected; they stay in Folio.'
            : 'There are no cards in this deck to send.'
      );
      return;
    }
    const metaOf = (id: string) =>
      (anki.cardMeta[id] ??= { tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: Date.now() });
    try {
      for (const dk of Array.from(new Set(plan.add.map((a) => a.note.deck)))) {
        await ankiConnect(anki, 'createDeck', { deck: dk });
      }
      let updated = 0;
      const failed: string[] = [];
      const readd: typeof plan.add = [];
      for (const u of plan.update) {
        try {
          await ankiConnect(anki, 'updateNoteFields', { note: { id: u.noteId, fields: u.fields } });
          await ankiConnect(anki, 'updateNoteTags', { note: u.noteId, tags: u.note.tags });
          markSent(metaOf(u.card.id), u.card, u.noteId, u.fields);
          updated++;
        } catch (err) {
          // Only a note Anki no longer has is sent again as a new note. Any other refusal (the note
          // open in Anki's editor, a changed note type) is reported and the link is kept.
          const infos = await ankiConnect<unknown>(anki, 'notesInfo', { notes: [u.noteId] });
          if (ankiNoteMissing(infos)) {
            delete metaOf(u.card.id).ankiNoteId;
            readd.push({ card: u.card, note: u.note, fields: u.fields });
          } else {
            failed.push(`"${u.card.front.split('\n')[0].slice(0, 40)}" (${err instanceof Error ? err.message : String(err)})`);
          }
        }
      }
      const toAdd = [...plan.add, ...readd];
      let added = 0;
      if (toAdd.length) {
        const ids = await ankiConnect<(number | null)[]>(anki, 'addNotes', {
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
          added++;
        });
      }
      const refused = toAdd.length - added;
      log(
        `Sent to Anki: ${added} added, ${updated} updated, ${plan.unchanged} unchanged and not sent` +
          (refused ? `, ${refused} refused by Anki (duplicates or a missing note type)` : '') +
          (failed.length
            ? `; Anki did not take the changes to ${failed.length} linked card(s), try again with the note closed in Anki: ${failed.slice(0, 3).join(', ')}`
            : '') +
          (plan.skippedOcclusion ? `; ${plan.skippedOcclusion} image-occlusion card(s) stay in Folio` : '') +
          '.'
      );
    } catch (err) {
      log(ankiConnectFailure(anki, err));
    }
  });

  host.querySelector('#ank-connect-pull')?.addEventListener('click', async () => {
    const deckInput = host.querySelector<HTMLInputElement>('#ank-connect-pull-deck');
    const deck = (deckInput?.value || '').trim() || (anki.selectedDeck === 'ALL' ? '' : anki.selectedDeck);
    if (!deck) {
      log('Type the name of the Anki deck to pull, or pick a Folio deck first.');
      return;
    }
    try {
      const ids = await ankiConnect<number[]>(anki, 'findNotes', { query: `"deck:${deck.replace(/"/g, '')}"` });
      if (!ids.length) {
        log(`Anki has no notes in the deck "${deck}".`);
        return;
      }
      const infos = await ankiConnect<AnkiConnectNoteInfo[]>(anki, 'notesInfo', { notes: ids });
      const res = mergeAnkiNotes(anki, noteInfosToPackageNotes(infos, deck), `Anki: ${deck}`);
      ctx.onMutateSrsCards?.([...anki.cards]);
      log(describeMerge(res, `Pulled "${deck}" from Anki`));
    } catch (err) {
      log(ankiConnectFailure(anki, err));
    }
  });
}

async function exportApkg(anki: AnkiSuiteState, ctx: KnowledgeSuiteCtx, state: PersistedKnowledgeSuitesState): Promise<void> {
  if (!isTauriRuntime()) {
    ctx.onToast('Anki .apkg files are written by the desktop app. Here, use Export TSV: Anki imports it with File › Import.');
    return;
  }
  const subset = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
  const { notes, skippedOcclusion } = cardsToAnkiNotes(subset, anki.cardMeta);
  if (notes.length === 0) {
    ctx.onToast(skippedOcclusion ? 'Only image-occlusion cards are selected; they cannot go into an .apkg yet.' : 'There are no cards in this deck to export.');
    return;
  }
  const deckLabel = anki.selectedDeck === 'ALL' ? 'folio-decks' : anki.selectedDeck.replace(/[^\w-]+/g, '-');
  const outputPath = await pickNativeSavePath({
    title: 'Export Anki package (.apkg)',
    defaultPath: `${deckLabel}-${todayIsoDate()}.apkg`,
    extensions: ['apkg'],
  });
  if (!outputPath) return;
  const res = await desktopStep<number>('export_anki_package', { notes, outputPath }, 'write the Anki package', ctx.onToast);
  if (!res.ok) return;
  const sent = subset.filter((c) => c.card_kind !== 'image_occlusion');
  notes.forEach((note, i) => {
    const card = sent[i];
    if (!card) return;
    anki.cardMeta[card.id] ??= { tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: Date.now() };
    markExported(anki.cardMeta[card.id], card, note);
  });
  saveSuiteState(state);
  ctx.onToast(
    `Exported ${notes.length} card(s) to ${outputPath}. Open it with Anki (File › Import); cards arrive as new cards.` +
      (skippedOcclusion ? ` ${skippedOcclusion} image-occlusion card(s) were left out.` : '')
  );
}

async function importApkg(
  anki: AnkiSuiteState,
  ctx: KnowledgeSuiteCtx,
  state: PersistedKnowledgeSuitesState,
  rerender: () => void
): Promise<void> {
  if (!isTauriRuntime()) {
    ctx.onToast('Anki .apkg files are read by the desktop app. Here, export the deck from Anki as "Notes in Plain Text" and use Import TSV.');
    return;
  }
  const files = await pickNativeFiles({ title: 'Import Anki package (.apkg)', extensions: ['apkg'] });
  if (!files?.length) return;
  const res = await desktopStep<AnkiPackageContents>('read_anki_package', { filePath: files[0] }, 'read the Anki package', ctx.onToast);
  if (!res.ok) return;
  const name = files[0].split(/[\\/]/).pop() || 'Anki package';
  const merged = mergeAnkiNotes(anki, res.value.notes, name);
  saveSuiteState(state);
  ctx.onMutateSrsCards?.([...anki.cards]);
  ctx.onToast(
    describeMerge(merged, `Imported ${name}`) +
      (res.value.notesWithMedia ? ` ${res.value.notesWithMedia} note(s) refer to images or sounds, which are shown as [image: …] markers.` : '')
  );
  rerender();
}

async function ankiConnect<T = unknown>(anki: AnkiSuiteState, action: string, params?: Record<string, unknown>): Promise<T> {
  const port = ankiConnectPort(anki.ankiConnectUrl);
  if (port === null) throw new Error('the AnkiConnect address must be on this computer (127.0.0.1)');
  if (isTauriRuntime()) {
    return await invokeDesktopOrThrow<T>('ankiconnect_call', { action, params: params ?? null, port });
  }
  const resp = await fetch(`http://127.0.0.1:${port}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, version: 6, ...(params ? { params } : {}) }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await resp.json()) as { result?: T; error?: string | null };
  if (!resp.ok || data.error) throw new Error(data.error || `HTTP ${resp.status}`);
  return data.result as T;
}

function ankiConnectFailure(anki: AnkiSuiteState, err: unknown): string {
  const why = err instanceof Error ? err.message : String(err);
  return `Could not reach Anki at ${anki.ankiConnectUrl || 'http://127.0.0.1:8765'} (${why}). Start Anki Desktop with the AnkiConnect add-on (2055492159) and try again.`;
}

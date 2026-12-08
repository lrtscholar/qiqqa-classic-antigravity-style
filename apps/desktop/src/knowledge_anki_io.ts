// Anki studio browser controls, TSV/APKG export and import, and AnkiConnect push.

import type { SrsCardItem } from './bridge';
import { saveSuiteState } from './knowledge_state';
import type {
  AnkiCardExtraMeta,
  AnkiSuiteState,
  KnowledgeSuiteCtx,
  PersistedKnowledgeSuitesState,
} from './knowledge_types';
import { todayIsoDate, triggerTextDownload, uid } from './knowledge_util';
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
        return `${clean(c.deck_id || 'Research::Core Claims')}\t${clean(c.front)}\t${clean(c.back)}\t${clean(tags)}`;
      }),
    ];
    triggerTextDownload(`folio-anki-deck-${todayIsoDate()}.txt`, lines.join('\n'));
    ctx.onToast(`Exported ${cardsToExport.length} cards as Anki Tab-Separated .txt`);
  });

  host.querySelector('#ank-export-apkg')?.addEventListener('click', () => {
    const manifest = {
      format: 'folio-apkg-manifest-v1',
      exportedAt: new Date().toISOString(),
      desiredRetention: anki.desiredRetention,
      decks: anki.decks,
      cards: anki.cards,
      cardMeta: anki.cardMeta,
      reviewHistoryByDay: anki.reviewHistoryByDay,
    };
    triggerTextDownload(
      `folio-anki-package-${todayIsoDate()}.apkg.json`,
      JSON.stringify(manifest, null, 2),
      'application/json'
    );
    ctx.onToast('Exported JSON .apkg-manifest package.');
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
        const deck = hasDeckCol ? cols[0].trim() : 'Research::Core Claims';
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
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.json';
    inp.addEventListener('change', async () => {
      const file = inp.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text()) as {
          decks?: string[];
          cards?: SrsCardItem[];
          cardMeta?: Record<string, AnkiCardExtraMeta>;
        };
        if (Array.isArray(parsed.decks)) {
          for (const d of parsed.decks) {
            if (!anki.decks.includes(d)) anki.decks.push(d);
          }
        }
        let added = 0;
        if (Array.isArray(parsed.cards)) {
          const existingIds = new Set(anki.cards.map((c) => c.id));
          for (const c of parsed.cards) {
            if (!existingIds.has(c.id)) {
              anki.cards.push(c);
              added++;
            }
          }
        }
        if (parsed.cardMeta) {
          Object.assign(anki.cardMeta, parsed.cardMeta);
        }
        saveSuiteState(state);
        ctx.onMutateSrsCards?.([...anki.cards]);
        ctx.onToast(`Imported ${added} card(s) from .apkg-manifest.`);
        rerender();
      } catch {
        ctx.onToast('Invalid .apkg.json manifest file.');
      }
    });
    inp.click();
  });

  // AnkiConnect (127.0.0.1:8765) JSON-RPC v6
  const urlInp = host.querySelector<HTMLInputElement>('#ank-connect-url');
  urlInp?.addEventListener('change', () => {
    anki.ankiConnectUrl = urlInp.value.trim() || 'http://127.0.0.1:8765';
    saveSuiteState(state);
  });

  host.querySelector('#ank-connect-ping')?.addEventListener('click', async () => {
    const endpoint = anki.ankiConnectUrl || 'http://127.0.0.1:8765';
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'version', version: 6 }),
        signal: AbortSignal.timeout(8000),
      });
      const data = (await resp.json()) as { result?: number; error?: string | null };
      if (!resp.ok || data.error || typeof data.result !== 'number') {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      anki.lastAnkiConnectLog = `Connected to AnkiConnect at ${endpoint} (API version ${data.result}).`;
      ctx.onToast(anki.lastAnkiConnectLog);
    } catch (err) {
      anki.lastAnkiConnectLog = `AnkiConnect unreachable at ${endpoint} (${err instanceof Error ? err.message : 'offline'}). Ensure Anki Desktop + add-on 2055492159 is running.`;
      ctx.onToast('AnkiConnect offline (start Anki Desktop on 127.0.0.1:8765).');
    }
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#ank-connect-push')?.addEventListener('click', async () => {
    const endpoint = anki.ankiConnectUrl || 'http://127.0.0.1:8765';
    const subset = anki.cards.filter((c) => cardBelongsToDeckFilter(c, anki.selectedDeck));
    const uniqueDecks = Array.from(
      new Set(subset.map((c) => c.deck_id || 'Research::Core Claims'))
    );
    const notesPayload = subset.map((c) => ({
      deckName: c.deck_id || 'Research::Core Claims',
      modelName: c.card_kind === 'cloze' ? 'Cloze' : 'Basic',
      fields:
        c.card_kind === 'cloze'
          ? { Text: c.front, 'Back Extra': c.back }
          : { Front: c.front, Back: c.back },
      tags: anki.cardMeta[c.id]?.tags || ['folio-studio'],
      options: { allowDuplicate: false },
    }));

    try {
      for (const dk of uniqueDecks) {
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'createDeck', version: 6, params: { deck: dk } }),
          signal: AbortSignal.timeout(8000),
        });
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'addNotes', version: 6, params: { notes: notesPayload } }),
        signal: AbortSignal.timeout(15000),
      });
      const json = (await res.json()) as { result?: (number | null)[]; error?: string | null };
      if (json.error && !Array.isArray(json.result)) throw new Error(json.error);
      const createdCnt = (json.result || []).filter((x) => x !== null).length;
      const skipped = notesPayload.length - createdCnt;
      anki.lastAnkiConnectLog = `Sent ${notesPayload.length} card(s) in ${uniqueDecks.length} deck(s); Anki added ${createdCnt}${skipped ? ` and skipped ${skipped} (duplicates or errors)` : ''}.`;
      ctx.onToast(anki.lastAnkiConnectLog);
    } catch {
      anki.lastAnkiConnectLog = `Prepared ${notesPayload.length} JSON-RPC v6 note payload(s) for ${endpoint}, but local Anki Desktop is currently closed. Export as TSV/.apkg.json or launch Anki.`;
      ctx.onToast('Anki Desktop not running on 127.0.0.1:8765 — logged RPC payload.');
    }
    saveSuiteState(state);
    rerender();
  });
}

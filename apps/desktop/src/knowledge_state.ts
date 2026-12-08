// Loading and saving the knowledge suites' state in localStorage, with recovery of unreadable data.
import { createDefaultState } from './knowledge_seed';
import { purgeUntouchedSamples } from './knowledge_sample_purge';
import { preserveUnreadable, readLocal, saveLocalJson } from './local_store';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';

export const STORAGE_KEY = 'folio_knowledge_suites_v1';

let cachedSuiteState: PersistedKnowledgeSuitesState | null = null;

export function loadSuiteState(): PersistedKnowledgeSuitesState {
  if (cachedSuiteState) return cachedSuiteState;
  const fallback = createDefaultState();
  try {
    const raw = readLocal(STORAGE_KEY);
    if (!raw) {
      // Not saved here: an empty default written before the desktop vault has loaded could replace
      // the vault's copy. It is saved with the user's first change.
      cachedSuiteState = fallback;
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedKnowledgeSuitesState>;
    const merged: PersistedKnowledgeSuitesState = {
      version: 1,
      activeSubSuite:
        parsed.activeSubSuite === 'notion' || parsed.activeSubSuite === 'anki'
          ? parsed.activeSubSuite
          : 'obsidian',
      obsidian: {
        ...fallback.obsidian,
        ...(parsed.obsidian ?? {}),
        folders:
          Array.isArray(parsed.obsidian?.folders) && parsed.obsidian.folders.length > 0
            ? parsed.obsidian.folders
            : fallback.obsidian.folders,
        notes: Array.isArray(parsed.obsidian?.notes) ? parsed.obsidian.notes : fallback.obsidian.notes,
        canvases: Array.isArray(parsed.obsidian?.canvases) ? parsed.obsidian.canvases : fallback.obsidian.canvases,
      },
      notion: {
        ...fallback.notion,
        ...(parsed.notion ?? {}),
        databases: Array.isArray(parsed.notion?.databases) ? parsed.notion.databases : fallback.notion.databases,
      },
      anki: {
        ...fallback.anki,
        ...(parsed.anki ?? {}),
        decks:
          Array.isArray(parsed.anki?.decks) && parsed.anki.decks.length > 0
            ? parsed.anki.decks
            : fallback.anki.decks,
        // An empty list is the user's choice (everything deleted); only a missing list gets the empty defaults.
        cards: Array.isArray(parsed.anki?.cards) ? parsed.anki.cards : fallback.anki.cards,
        cardMeta: parsed.anki?.cardMeta ?? fallback.anki.cardMeta,
        reviewHistoryByDay: parsed.anki?.reviewHistoryByDay ?? fallback.anki.reviewHistoryByDay,
      },
      legacyImported: Array.isArray(parsed.legacyImported) ? parsed.legacyImported : [],
      samplesPurged: parsed.samplesPurged === true,
    };
    cachedSuiteState = merged;
    // Older releases filled new profiles with made-up samples; drop the ones exactly as shipped,
    // once. Not saved here (the vault may still be loading); it is saved with the next change.
    purgeUntouchedSamples(merged);
    return merged;
  } catch {
    // Never let the empty defaults silently replace unreadable data: keep a copy first, or lock the
    // key so the defaults are never saved over it.
    preserveUnreadable(STORAGE_KEY, 'Obsidian, Notion and Anki data');
    cachedSuiteState = fallback;
    return fallback;
  }
}

export function saveSuiteState(state: PersistedKnowledgeSuitesState): void {
  cachedSuiteState = state;
  saveLocalJson(STORAGE_KEY, state, 'the Obsidian, Notion and Anki data');
}
// Another window (a popped-out pane) saved the suites: drop the cache so this window does not
// write its older copy back over that change.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (ev) => {
    if (ev.key !== STORAGE_KEY) return;
    cachedSuiteState = null;
    refreshActiveMountIfConnected();
  });
}

/** v1.1.0: lets the research bus drop this module's cache after rewriting its stored payload. */
export function invalidateKnowledgeSuiteCache(): void {
  cachedSuiteState = null;
}


type SuiteRenderer = (container: HTMLElement, ctx: KnowledgeSuiteCtx) => void;
let activeMount: { container: HTMLElement; ctx: KnowledgeSuiteCtx; render: SuiteRenderer } | null = null;

/** Records the mounted suite so programmatic actions (quick capture, note creation) can refresh it. */
export function setActiveMount(container: HTMLElement, ctx: KnowledgeSuiteCtx, render: SuiteRenderer): void {
  activeMount = { container, ctx, render };
}

export function getActiveMountCtx(): KnowledgeSuiteCtx | null {
  return activeMount?.ctx ?? null;
}

export function refreshActiveMountIfConnected(): void {
  if (activeMount && activeMount.container.isConnected) {
    activeMount.render(activeMount.container, activeMount.ctx);
  }
}

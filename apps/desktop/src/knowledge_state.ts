// Loading and saving the knowledge suites' state in localStorage, with recovery of unreadable data.
import { createDefaultState } from './knowledge_seed';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';

export const STORAGE_KEY = 'folio_knowledge_suites_v1';

let cachedSuiteState: PersistedKnowledgeSuitesState | null = null;
/** Set when stored suite data could not be read; holds the key of the preserved copy. */
let unreadableSuiteKey: string | null = null;

export function loadSuiteState(): PersistedKnowledgeSuitesState {
  if (cachedSuiteState) return cachedSuiteState;
  const fallback = createDefaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedSuiteState = fallback;
      saveSuiteState(fallback);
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
        // An empty list is the user's choice (everything deleted); only a missing list gets the samples.
        cards: Array.isArray(parsed.anki?.cards) ? parsed.anki.cards : fallback.anki.cards,
        cardMeta: parsed.anki?.cardMeta ?? fallback.anki.cardMeta,
        reviewHistoryByDay: parsed.anki?.reviewHistoryByDay ?? fallback.anki.reviewHistoryByDay,
      },
    };
    cachedSuiteState = merged;
    return merged;
  } catch {
    // Never let the sample state silently replace unreadable data: keep the raw text under a
    // recovery key first, and tell the user when the suite opens.
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        unreadableSuiteKey = `${STORAGE_KEY}__unreadable_${Date.now()}`;
        localStorage.setItem(unreadableSuiteKey, raw);
      }
    } catch {
      unreadableSuiteKey = null;
    }
    cachedSuiteState = fallback;
    return fallback;
  }
}

export function saveSuiteState(state: PersistedKnowledgeSuitesState): void {
  cachedSuiteState = state;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in ephemeral sandboxes
  }
}
/** v1.1.0: lets the research bus drop this module's cache after rewriting its stored payload. */
export function invalidateKnowledgeSuiteCache(): void {
  cachedSuiteState = null;
}

/** Returns, once, the key under which unreadable stored data was preserved, so the UI can tell the user. */
export function takeUnreadableSuiteKey(): string | null {
  const key = unreadableSuiteKey;
  unreadableSuiteKey = null;
  return key;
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

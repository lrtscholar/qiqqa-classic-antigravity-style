// Journal Radar keyboard actions and focus handoff between pages and redraws.
import { readLocal, saveLocal } from './local_store';
import type { JournalWorkItemDto } from './journal_catalog';

const SEEN_KEY = 'folio_journal_seen_v1';
export const PAGE_SIZE = 20;

/** Read the boundary once per app session. Only the visit time is device-local. */
let sessionSince: number | null = null;
export function visitBoundary(now = Date.now()): number {
  if (sessionSince === null) {
    const prev = Number(readLocal(SEEN_KEY));
    sessionSince = Number.isFinite(prev) && prev > 0 ? prev : 0;
    saveLocal(SEEN_KEY, String(now), 'the time of your last journal visit');
  }
  return sessionSince;
}

const ACTIONS: Record<string, string> = {
  s: '[data-jw-star]', i: '[data-jw-grab]', x: '[data-jw-dismiss]',
  c: '[data-jw-copy-bib]', o: '[data-jw-doi]',
};
const CARD = '[data-jw-card-doi]';

export function focusArticle(root: HTMLElement, index: number): void {
  const card = root.querySelector<HTMLElement>(`[data-jw-index="${index}"]`);
  if (!card) return;
  card.focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest' });
}

/** The active article itself must have focus. Never act on a remembered DOI,
 * a checkbox, another pane, an IME keystroke or a shortcut in the toolbar. */
export function wireJournalTriage(root: HTMLElement, moveTo: (index: number) => void): void {
  root.addEventListener('focusin', (e) => {
    root.querySelector(`${CARD}[aria-current]`)?.removeAttribute('aria-current');
    const el = e.target as HTMLElement;
    if (el.matches(CARD)) el.setAttribute('aria-current', 'true');
  });
  root.addEventListener('focusout', (e) => {
    const el = e.target as HTMLElement;
    if (el.matches(CARD)) el.removeAttribute('aria-current');
  });
  root.addEventListener('keydown', (e) => {
    const card = e.target as HTMLElement;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing ||
        card !== document.activeElement || !card.matches(CARD)) return;
    const key = e.key.toLowerCase();
    if (key === 'j' || key === 'k') {
      e.preventDefault();
      moveTo(Number(card.dataset.jwIndex) + (key === 'j' ? 1 : -1));
      return;
    }
    const action = ACTIONS[key];
    if (action && !e.repeat) {
      e.preventDefault();
      card.querySelector<HTMLElement>(action)?.click();
    }
  });
}

export function captureJournalFocus(root: HTMLElement) {
  const el = document.activeElement as HTMLElement | null;
  const active = el && root.contains(el) ? el : null;
  const card = active?.closest<HTMLElement>(CARD);
  const data = active?.getAttributeNames().find((key) => key.startsWith('data-jw-'));
  const input = active instanceof HTMLInputElement && active.selectionStart !== null ? active : null;
  return {
    active: !!active,
    id: active?.id,
    selector: data ? `[${data}="${CSS.escape(active!.getAttribute(data)!)}"]` : null,
    doi: card?.dataset.jwCardDoi,
    index: Number(card?.dataset.jwIndex),
    start: input?.selectionStart,
    end: input?.selectionEnd,
    rail: root.querySelector('.jw-rail')?.scrollTop ?? 0,
    results: root.querySelector('#jw-pool-results-list')?.scrollTop ?? 0,
    expanded: Array.from(root.querySelectorAll<HTMLDetailsElement>('details[open][id]'), (d) => d.id),
  };
}
export type JournalFocus = ReturnType<typeof captureJournalFocus>;

/** If a star, import, read or hide removes a card, the next survivor occupies
 * its index. At the end of the list, hand off to the last remaining article. */
export function survivingIndex(focus: JournalFocus, filtered: JournalWorkItemDto[]): number {
  if (!focus.doi || !filtered.length) return -1;
  const match = filtered.findIndex((it) => it.doi === focus.doi);
  return match < 0 ? Math.min(focus.index, filtered.length - 1) : match;
}

export function restoreJournalFocus(root: HTMLElement, focus: JournalFocus, index: number, resetScroll: boolean): void {
  for (const id of focus.expanded) {
    const details = root.querySelector<HTMLDetailsElement>(`details#${CSS.escape(id)}`);
    if (details) details.open = true;
  }
  const rail = root.querySelector<HTMLElement>('.jw-rail');
  if (rail) rail.scrollTop = focus.rail;
  const results = root.querySelector<HTMLElement>('#jw-pool-results-list');
  if (results && !resetScroll) results.scrollTop = focus.results;
  if (!focus.active) return;
  const selector = focus.id ? `#${CSS.escape(focus.id)}` : focus.selector;
  const prev = selector ? root.querySelector<HTMLElement>(selector) : null;
  if (prev && !prev.matches(':disabled') && !prev.closest('[hidden]')) {
    prev.focus({ preventScroll: true });
    if (prev instanceof HTMLInputElement && focus.start != null) prev.setSelectionRange(focus.start, focus.end ?? focus.start);
    prev.scrollIntoView({ block: 'nearest' });
  } else if (index >= 0) {
    focusArticle(root, index);
  } else {
    const fallback = selector?.includes('del-alert') ? '#jw-new-input'
      : selector?.includes('del-author') ? '#jw-author-input' : '#jw-instant-search';
    (root.querySelector<HTMLElement>(fallback) ?? root.querySelector<HTMLElement>('[data-jw-subview][aria-pressed=true]'))?.focus();
  }
}

/** Importing a record can repaint the entire shell twice. Capture the control that
 * has focus at that instant, even if the user moved while a PDF was downloading. */
export function keepJournalFocus(render: () => void) {
  const old = document.activeElement?.closest<HTMLElement>('.jw-radar');
  const location = old?.closest<HTMLElement>('[data-dtl-content]')?.dataset.dtlContent;
  const bookmark = old && captureJournalFocus(old);
  render();
  if (!bookmark || !location || document.activeElement !== document.body) return;
  const next = document.querySelector<HTMLElement>(`[data-dtl-content="${CSS.escape(location)}"] .jw-radar`);
  next?.dispatchEvent(new CustomEvent('jw-restore-focus', { detail: bookmark }));
}

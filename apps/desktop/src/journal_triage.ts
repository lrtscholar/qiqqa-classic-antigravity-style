// Journal pool radar UI: keyboard triage (J/K to move, S star, I import, X hide, C copy BibTeX,
// O open DOI), "New since your last visit" badges, per-watchlist new counts, and open-access
// links from OpenAlex. Works on the cards journal_alerts.ts draws, by their data attributes.

import type { JournalAlertsPersistedState, JournalWorkItemDto } from './journal_catalog';
import { newSince } from './journal_radar';
import { readLocal, saveLocal } from './local_store';
import { safeUrl } from './html_util';

const SEEN_KEY = 'folio_journal_seen_v1';

/** The visit-time boundary for "new": read once per app session, then the stored time moves on. */
let sessionSince: number | null = null;

export function visitBoundary(now = Date.now()): number {
  if (sessionSince === null) {
    const prev = Number(readLocal(SEEN_KEY));
    sessionSince = Number.isFinite(prev) && prev > 0 ? prev : 0;
    saveLocal(SEEN_KEY, String(now), 'the time of your last journal visit');
  }
  return sessionSince;
}

let focusedDoi = '';
const wired = new WeakSet<HTMLElement>();

const KEY_TO_ACTION: Record<string, string> = {
  s: '[data-jw-star]',
  i: '[data-jw-grab]',
  x: '[data-jw-dismiss]',
  c: '[data-jw-copy-bib]',
  o: '[data-jw-doi]',
};

function cards(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-jw-card-doi]'));
}

function focusCard(container: HTMLElement, idx: number): void {
  const list = cards(container);
  if (!list.length) return;
  const i = Math.max(0, Math.min(list.length - 1, idx));
  for (const c of list) c.removeAttribute('aria-current');
  const card = list[i];
  card.setAttribute('aria-current', 'true');
  focusedDoi = card.dataset.jwCardDoi ?? '';
  card.focus({ preventScroll: false });
  card.scrollIntoView({ block: 'nearest' });
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

export interface StreamEnhanceCtx {
  items: JournalWorkItemDto[];
  st: JournalAlertsPersistedState;
  /** New matches per saved watchlist since the last visit. */
  watchlistNew: Record<string, number>;
}

/** Called after every render of the pool. */
export function enhanceJournalStream(container: HTMLElement, ctx: StreamEnhanceCtx): void {
  const since = visitBoundary();
  const fresh = newSince(ctx.items, since);
  const byDoi = new Map(ctx.items.map((it) => [it.doi.toLowerCase(), it]));
  const list = cards(container);
  list.forEach((card) => {
    card.tabIndex = 0;
    card.setAttribute('aria-keyshortcuts', 'J K S I X C O');
    const it = byDoi.get((card.dataset.jwCardDoi ?? '').toLowerCase());
    if (!it) return;
    const actions = card.querySelector<HTMLElement>('[data-jw-dismiss]')?.parentElement;
    if (fresh.has(it.doi.toLowerCase()) && !card.querySelector('.jw-new-badge')) {
      const b = document.createElement('span');
      b.className = 'jw-new-badge';
      b.textContent = 'New';
      b.title = 'Arrived in your pool since your last visit';
      card.prepend(b);
    }
    const oa = safeUrl(it.oa_url);
    if (oa && actions && !card.querySelector('[data-jw-oa]')) {
      const a = document.createElement('a');
      a.className = 'aug-small-btn';
      a.dataset.jwOa = it.doi;
      a.href = oa;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'Open-access PDF ↗';
      a.title = 'Free full text reported by OpenAlex';
      actions.insertBefore(a, actions.querySelector('[data-jw-dismiss]'));
    }
  });
  // Watchlists: show how many matches are new.
  container.querySelectorAll<HTMLElement>('[data-jw-alert]').forEach((b) => {
    const n = ctx.watchlistNew[b.dataset.jwAlert ?? ''] ?? 0;
    b.querySelector('.jw-new-count')?.remove();
    if (n > 0) {
      const c = document.createElement('span');
      c.className = 'jw-new-count';
      c.textContent = `${n} new`;
      c.title = `${n} matching article${n === 1 ? '' : 's'} arrived since your last visit`;
      b.append(' ', c);
    }
  });
  const streamHost = list[0]?.parentElement;
  if (streamHost && !container.querySelector('.jw-triage-hint')) {
    const hint = document.createElement('p');
    hint.className = 'jw-triage-hint';
    hint.textContent = `Keys: J/K next/previous · S star · I add to library · X hide · C copy BibTeX · O open DOI${fresh.size ? ` · ${fresh.size} new since your last visit` : ''}`;
    streamHost.before(hint);
  }
  // Keep the keyboard place across re-renders (a hidden card hands focus to the next one).
  if (focusedDoi && container.contains(document.activeElement) === false) {
    const idx = list.findIndex((c) => c.dataset.jwCardDoi === focusedDoi);
    if (idx >= 0) focusCard(container, idx);
  }
  if (wired.has(container)) return;
  wired.add(container);
  container.addEventListener('focusin', (e) => {
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-jw-card-doi]');
    if (card) focusedDoi = card.dataset.jwCardDoi ?? '';
  });
  container.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const k = e.key.toLowerCase();
    const all = cards(container);
    const cur = all.findIndex((c) => c.dataset.jwCardDoi === focusedDoi);
    if (k === 'j' || k === 'k') {
      e.preventDefault();
      focusCard(container, cur < 0 ? 0 : cur + (k === 'j' ? 1 : -1));
      return;
    }
    const sel = KEY_TO_ACTION[k];
    if (!sel || cur < 0) return;
    e.preventDefault();
    const card = all[cur];
    if (k === 'x') focusedDoi = all[cur + 1]?.dataset.jwCardDoi ?? all[cur - 1]?.dataset.jwCardDoi ?? '';
    card.querySelector<HTMLElement>(sel)?.click();
    if (k !== 'x') {
      // The click re-renders the pool; put the keyboard back on the same article.
      const again = cards(container).findIndex((c) => c.dataset.jwCardDoi === card.dataset.jwCardDoi);
      if (again >= 0) focusCard(container, again);
    } else {
      const next = cards(container).findIndex((c) => c.dataset.jwCardDoi === focusedDoi);
      if (next >= 0) focusCard(container, next);
    }
  });
}

/** Test hook. */
export function resetTriageForTests(): void {
  sessionSince = null;
  focusedDoi = '';
}

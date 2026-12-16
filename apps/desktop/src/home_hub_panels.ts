// Home (F1) card pieces: card tools (drag, width, order, hide), the Distraction Parking Lot and
// the to-do card's Notion sync bar. Markup only; qiqqa_start_hub.ts wires the controls.

import { nextSpan, spanName, type HomeCardSpan } from './home_card_layout';
import { MAX_KEPT_COPIES, RESEARCH_TODOS_DB_NAME, type TodoSyncState } from './home_todo_sync';
import { html, rawHtml, type SafeHtml } from './html_util';
import type { ParkedDistraction } from './focus_productivity';

export const HOME_CARD_NAMES: Record<string, string> = {
  quotes: 'Quotes, focus timer and background sound',
  parking: 'Distraction Parking Lot',
  workbenches: '3D Paper Shelf & research workbenches',
  libraries: 'Library banners & smart reading queue',
  todos: 'Research to-dos & milestones',
  velocity: 'Research velocity & 365-day heatmap',
  journal_watch: 'ABDC (A* & A) + Nature & Science local pool',
};

function disabledIf(on: boolean): SafeHtml | null {
  return on ? rawHtml('disabled') : null;
}

/** Drag handle, width button, move up/down and hide for one card. */
export function renderCardTools(
  cardId: string,
  idx: number,
  visibleCount: number,
  span: HomeCardSpan,
  canHide: boolean
): SafeHtml {
  const name = HOME_CARD_NAMES[cardId] ?? cardId;
  const next = nextSpan(span);
  return html`
    <span class="q-hub-card-tools" data-stop-open="1">
      <button class="q-sb-icon-btn q-hub-drag" data-hub-drag="${cardId}" aria-label="Move the ${name} card: drag, or press the arrow keys" title="Drag to move this card (arrow keys also move it)">⠿</button>
      <button class="q-sb-icon-btn q-hub-span-btn" data-hub-span="${cardId}" aria-label="Card width ${spanName(span)}; change to ${spanName(next)}" title="Width: ${spanName(span)} (${span} of 12 columns). Click for ${spanName(next)}, or drag the card's right edge.">${span}/12</button>
      <button class="q-sb-icon-btn" data-hub-up="${idx}" ${disabledIf(idx === 0)} aria-label="Move card up" title="Move card up">↑</button>
      <button class="q-sb-icon-btn" data-hub-dn="${idx}" ${disabledIf(idx === visibleCount - 1)} aria-label="Move card down" title="Move card down">↓</button>
      ${canHide && html`<button class="q-sb-icon-btn" data-hub-hide="${cardId}" aria-label="Hide card" title="Hide card (show it again from Customize Home)">✕</button>`}
    </span>
  `;
}

/** The parking lot list: park a stray thought, then clear it or turn it into a to-do later. */
export function renderParkingLotBody(
  items: readonly ParkedDistraction[],
  sprintRunning: boolean,
  undo: ParkedDistraction | null
): SafeHtml {
  const hint = sprintRunning
    ? 'Sprint running: park the thought and deal with it at the break.'
    : 'Park stray thoughts during a focus sprint, then clear them or turn them into to-dos.';
  return html`
    <p class="q-park-hint">${hint}</p>
    <div class="q-park-add">
      <input id="sp-park-in" maxlength="500" aria-label="Park a distracting thought" placeholder="Something nagging you? Park it (Enter)…" />
      <button class="aug-small-btn primary" id="sp-park-add">Park</button>
    </div>
    <div id="sp-park-recovery" aria-live="polite"></div>
    ${undo && html`<div class="q-park-undo" role="status">Cleared “${undo.text}”. <button class="aug-small-btn" id="sp-park-undo">Undo</button></div>`}
    ${
      items.length === 0
        ? html`<div class="q-park-empty">Nothing parked. Your head is clear.</div>`
        : html`<ul class="q-park-list">
            ${items.map(
              (it) => html`<li class="q-park-item">
                <span class="q-park-text">${it.text}</span>
                <span class="q-park-date">${it.createdAt}</span>
                <button class="aug-small-btn" data-park-todo="${it.id}" title="Make this a to-do and take it off the lot">→ To-do</button>
                <button class="aug-small-btn" data-park-clear="${it.id}" aria-label="Clear: ${it.text}" title="Clear (you can undo)">✓</button>
              </li>`
            )}
          </ul>`
    }
  `;
}

function timeOf(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** The to-do card's sync bar: switch on, status, open board, removed items. */
export function renderTodoSyncBar(st: TodoSyncState, linked: number): SafeHtml {
  if (!st.enabled) {
    return html`
      <div class="q-todo-sync">
        ${st.pausedReason && html`<span class="q-todo-sync-warn" role="status">${st.pausedReason}</span>`}
        <button class="aug-small-btn" id="sp-todo-sync-on" title="Keep these to-dos and a Kanban board in the Notion suite in step, both ways">${st.restoreReview ? 'Review and resume sync' : '↔ Sync with Notion board'}</button>
        ${renderConflicts(st)} ${renderRemoved(st)}
      </div>`;
  }
  const at = timeOf(st.lastSyncAt);
  return html`
    <div class="q-todo-sync" data-sync-on="1">
      <span class="q-todo-sync-state" title="Status, title, priority, milestone and due date sync both ways">↔ Synced with “${RESEARCH_TODOS_DB_NAME}”${at && ` at ${at}`} · ${linked} linked</span>
      <button class="aug-small-btn" id="sp-todo-board">Open board</button>
      <button class="aug-small-btn" id="sp-todo-sync-now">Sync now</button>
      <button class="aug-small-btn" id="sp-todo-sync-off" title="Stop syncing; nothing is removed on either side">Stop sync</button>
      ${renderConflicts(st)} ${renderRemoved(st)}
    </div>`;
}

const FIELD_LABEL: Record<string, string> = {
  title: 'Title',
  status: 'Status',
  priority: 'Priority',
  milestone: 'Milestone',
  due: 'Due date',
};

function renderConflicts(st: TodoSyncState): SafeHtml | null {
  if (st.conflicts.length === 0) return null;
  return html`
    <details class="q-todo-removed q-todo-conflicts" open>
      <summary>Conflicts (${st.conflicts.length}): edited on both sides</summary>
      <ul>
        ${st.conflicts.map(
          (c) => html`<li>
            <span class="q-park-text"><strong>${c.title || '(untitled)'}</strong> · ${FIELD_LABEL[c.field] ?? c.field}: Home “${c.homeValue || '(empty)'}” was kept; board had “${c.boardValue || '(empty)'}”</span>
            <button class="aug-small-btn" data-todo-conflict-board="${c.id}" data-todo-conflict-field="${c.field}">Use board value</button>
            <button class="aug-small-btn" data-todo-conflict-home="${c.id}" data-todo-conflict-field="${c.field}">Keep Home value</button>
          </li>`
        )}
      </ul>
    </details>`;
}

function renderRemoved(st: TodoSyncState): SafeHtml | null {
  if (st.tombstones.length === 0) return null;
  const pending = st.tombstones.filter((copy) => copy.pendingRestore);
  const removed = st.tombstones.filter((copy) => !copy.pendingRestore);
  return html`
    ${pending.length > 0 && html`<div class="q-todo-removed" role="status">
      <p>Restored on Home. Sync to put the saved details back on the board.</p>
      ${pending.map((copy) => html`<p>${copy.title}
        ${copy.restoreConflict && html`<button class="aug-small-btn" data-restore-separate="${copy.id}">Restore as separate task</button>`}
      </p>`)}
    </div>`}
    ${removed.length > 0 && html`<details class="q-todo-removed">
      <summary>Removed by sync (${removed.length})</summary>
      <p class="q-park-hint">Copies of the ${MAX_KEPT_COPIES} most recent removals are kept here.</p>
      <ul>
        ${removed.map(
          (t) => html`<li>
            <span class="q-park-text">${t.title || '(untitled)'}</span>
            <span class="q-park-date">${t.deletedOn === 'home' ? 'deleted on Home, removed from board' : 'deleted on board, removed from Home'}</span>
            <button class="aug-small-btn" data-todo-restore="${t.id}">Restore</button>
            <button class="aug-small-btn" data-todo-forget="${t.id}" title="Forget this copy for good">Forget</button>
          </li>`
        )}
      </ul>
    </details>`}`;
}

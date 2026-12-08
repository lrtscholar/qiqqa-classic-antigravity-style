// Modular 12-column Home Hub grid: card rendering, Focus Sprint timer and card wiring.

import { openExternal } from './open_external';
import { localYmd } from './date_local';
import { newId } from './new_id';
import {
  getFocusSoundscapeState,
  loadFocusProductivityState,
  recordResearchActivityPulse,
  saveFocusProductivityState,
  setFocusSoundscape,
  setFocusSoundscapeVolume,
  type FocusSoundscapeId,
} from './home_library_reader_pro';
import {
  loadJournalAlertsState,
  saveJournalAlertsState,
  describePoolSyncFailure,
  syncAbdcAndNaturePoolInBackground,
  type PoolRankFilter,
  type ResearchFieldId,
} from './journal_alerts';
import { escapeHtml } from './qiqqa_widgets';
import { computeSmartReadingQueue } from './research_power_tools';
import { copyTextReporting } from './copy_text';
import type { StartPageCtx, StartPageState } from './qiqqa_start';
import {
  type HomeHubCardId,
  type HomeHubPersistedState,
  loadHomeHubState,
  RESEARCH_WISDOM_QUOTES,
  saveHomeHubState,
} from './qiqqa_start_hub_state';
import { renderHomeHubCardHtml, type HubCardRenderCtx } from './qiqqa_start_hub_cards';
import { formatPomoClock } from './qiqqa_start_format';
import { HOME_CARD_NAMES } from './home_hub_panels';
import { HOME_CARD_SPANS, moveCard, nextSpan, spanName } from './home_card_layout';
import { wireCardDragAndResize } from './home_card_drag';
import {
  parkDistraction,
  restoreParkedDistraction,
  unparkDistraction,
  type ParkedDistraction,
} from './focus_productivity';
import {
  bindTodoSyncHooks,
  forgetRemovedTodo,
  resolveTodoConflict,
  restoreRemovedTodo,
  runTodoSync,
  scheduleTodoSync,
  showTodoBoard,
  stopTodoSync,
} from './home_todo_sync_wiring';
import { defaultCardSpans, DEFAULT_CARD_ORDER } from './qiqqa_start_hub_state';
import type { TodoSyncFields } from './home_todo_sync';
import { doiUrl } from './doi_url';

// Module-level Focus Sprint / Pomodoro Timer (ticks #sp-pomo-clock in-place with zero DOM flicker!)
let pomoSecondsRemaining = 25 * 60;
let pomoRunning = false;
let pomoIntervalId: number | null = null;
// The parked thought cleared last, offered for undo until the next park or clear.
let parkUndo: { item: ParkedDistraction; index: number } | null = null;

// ============================================================================
// Modular 12-Column Home Hub Renderer
// ============================================================================

export function renderHomeHubGrid(
  host: HTMLElement,
  ctx: StartPageCtx,
  s: StartPageState,
  hub: HomeHubPersistedState,
  journalState: ReturnType<typeof loadJournalAlertsState>,
  smartQueue: ReturnType<typeof computeSmartReadingQueue>
) {
  const visibleCards = hub.cardOrder.filter((id) => !hub.hiddenCards.includes(id));
  const focusProd = loadFocusProductivityState();
  const soundState = getFocusSoundscapeState();

  const hc: HubCardRenderCtx = {
    ctx,
    s,
    hub,
    journalState,
    smartQueue,
    visibleCards,
    focusProd,
    soundState,
    pomoSecondsRemaining,
    pomoRunning,
    parkUndo: parkUndo?.item ?? null,
  };

  host.innerHTML = `
    <div class="weblib-list-scroll">
      <div class="q-home-hub-grid">
        ${visibleCards.map((c, idx) => renderHomeHubCardHtml(hc, c, idx)).join('')}
      </div>
    </div>
  `;

  // Mount live 3D Paper Cover-Flow Shelf inside Home Hub if visible
  const home3dHost = host.querySelector<HTMLElement>('#sp-home-3d-coverflow-host');
  if (home3dHost && ctx.onMountHome3dShelf) {
    ctx.onMountHome3dShelf(home3dHost);
  }

  // The heatmap opens on the current week (its right end) when the card is too narrow for a year.
  // Run again after layout: on first render the card may not have its final width yet.
  const showCurrentWeek = () =>
    host.querySelectorAll<HTMLElement>('[data-heat-scroll]').forEach((el) => {
      el.scrollLeft = el.scrollWidth;
    });
  showCurrentWeek();
  requestAnimationFrame(showCurrentWeek);

  // Two-way to-do sync with the Notion board runs after each render while it is switched on.
  bindTodoSyncHooks({
    rerender: ctx.onRerender,
    isShown: () => host.isConnected,
    toast: ctx.onToast,
  });
  if (hub.todoSync.enabled) scheduleTodoSync();

  // Wire Card Reordering / Span / Hide Controls
  host.querySelectorAll<HTMLElement>('[data-stop-open]').forEach((el) =>
    el.addEventListener('click', (e) => e.stopPropagation())
  );
  host.querySelectorAll<HTMLButtonElement>('[data-hub-span]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.hubSpan as HomeHubCardId;
      hub.cardSpans[id] = nextSpan(hub.cardSpans[id] ?? 12);
      saveHomeHubState(hub);
      ctx.onToast(`${HOME_CARD_NAMES[id] ?? id}: ${spanName(hub.cardSpans[id]).toLowerCase()}`);
      ctx.onRerender();
    })
  );
  wireCardDragAndResize(host, {
    onMove: (dragId, targetId, after) => {
      hub.cardOrder = moveCard(hub.cardOrder, dragId as HomeHubCardId, targetId as HomeHubCardId, after);
      saveHomeHubState(hub);
      ctx.onRerender();
    },
    onStep: (id, delta) => {
      const i = visibleCards.indexOf(id as HomeHubCardId);
      const target = visibleCards[i + delta];
      if (i < 0 || !target) return;
      hub.cardOrder = moveCard(hub.cardOrder, id as HomeHubCardId, target, delta > 0);
      saveHomeHubState(hub);
      ctx.onRerender();
      // The status bar is a live region, so screen readers hear where the card went.
      ctx.onToast(`${HOME_CARD_NAMES[id] ?? id} card moved to position ${i + delta + 1} of ${visibleCards.length}`);
      window.requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>(`[data-hub-drag="${id}"]`)?.focus()
      );
    },
    onResize: (id, span) => {
      if (hub.cardSpans[id as HomeHubCardId] === span) return;
      hub.cardSpans[id as HomeHubCardId] = span;
      saveHomeHubState(hub);
      ctx.onRerender();
    },
  });
  host.querySelectorAll<HTMLButtonElement>('[data-hub-up]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.hubUp);
      if (i > 0) {
        const idA = visibleCards[i - 1];
        const idB = visibleCards[i];
        const idxA = hub.cardOrder.indexOf(idA);
        const idxB = hub.cardOrder.indexOf(idB);
        hub.cardOrder[idxA] = idB;
        hub.cardOrder[idxB] = idA;
        saveHomeHubState(hub);
        ctx.onRerender();
      }
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-hub-dn]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = Number(b.dataset.hubDn);
      if (i < visibleCards.length - 1) {
        const idA = visibleCards[i + 1];
        const idB = visibleCards[i];
        const idxA = hub.cardOrder.indexOf(idA);
        const idxB = hub.cardOrder.indexOf(idB);
        hub.cardOrder[idxA] = idB;
        hub.cardOrder[idxB] = idA;
        saveHomeHubState(hub);
        ctx.onRerender();
      }
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-hub-hide]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.hubHide as HomeHubCardId;
      if (!hub.hiddenCards.includes(id)) hub.hiddenCards.push(id);
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );

  // Quotes, Sprint Intention & WebAudio Focus Soundscapes bindings
  host.querySelector('#sp-q-shuffle')?.addEventListener('click', () => {
    hub.quoteIdx = (hub.quoteIdx + 1) % RESEARCH_WISDOM_QUOTES.length;
    saveHomeHubState(hub);
    ctx.onRerender();
  });
  host.querySelector('#sp-q-save')?.addEventListener('click', () => {
    const pool = hub.showSavedQuotesOnly
      ? RESEARCH_WISDOM_QUOTES.filter((q) => hub.bookmarkedQuoteIds.includes(q.id))
      : RESEARCH_WISDOM_QUOTES;
    const safePool = pool.length > 0 ? pool : RESEARCH_WISDOM_QUOTES;
    const q = safePool[Math.abs(hub.quoteIdx) % safePool.length];
    if (hub.bookmarkedQuoteIds.includes(q.id)) {
      hub.bookmarkedQuoteIds = hub.bookmarkedQuoteIds.filter((x) => x !== q.id);
    } else {
      hub.bookmarkedQuoteIds.push(q.id);
    }
    saveHomeHubState(hub);
    ctx.onRerender();
  });
  host.querySelector('#sp-q-filter-saved')?.addEventListener('click', () => {
    hub.showSavedQuotesOnly = !hub.showSavedQuotesOnly;
    hub.quoteIdx = 0;
    saveHomeHubState(hub);
    ctx.onRerender();
  });
  host.querySelector('#sp-q-clip')?.addEventListener('click', () => {
    const q = RESEARCH_WISDOM_QUOTES[Math.abs(hub.quoteIdx) % RESEARCH_WISDOM_QUOTES.length];
    if (ctx.onAppendQuoteToNotes) {
      ctx.onAppendQuoteToNotes(q.text, q.author);
    } else {
      void copyTextReporting(`"${q.text}" — ${q.author}`, 'Copied quote to clipboard', ctx.onToast);
    }
  });
  host.querySelector<HTMLInputElement>('#sp-sprint-intention')?.addEventListener('change', (e) => {
    const st = loadFocusProductivityState();
    st.sprintIntention = (e.target as HTMLInputElement).value;
    saveFocusProductivityState(st);
  });
  host.querySelectorAll<HTMLButtonElement>('[data-sp-sound]').forEach((b) =>
    b.addEventListener('click', () => {
      const mode = b.dataset.spSound as FocusSoundscapeId;
      setFocusSoundscape(mode);
      ctx.onRerender();
    })
  );
  host.querySelector<HTMLInputElement>('#sp-sound-vol')?.addEventListener('input', (e) => {
    setFocusSoundscapeVolume((Number((e.target as HTMLInputElement).value) || 28) / 100);
  });

  // Workbenches & 3D Shelf Card bindings
  host.querySelector('#sp-toggle-home-3d')?.addEventListener('click', () => {
    hub.showHome3dShelf = !hub.showHome3dShelf;
    saveHomeHubState(hub);
    ctx.onRerender();
  });
  host.querySelector('#sp-open-full-3d')?.addEventListener('click', () => {
    ctx.onOpenShelf3dTab?.('shelf3d');
  });
  host.querySelectorAll<HTMLButtonElement>('[data-sp-wb]').forEach((b) =>
    b.addEventListener('click', () => {
      switch (b.dataset.spWb) {
        case 'wb-shelf3d':
          ctx.onOpenShelf3dTab?.('shelf3d');
          break;
        case 'wb-cpu-ai':
          ctx.onOpenCpuAiTab?.();
          break;
        case 'wb-obsidian':
          ctx.onOpenKnowledgeSuiteTab?.('obsidian');
          break;
        case 'wb-notion':
          ctx.onOpenKnowledgeSuiteTab?.('notion');
          break;
        case 'wb-anki':
          ctx.onOpenKnowledgeSuiteTab?.('anki');
          break;
        case 'wb-writer':
          ctx.onOpenOfficeStatsTab?.('writer');
          break;
        case 'wb-prisma':
          ctx.onOpenOfficeStatsTab?.('prisma_stats');
          break;
        case 'wb-abdc':
          ctx.onOpenJournalsTab?.();
          break;
      }
    })
  );

  host.querySelector('#sp-pomo-toggle')?.addEventListener('click', () => {
    pomoRunning = !pomoRunning;
    if (pomoIntervalId !== null) {
      window.clearInterval(pomoIntervalId);
      pomoIntervalId = null;
    }
    if (pomoRunning) {
      pomoIntervalId = window.setInterval(() => {
        if (pomoSecondsRemaining > 0) {
          pomoSecondsRemaining -= 1;
          const clk = document.getElementById('sp-pomo-clock');
          if (clk) clk.textContent = formatPomoClock(pomoSecondsRemaining);
        } else {
          pomoRunning = false;
          if (pomoIntervalId !== null) window.clearInterval(pomoIntervalId);
          pomoIntervalId = null;
          const curHub = loadHomeHubState();
          curHub.focusMinutesLoggedToday += curHub.focusPresetMinutes;
          curHub.focusSessionsCompleted += 1;
          saveHomeHubState(curHub);
          recordResearchActivityPulse(3);
          pomoSecondsRemaining = curHub.focusPresetMinutes * 60;
          ctx.onToast(`Completed ${curHub.focusPresetMinutes}m Research Focus Sprint.`);
          ctx.onRerender();
        }
      }, 1000);
    }
    ctx.onRerender();
  });
  host.querySelector('#sp-pomo-reset')?.addEventListener('click', () => {
    pomoRunning = false;
    if (pomoIntervalId !== null) window.clearInterval(pomoIntervalId);
    pomoIntervalId = null;
    pomoSecondsRemaining = hub.focusPresetMinutes * 60;
    ctx.onRerender();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-pomo-min]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = Number(b.dataset.pomoMin) as 25 | 50 | 10;
      hub.focusPresetMinutes = m;
      pomoRunning = false;
      if (pomoIntervalId !== null) window.clearInterval(pomoIntervalId);
      pomoIntervalId = null;
      pomoSecondsRemaining = m * 60;
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );

  // Classic Library Banner bindings
  host.querySelectorAll<HTMLElement>('[data-open-lib]').forEach((el) =>
    el.addEventListener('click', () => ctx.onOpenLibraryTab(el.dataset.openLib!))
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const lib = ctx.libraries.find((l) => l.id === b.dataset.libEdit);
      if (lib) ctx.onEditLibrary(lib);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-del]').forEach((b) =>
    b.addEventListener('click', () => {
      const lib = ctx.libraries.find((l) => l.id === b.dataset.libDel);
      if (lib) ctx.onDeleteLibrary(lib);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-sync-target]').forEach((b) =>
    b.addEventListener('click', () => ctx.onCreateIntranetLibrary())
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-share]').forEach((b) =>
    b.addEventListener('click', () => ctx.onSyncLibraries())
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-ro]').forEach((b) =>
    b.addEventListener('click', () =>
      ctx.onToast('This library is read-write enabled (SQLite WAL + BLAKE3 CAS).')
    )
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-charts]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libCharts!;
      s.openChartsByLib[id] = !s.openChartsByLib[id];
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-lib-cover]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.libCover!;
      s.openCoverFlowByLib[id] = !(s.openCoverFlowByLib[id] ?? true);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLElement>('[data-rec-doc]').forEach((card) =>
    card.addEventListener('dblclick', () => ctx.onOpenDocTab(card.dataset.recDoc!))
  );
  host.querySelectorAll<HTMLButtonElement>('[data-rec-read]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocTab(b.dataset.recRead!);
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-rec-split]').forEach((b) =>
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      ctx.onOpenDocSplitRight(b.dataset.recSplit!);
    })
  );

  // Distraction Parking Lot bindings
  const parkNow = () => {
    const inp = host.querySelector<HTMLInputElement>('#sp-park-in');
    if (!inp || !parkDistraction(inp.value)) return;
    parkUndo = null;
    ctx.onRerender();
    window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#sp-park-in')?.focus());
  };
  host.querySelector('#sp-park-add')?.addEventListener('click', parkNow);
  host.querySelector<HTMLInputElement>('#sp-park-in')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') parkNow();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-park-clear]').forEach((b) =>
    b.addEventListener('click', () => {
      const index = focusProd.distractionPark.findIndex((x) => x.id === b.dataset.parkClear);
      const item = unparkDistraction(b.dataset.parkClear!);
      if (item) parkUndo = { item, index };
      ctx.onRerender();
    })
  );
  host.querySelector('#sp-park-undo')?.addEventListener('click', () => {
    if (parkUndo) restoreParkedDistraction(parkUndo.item, parkUndo.index);
    parkUndo = null;
    ctx.onRerender();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-park-todo]').forEach((b) =>
    b.addEventListener('click', () => {
      const item = focusProd.distractionPark.find((x) => x.id === b.dataset.parkTodo);
      if (!item) return;
      hub.todos.unshift({
        id: newId('td'),
        text: item.text,
        done: false,
        priority: 'medium',
        milestone: 'Literature Review',
        dueDate: '',
        linkedCitekeys: Array.from(item.text.matchAll(/@([a-zA-Z0-9_-]+)/g)).map((m) => m[1]),
        createdAt: localYmd(),
      });
      // Save the to-do first, so a failed save never loses the parked thought.
      if (!saveHomeHubState(hub)) return;
      unparkDistraction(item.id);
      parkUndo = null;
      ctx.onToast(`Moved to your to-dos: ${item.text}`);
      ctx.onRerender();
    })
  );

  // Notion board sync bindings
  host.querySelector('#sp-todo-sync-on')?.addEventListener('click', () => void runTodoSync({ enable: true }));
  host.querySelector('#sp-todo-sync-now')?.addEventListener('click', () => void runTodoSync());
  host.querySelector('#sp-todo-sync-off')?.addEventListener('click', () => {
    stopTodoSync();
    ctx.onToast('To-do sync stopped. The board and your to-dos stay as they are.');
    ctx.onRerender();
  });
  host.querySelector('#sp-todo-board')?.addEventListener('click', () => {
    void showTodoBoard(() => ctx.onOpenKnowledgeSuiteTab?.('notion'));
  });
  host.querySelectorAll<HTMLButtonElement>('[data-todo-restore]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const r = await restoreRemovedTodo(b.dataset.todoRestore!);
        ctx.onToast(
          r === 'ok'
            ? 'Restored.'
            : r === 'missing'
              ? 'That removed copy is no longer in the list (it was restored or forgotten already).'
              : r === 'diverged'
                ? 'Restore stopped half-way: the board has the item back but Home could not be saved. Press Sync now to finish.'
                : 'Could not restore that item: a save failed, so nothing was changed.'
        );
      } catch (err) {
        ctx.onToast(`Could not restore that item: ${err instanceof Error ? err.message : String(err)}`);
      }
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-todo-conflict-board], [data-todo-conflict-home]').forEach((b) =>
    b.addEventListener('click', () => {
      const useBoard = b.dataset.todoConflictBoard !== undefined;
      const id = (b.dataset.todoConflictBoard ?? b.dataset.todoConflictHome)!;
      const ok = resolveTodoConflict(id, b.dataset.todoConflictField as keyof TodoSyncFields, useBoard);
      ctx.onToast(
        !ok
          ? 'Could not save that choice.'
          : !useBoard
            ? "Kept Home's value."
            : loadHomeHubState().todoSync.enabled
              ? 'Using the board value; it syncs back now.'
              : 'Using the board value; it syncs when sync is on.'
      );
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-todo-forget]').forEach((b) =>
    b.addEventListener('click', () => {
      forgetRemovedTodo(b.dataset.todoForget!);
      ctx.onRerender();
    })
  );

  // To-Do List & Milestone bindings
  const addTodoNow = () => {
    const inp = host.querySelector<HTMLInputElement>('#sp-todo-in');
    const txt = inp?.value.trim() || '';
    if (!txt) return;
    const prio = (host.querySelector<HTMLSelectElement>('#sp-todo-prio')?.value ?? 'medium') as
      | 'high'
      | 'medium'
      | 'low';
    const ms = host.querySelector<HTMLSelectElement>('#sp-todo-ms')?.value ?? 'Literature Review';
    const linked = Array.from(txt.matchAll(/@([a-zA-Z0-9_-]+)/g)).map((m) => m[1]);
    hub.todos.unshift({
      id: newId('td'),
      text: txt,
      done: false,
      priority: prio,
      milestone: ms,
      dueDate: '',
      linkedCitekeys: linked,
      createdAt: localYmd(),
    });
    saveHomeHubState(hub);
    recordResearchActivityPulse(1);
    ctx.onRerender();
  };
  host.querySelector('#sp-todo-add')?.addEventListener('click', addTodoNow);
  host.querySelector<HTMLInputElement>('#sp-todo-in')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addTodoNow();
  });
  host.querySelectorAll<HTMLButtonElement>('[data-todo-flt]').forEach((b) =>
    b.addEventListener('click', () => {
      hub.todoFilter = b.dataset.todoFlt as HomeHubPersistedState['todoFilter'];
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLInputElement>('[data-todo-chk]').forEach((chk) =>
    chk.addEventListener('change', () => {
      const td = hub.todos.find((x) => x.id === chk.dataset.todoChk);
      if (td) td.done = chk.checked;
      saveHomeHubState(hub);
      if (chk.checked) recordResearchActivityPulse(2);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-todo-del]').forEach((b) =>
    b.addEventListener('click', () => {
      hub.todos = hub.todos.filter((x) => x.id !== b.dataset.todoDel);
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-todo-open-doc]').forEach((b) =>
    b.addEventListener('click', (ev) => {
      if (ev.shiftKey) ctx.onOpenDocSplitRight(b.dataset.todoOpenDoc!);
      else ctx.onOpenDocTab(b.dataset.todoOpenDoc!);
    })
  );

  // Velocity Quick Actions
  host.querySelector('#sp-vel-matrix')?.addEventListener('click', () => ctx.onOpenSynthesisMatrix?.());
  host.querySelector('#sp-vel-cpu-ai')?.addEventListener('click', () => ctx.onOpenCpuAiTab?.());
  host.querySelector('#sp-vel-discourse')?.addEventListener('click', () => ctx.onOpenDiscourseLedger?.());
  host.querySelector('#sp-vel-linter')?.addEventListener('click', () => ctx.onOpenBibLinter?.());
  host.querySelector('#sp-vel-themes')?.addEventListener('click', () => ctx.onOpenAppearanceDrawer?.());

  // Instant 0ms Local ABDC A*/A + Nature/Science Home Pool Filter bindings!
  host.querySelectorAll<HTMLButtonElement>('[data-sp-jw-rank]').forEach((b) =>
    b.addEventListener('click', () => {
      hub.homeJournalRank = b.dataset.spJwRank as PoolRankFilter;
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-sp-jw-field]').forEach((b) =>
    b.addEventListener('click', () => {
      hub.homeJournalField = b.dataset.spJwField as ResearchFieldId | 'ALL_FIELDS';
      saveHomeHubState(hub);
      ctx.onRerender();
    })
  );
  const homeJwSearch = host.querySelector<HTMLInputElement>('#sp-jw-instant-q');
  homeJwSearch?.addEventListener('input', () => {
    const pos = homeJwSearch.selectionStart ?? homeJwSearch.value.length;
    hub.homeJournalQuery = homeJwSearch.value;
    saveHomeHubState(hub);
    ctx.onRerender();
    const nextIn = document.getElementById('sp-jw-instant-q') as HTMLInputElement | null;
    if (nextIn) {
      nextIn.focus();
      nextIn.setSelectionRange(pos, pos);
    }
  });
  host.querySelectorAll<HTMLButtonElement>('[data-sp-jw-grab]').forEach((b) =>
    b.addEventListener('click', () => {
      const item = journalState.localPool.find((x) => x.doi === b.dataset.spJwGrab);
      if (!item) return;
      if (!journalState.readDois.includes(item.doi.toLowerCase())) {
        journalState.readDois.push(item.doi.toLowerCase());
        saveJournalAlertsState(journalState);
      }
      ctx.onAddJournalWorkToLibrary?.(item);
      ctx.onRerender();
    })
  );
  host.querySelectorAll<HTMLButtonElement>('[data-sp-jw-existing]').forEach((b) =>
    b.addEventListener('click', () => ctx.onOpenDocTab(b.dataset.spJwExisting!))
  );
  host.querySelectorAll<HTMLButtonElement>('[data-sp-jw-doi]').forEach((b) =>
    b.addEventListener('click', () => {
      void openExternal(doiUrl(b.dataset.spJwDoi), ctx.onToast);
    })
  );
  host.querySelector('#sp-jw-refresh')?.addEventListener('click', async () => {
    ctx.onToast('Syncing latest ABDC A*/A & Nature/Science Crossref batch into local pool…');
    const res = await syncAbdcAndNaturePoolInBackground(journalState, { force: true });
    ctx.onToast(
      res.failed
        ? describePoolSyncFailure(res)
        : res.addedCount > 0
          ? `Added ${res.addedCount} new Crossref articles (${res.totalPool} in local pool)`
          : `Local pool up to date (${res.totalPool} saved ABDC & Nature/Science articles)`
    );
    ctx.onRerender();
  });
  host.querySelector('#sp-jw-open-tab')?.addEventListener('click', () => {
    journalState.rankFilter = hub.homeJournalRank;
    journalState.activeFieldId = hub.homeJournalField;
    journalState.searchQuery = hub.homeJournalQuery;
    journalState.selectedJournalIssn = '';
    saveJournalAlertsState(journalState);
    ctx.onOpenJournalsTab?.();
  });
}

export function openCustomizeHomeHubModal(hub: HomeHubPersistedState, onRerender: () => void) {
  document.getElementById('qiqqa-customize-hub-modal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'qiqqa-customize-hub-modal';
  wrap.className = 'qiqqa-modal-backdrop';

  const closeModal = () => {
    window.removeEventListener('keydown', onEsc, true);
    wrap.remove();
  };
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
  };
  window.addEventListener('keydown', onEsc, true);

  const render = () => {
    wrap.innerHTML = `
      <div class="qiqqa-modal-window" style="width:min(560px, 96vw);">
        <div class="qiqqa-modal-titlebar">
          <span>Customize Home (F1) Research Hub</span>
          <button class="aug-small-btn" id="chm-close" aria-label="Close dialog" title="Close dialog">✕</button>
        </div>
        <div style="padding:14px;background:var(--q-surface);color:var(--q-text);display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Show or hide cards and pick each card's width (columns of 12). Drag a card's ⠿ handle on Home to move it, or its right edge to resize it.</div>
          ${hub.cardOrder
            .map((id) => {
              const vis = !hub.hiddenCards.includes(id);
              const sp = hub.cardSpans[id] ?? 12;
              return `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 9px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-radius:4px;">
                  <label style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:600;cursor:pointer;">
                    <input type="checkbox" data-chm-vis="${id}" ${vis ? 'checked' : ''} ${id === 'libraries' ? 'disabled' : ''} />
                    <span>${escapeHtml(HOME_CARD_NAMES[id] ?? id)}</span>
                  </label>
                  <span role="group" aria-label="${escapeHtml(`Width of ${HOME_CARD_NAMES[id] ?? id}`)}" style="display:inline-flex;gap:2px;">
                    ${HOME_CARD_SPANS.map(
                      (n) =>
                        `<button class="aug-small-btn ${sp === n ? 'primary' : ''}" data-chm-span="${id}" data-chm-cols="${n}" aria-pressed="${sp === n}" title="${escapeHtml(spanName(n))}">${n}</button>`
                    ).join('')}
                  </span>
                </div>`;
            })
            .join('')}
          <div style="display:flex;justify-content:space-between;padding-top:6px;">
            <button class="aug-small-btn" id="chm-reset">Reset Default Hub</button>
            <button class="aug-small-btn primary" id="chm-done">Done</button>
          </div>
        </div>
      </div>
    `;

    wrap.querySelectorAll<HTMLInputElement>('[data-chm-vis]').forEach((chk) =>
      chk.addEventListener('change', () => {
        const id = chk.dataset.chmVis as HomeHubCardId;
        if (chk.checked) hub.hiddenCards = hub.hiddenCards.filter((x) => x !== id);
        else if (!hub.hiddenCards.includes(id)) hub.hiddenCards.push(id);
        saveHomeHubState(hub);
        onRerender();
      })
    );
    wrap.querySelectorAll<HTMLButtonElement>('[data-chm-span]').forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.chmSpan as HomeHubCardId;
        hub.cardSpans[id] = Number(b.dataset.chmCols) as (typeof HOME_CARD_SPANS)[number];
        saveHomeHubState(hub);
        onRerender();
        render();
      })
    );
    wrap.querySelector('#chm-reset')?.addEventListener('click', () => {
      hub.cardOrder = [...DEFAULT_CARD_ORDER];
      hub.hiddenCards = [];
      hub.cardSpans = defaultCardSpans();
      saveHomeHubState(hub);
      onRerender();
      render();
    });
    wrap.querySelector('#chm-close')?.addEventListener('click', closeModal);
    wrap.querySelector('#chm-done')?.addEventListener('click', closeModal);
  };

  render();
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) closeModal();
  });
  document.body.appendChild(wrap);
}

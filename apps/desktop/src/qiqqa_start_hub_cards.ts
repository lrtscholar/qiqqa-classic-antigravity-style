// Home Hub card markup: one renderer per card id, sharing the per-render HubCardRenderCtx.
import {
  getFocusSoundscapeState,
  loadFocusProductivityState,
  render365DayContributionHeatmapHtml,
} from './home_library_reader_pro';
import { icon } from './icons';
import {
  filterDownloadedPoolSync,
  FLAGSHIP_JOURNALS,
  loadJournalAlertsState,
  RESEARCH_FIELDS,
} from './journal_alerts';
import { escapeHtml } from './qiqqa_widgets';
import { computeSmartReadingQueue } from './research_power_tools';
import type { StartPageCtx, StartPageState } from './qiqqa_start';
import { docKindLabel, renderLibraryStageChartHtml } from './qiqqa_start_format';
import { type HomeHubCardId, type HomeHubPersistedState, RESEARCH_WISDOM_QUOTES } from './qiqqa_start_hub_state';
import { formatPomoClock } from './qiqqa_start_format';
import { renderCardTools, renderParkingLotBody, renderTodoSyncBar } from './home_hub_panels';
import type { SafeHtml } from './html_util';
import type { ParkedDistraction } from './focus_productivity';

export interface HubCardRenderCtx {
  ctx: StartPageCtx;
  s: StartPageState;
  hub: HomeHubPersistedState;
  journalState: ReturnType<typeof loadJournalAlertsState>;
  smartQueue: ReturnType<typeof computeSmartReadingQueue>;
  visibleCards: HomeHubCardId[];
  focusProd: ReturnType<typeof loadFocusProductivityState>;
  soundState: ReturnType<typeof getFocusSoundscapeState>;
  pomoSecondsRemaining: number;
  pomoRunning: boolean;
  /** The parked thought just cleared, offered for undo. */
  parkUndo: ParkedDistraction | null;
}

function renderCardHeaderControls(hc: HubCardRenderCtx, cardId: HomeHubCardId, idx: number): SafeHtml {
  const { hub, visibleCards } = hc;
  return renderCardTools(cardId, idx, visibleCards.length, hub.cardSpans[cardId] ?? 12, cardId !== 'libraries');
}

export function renderHomeHubCardHtml(hc: HubCardRenderCtx, cardId: HomeHubCardId, idx: number): string {
  const { ctx, s, hub, journalState, smartQueue, focusProd, soundState, pomoSecondsRemaining, pomoRunning } = hc;
  const span = hub.cardSpans[cardId] ?? 12;
  const gridColStyle = `grid-column: span ${span};`;

  // 1A. Distraction Parking Lot (Freedom/Forest-style: park a thought, keep the sprint going)
  if (cardId === 'parking') {
    return `
      <section class="q-hub-card q-home-card q-park-card" data-hub-card="parking" style="${gridColStyle}">
        <div class="q-hub-card-head">
          <span class="q-hub-card-title">🅿 Distraction Parking Lot (${focusProd.distractionPark.length})</span>
          ${renderCardHeaderControls(hc, cardId, idx)}
        </div>
        ${renderParkingLotBody(focusProd.distractionPark, pomoRunning, hc.parkUndo)}
      </section>
    `;
  }

  // 1. Inspiring Research Wisdom + Focus Sprint Timer + WebAudio Focus Soundscapes
  if (cardId === 'quotes') {
    const pool = hub.showSavedQuotesOnly
      ? RESEARCH_WISDOM_QUOTES.filter((q) => hub.bookmarkedQuoteIds.includes(q.id))
      : RESEARCH_WISDOM_QUOTES;
    const safePool = pool.length > 0 ? pool : RESEARCH_WISDOM_QUOTES;
    const q = safePool[Math.abs(hub.quoteIdx) % safePool.length];
    const isSaved = hub.bookmarkedQuoteIds.includes(q.id);

    return `
      <section class="q-hub-card q-quote-banner-card q-home-quote-banner" data-hub-card="quotes" style="${gridColStyle}">
        <div class="q-quote-grid">
          <div class="q-quote-main">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;flex-wrap:wrap;">
              <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--q-link);display:inline-flex;align-items:center;gap:5px;">
                ${icon('sparkles', 13)} Quotes on research
              </span>
              <div style="display:inline-flex;align-items:center;gap:4px;">
                <button class="aug-small-btn" id="sp-q-shuffle" title="Next / Shuffle research quote">${icon('shuffle', 12)} Shuffle</button>
                <button class="aug-small-btn ${isSaved ? 'primary' : ''}" id="sp-q-save" title="Bookmark this quote">${isSaved ? '★ Saved' : '☆ Save'}</button>
                <button class="aug-small-btn ${hub.showSavedQuotesOnly ? 'primary' : ''}" id="sp-q-filter-saved" title="Filter bookmarked quotes">Saved (${hub.bookmarkedQuoteIds.length})</button>
                <button class="aug-small-btn" id="sp-q-clip" title="Append quote to Research Notes">Clip to Note</button>
              </div>
            </div>
            <blockquote class="q-wisdom-blockquote">“${escapeHtml(q.text)}”</blockquote>
            <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:4px;">
              — <strong style="color:var(--q-text);">${escapeHtml(q.author)}</strong> · <em>${escapeHtml(q.context)}</em>
            </div>
            <div style="margin-top:7px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
              <strong style="color:var(--q-text);">🎯 Sprint Goal:</strong>
              <input id="sp-sprint-intention" aria-label="Focus sprint goal" value="${escapeHtml(focusProd.sprintIntention)}" placeholder="Declare your 25m/50m deep-work objective..." style="flex:1;min-width:190px;padding:3px 7px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
            </div>
          </div>

          <!-- Focus Sprint / Pomodoro Timer + Offline WebAudio Soundscapes -->
          <div class="q-focus-sprint-box">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;">
              <span class="q-focus-sprint-title" style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-link);display:inline-flex;align-items:center;gap:4px;">
                ${icon('timer', 13)} Focus Sprint &amp; Soundscape
              </span>
              ${renderCardHeaderControls(hc, cardId, idx)}
            </div>
            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:4px 0;">
              <div id="sp-pomo-clock" style="font-size:24px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--q-text);letter-spacing:0.02em;">
                ${formatPomoClock(pomoSecondsRemaining)}
              </div>
              <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${hub.focusMinutesLoggedToday}m · ${hub.focusSessionsCompleted} sprints</span>
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px;">
              <button class="aug-small-btn primary" id="sp-pomo-toggle">${pomoRunning ? '⏸ Pause' : '▶ Start'}</button>
              <button class="aug-small-btn" id="sp-pomo-reset" aria-label="Reset timer" title="Reset timer">↺</button>
              ${([25, 50, 10] as const)
                .map(
                  (m) =>
                    `<button class="aug-small-btn ${hub.focusPresetMinutes === m ? 'primary' : ''}" data-pomo-min="${m}">${m}m</button>`
                )
                .join('')}
            </div>
            <div style="display:flex;align-items:center;gap:3px;flex-wrap:wrap;border-top:1px dashed var(--q-verydark);padding-top:5px;">
              ${(
                [
                  ['off', '🔇 Off'],
                  ['brown_noise', '🌊 Brown'],
                  ['library_rain', '🌧 Rain'],
                  ['gamma_40hz', '〰 Hum'],
                ] as const
              )
                .map(
                  ([sid, lbl]) =>
                    `<button class="aug-small-btn ${soundState.mode === sid ? 'primary' : ''}" data-sp-sound="${sid}" style="padding:1px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));" title="Offline WebAudio procedural soundscape">${lbl}</button>`
                )
                .join('')}
              <input type="range" id="sp-sound-vol" min="5" max="100" value="${Math.round(soundState.volume * 100)}" title="Focus Soundscape Volume" style="width:54px;margin-left:auto;" />
            </div>
          </div>
        </div>
      </section>
    `;
  }

  // 1B. Classic Qiqqa 3D Paper Shelf Strip + 8 Open-Source Studio Workbenches
  if (cardId === 'workbenches') {
    return `
      <section class="q-hub-card q-home-card" data-hub-card="workbenches" style="${gridColStyle}">
        <div class="q-hub-card-head">
          <span class="q-hub-card-title">
            📚 Classic Qiqqa 3D Paper Shelf &amp; Integrated Open-Source Research Suites
          </span>
          <div style="display:inline-flex;align-items:center;gap:6px;">
            <button class="aug-small-btn ${hub.showHome3dShelf ? 'primary' : ''}" id="sp-toggle-home-3d">
              ${hub.showHome3dShelf ? '▾ Hide 3D Cover-Flow' : '▸ Show 3D Cover-Flow'}
            </button>
            <button class="aug-small-btn primary" id="sp-open-full-3d">Full 3D Shelf &amp; Citation Galaxy →</button>
            ${renderCardHeaderControls(hc, cardId, idx)}
          </div>
        </div>

        ${
          hub.showHome3dShelf
            ? `<div id="sp-home-3d-coverflow-host" style="margin-bottom:10px;min-height:190px;border:1px solid var(--q-verydark);border-radius:6px;overflow:hidden;background:var(--q-verylight);"></div>`
            : ''
        }

        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(215px,1fr));gap:7px;">
          ${(
            [
              ['wb-shelf3d', '📚 3D Shelf & Citation Galaxy', 'Cover-Flow, 3D Stacks, Litmaps Timeline & VOSviewer Clusters'],
              ['wb-cpu-ai', '🧠 Local CPU Semantic AI', 'Keyword and word-overlap search, answers quoted from your PDFs, heuristic writing checks'],
              ['wb-obsidian', '💎 Obsidian Vault & Canvas', '[[WikiLinks]], Dataview Queries, Force Graph & JSONCanvas 1.0'],
              ['wb-notion', '🗂 Notion Research Databases', 'Table, Kanban, Gantt Roadmap, Calendar, Formulas & Rollups'],
              ['wb-anki', `🃏 Anki & FSRS-6 Studio`, 'Cloze, Visual Image Occlusion, PDF Highlight Auto-Deck & .apkg'],
              ['wb-writer', '🖋 LibreOffice Writer / Calc / Slides', 'Track Changes, Journal Templates, OLS Regression & Posters'],
              ['wb-prisma', '📊 PRISMA & Meta-Analysis Lab', 'PRISMA 2020 SVG Flow, Forest/Funnel Plots & GRIM/StatCheck'],
              ['wb-abdc', `📰 ABDC A*/A + Nature/Sci (${journalState.localPool.length})`, journalState.localPool.length ? `${journalState.localPool.length} saved articles · filters run offline` : `Not synced yet · ${FLAGSHIP_JOURNALS.length} journals · press Sync`],
            ] as const
          )
            .map(
              ([wid, title, desc]) => `
              <button class="q-preset-card" data-sp-wb="${wid}" style="text-align:left;padding:8px 10px;display:flex;flex-direction:column;gap:3px;">
                <div style="font-weight:700;font-size:12px;color:var(--q-text);">${escapeHtml(title)}</div>
                <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);line-height:1.35;">${escapeHtml(desc)}</div>
              </button>`
            )
            .join('')}
        </div>
      </section>
    `;
  }

  // 2. Classic Qiqqa Libraries + Smart Next-Read Queue
  if (cardId === 'libraries') {
    return `
      <section class="q-hub-card" data-hub-card="libraries" style="${gridColStyle};padding:0;background:transparent;border:none;box-shadow:none;">
        ${ctx.libraries
          .map((lib, libIdx) => {
            const isActive = lib.id === ctx.activeLibraryId;
            const libDocs = isActive ? ctx.docs : libIdx === 0 ? ctx.docs : [];
            const pdfCnt = libDocs.filter((d) => d.doc_kind === 'pdf').length;
            const epubCnt = libDocs.filter((d) => d.doc_kind.startsWith('epub')).length;
            const vanCnt = libDocs.filter((d) => d.doc_kind === 'vanilla').length;
            const showCover = s.openCoverFlowByLib[lib.id] ?? isActive;
            const showChart = !!s.openChartsByLib[lib.id];

            return `
              <div class="weblib-banner" data-lib-banner="${escapeHtml(lib.id)}" style="margin-bottom:8px;">
                <div class="weblib-title-panel" data-open-lib="${escapeHtml(lib.id)}" title="Click to open this library.">
                  <div class="weblib-icon-box">${icon('library', 26)}</div>
                  <div style="flex:1;min-width:0;">
                    <div class="weblib-header-title">${escapeHtml(lib.title)}</div>
                    <div style="color:var(--q-muted);font-size:12px;">${escapeHtml(lib.description || 'Local Portable Qiqqa / SQLite Research Library')}</div>
                    <div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));margin-top:2px;">
                      ${
                        isActive
                          ? `This library contains <strong>${libDocs.length}</strong> ${libDocs.length === 1 ? 'document' : 'documents'} (${pdfCnt} PDF${pdfCnt === 1 ? '' : 's'}, ${epubCnt} EPUB${epubCnt === 1 ? '' : 's'}, ${vanCnt} reference${vanCnt === 1 ? '' : 's'} without a file) · ${lib.watch_folders.length} watch folder${lib.watch_folders.length === 1 ? '' : 's'}.`
                          : `Click this header to open <strong>${escapeHtml(lib.title)}</strong> (${lib.watch_folders.length} Watch Folder(s)).`
                      }
                    </div>
                    <div class="weblib-links-row" data-stop-open="1">
                      <span>·</span>
                      <button class="q-hyperlink" data-lib-sync-target="${escapeHtml(lib.id)}">Change Sync Target</button>
                      <span>·</span>
                      <button class="q-hyperlink" data-lib-share="${escapeHtml(lib.id)}">Share Target</button>
                      <span>·</span>
                      <button class="q-hyperlink" data-lib-edit="${escapeHtml(lib.id)}">Edit</button>
                      <span>·</span>
                      <button class="q-hyperlink" data-lib-del="${escapeHtml(lib.id)}">Delete</button>
                      <span>·</span>
                    </div>
                  </div>

                  <div style="display:flex;align-items:center;gap:4px;" data-stop-open="1">
                    <button class="aug-tb-btn icon-only" data-lib-ro="${escapeHtml(lib.id)}" title="Read-only status check">${icon('lock', 15)}</button>
                    <button class="aug-tb-btn icon-only ${showChart ? 'checked' : ''}" data-lib-charts="${escapeHtml(lib.id)}" title="Toggle Weekly Activity &amp; Reading Stage breakdown">${icon('chart', 15)}</button>
                    <button class="aug-tb-btn icon-only ${showCover ? 'checked' : ''}" data-lib-cover="${escapeHtml(lib.id)}" title="Toggle Smart What-To-Read-Next Queue">${icon('book', 15)}</button>
                    ${libIdx === 0 ? renderCardHeaderControls(hc, cardId, idx) : ''}
                  </div>
                </div>

                ${isActive && showChart && libDocs.length > 0 ? renderLibraryStageChartHtml(libDocs) : ''}

                ${
                  isActive && showCover && libDocs.length > 0
                    ? `
                    <div class="weblib-rec-area">
                      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                        <strong style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">Smart “What Should I Read Next?” Queue — Ranked by To-Do Links, Stage &amp; Relevance</strong>
                        <button class="q-hyperlink" data-open-lib="${escapeHtml(lib.id)}">Open Full Library →</button>
                      </div>
                      <div class="weblib-rec-cards">
                        ${smartQueue
                          .map(
                            ({ doc: d, score, reasons }) => `
                          <div class="weblib-rec-card" data-rec-doc="${escapeHtml(d.id)}" title="Double-click to read '${escapeHtml(d.title)}'">
                            <div style="display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
                              <span style="font-weight:700;color:var(--q-link);">${score} pts · ${escapeHtml(reasons[0] ?? d.reading_stage)}</span>
                              <span style="color:var(--q-muted);">${d.year ?? ''} · ${docKindLabel(d.doc_kind)}</span>
                            </div>
                            <div style="font-weight:700;font-size:12px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                              ${escapeHtml(d.title)}
                            </div>
                            <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                              ${escapeHtml(d.authors_display)}
                            </div>
                            <div style="display:flex;gap:4px;margin-top:auto;justify-content:flex-end;">
                              <button class="aug-small-btn" data-rec-read="${escapeHtml(d.id)}">Open</button>
                              <button class="aug-small-btn" data-rec-split="${escapeHtml(d.id)}" title="Open in Right Split">Split ▸</button>
                            </div>
                          </div>`
                          )
                          .join('')}
                      </div>
                    </div>`
                    : ''
                }
              </div>`;
          })
          .join('')}
      </section>
    `;
  }

  // 3. Research To-Do List & Milestone Tracker
  if (cardId === 'todos') {
    const doneCnt = hub.todos.filter((t) => t.done).length;
    const pct = hub.todos.length > 0 ? Math.round((doneCnt / hub.todos.length) * 100) : 0;
    const filteredTodos = hub.todos.filter((t) => {
      if (hub.todoFilter === 'active') return !t.done;
      if (hub.todoFilter === 'done') return t.done;
      if (hub.todoFilter === 'high') return t.priority === 'high' && !t.done;
      return true;
    });

    return `
      <section class="q-hub-card" data-hub-card="todos" style="${gridColStyle}">
        <div class="q-hub-card-head">
          <span class="q-hub-card-title">${icon('todo', 15)} Research To-Do List &amp; Milestone Tracker (${doneCnt}/${hub.todos.length})</span>
          ${renderCardHeaderControls(hc, cardId, idx)}
        </div>

        ${renderTodoSyncBar(hub.todoSync, hub.todoSync.enabled ? Object.keys(hub.todoSync.base).length : 0)}

        <!-- Milestone Progress Bar -->
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
          <div style="flex:1;height:8px;background:var(--q-light);border:1px solid var(--q-verydark);border-radius:999px;overflow:hidden;">
            <div style="height:100%;width:${pct}%;background:var(--q-link);transition:width 180ms ease;"></div>
          </div>
          <span style="font-size:max(11px, calc(11px * var(--q-fs, 1)));font-weight:700;color:var(--q-link);">${hub.todos.length > 0 ? `${pct}% of to-dos done` : 'No to-dos yet'}</span>
        </div>

        <!-- Add New To-Do Row -->
        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;">
          <input
            id="sp-todo-in"
            aria-label="Add a research task"
            list="sp-citekey-dl"
            placeholder="Add research task (mention @citekey to link paper)..."
            style="flex:1;min-width:170px;padding:5px 8px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-verylight);color:var(--q-text);font-size:12px;"
          />
          <datalist id="sp-citekey-dl">
            ${ctx.docs.map((d) => `<option value="Read @${escapeHtml(d.citekey)} — ${escapeHtml(d.title.slice(0, 36))}"></option>`).join('')}
          </datalist>
          <select id="sp-todo-prio" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
            <option value="high">High</option>
            <option value="medium" selected>Medium</option>
            <option value="low">Low</option>
          </select>
          <select id="sp-todo-ms" style="padding:4px 6px;border:1px solid var(--q-veryverydark);border-radius:4px;background:var(--q-surface);color:var(--q-text);font-size:max(11px, calc(11px * var(--q-fs, 1)));">
            <option value="Literature Review">Lit Review</option>
            <option value="Methodology">Methodology</option>
            <option value="Experiments">Experiments</option>
            <option value="Manuscript Draft">Drafting</option>
            <option value="Submission">Submission</option>
          </select>
          <button class="aug-small-btn primary" id="sp-todo-add">+ Add</button>
        </div>

        <!-- Filter Pills -->
        <div style="display:flex;gap:4px;margin-bottom:8px;flex-wrap:wrap;">
          ${(
            [
              ['all', `All (${hub.todos.length})`],
              ['active', `Active (${hub.todos.length - doneCnt})`],
              ['high', 'High Priority'],
              ['done', `Completed (${doneCnt})`],
            ] as const
          )
            .map(
              ([fid, lbl]) =>
                `<button class="aug-small-btn ${hub.todoFilter === fid ? 'primary' : ''}" data-todo-flt="${fid}" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));padding:1px 7px;">${lbl}</button>`
            )
            .join('')}
        </div>

        <div style="display:flex;flex-direction:column;gap:5px;max-height:230px;overflow-y:auto;">
          ${
            filteredTodos.length === 0
              ? `<div style="padding:14px;text-align:center;color:var(--q-muted);font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">No tasks in this filter — add a goal above!</div>`
              : filteredTodos
                  .map((t) => {
                    const prioCol =
                      t.priority === 'high' ? '#dc2626' : t.priority === 'medium' ? '#d97706' : '#0284c7';
                    return `
                      <div class="q-todo-row ${t.done ? 'done' : ''}">
                        <label class="q-chk-hit"><input type="checkbox" data-todo-chk="${escapeHtml(t.id)}" ${t.done ? 'checked' : ''} aria-label="Done: ${escapeHtml(t.text)}" /></label>
                        <div style="flex:1;min-width:0;">
                          <div style="font-size:12px;line-height:1.35;${t.done ? 'text-decoration:line-through;color:var(--q-muted);' : 'color:var(--q-text);font-weight:500;'}">
                            ${escapeHtml(t.text)}
                          </div>
                          <div style="display:flex;align-items:center;gap:5px;margin-top:3px;flex-wrap:wrap;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">
                            <span style="width:7px;height:7px;border-radius:999px;background:${prioCol};display:inline-block;"></span>
                            <span style="color:var(--q-muted);">${escapeHtml(t.milestone)}</span>
                            ${t.dueDate ? `<span style="color:var(--q-muted);">· Due ${escapeHtml(t.dueDate)}</span>` : ''}
                            ${t.linkedCitekeys
                              .map((ck) => {
                                const matched = ctx.docs.find(
                                  (d) => d.citekey.toLowerCase() === ck.toLowerCase()
                                );
                                return matched
                                  ? `<button class="q-hyperlink" data-todo-open-doc="${escapeHtml(matched.id)}" style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;" title="Click to open @${escapeHtml(ck)} in Reader">@${escapeHtml(ck)}</button>`
                                  : `<span style="color:var(--q-link);">@${escapeHtml(ck)}</span>`;
                              })
                              .join(' ')}
                          </div>
                        </div>
                        <button class="aug-small-btn" data-todo-del="${escapeHtml(t.id)}" title="Delete task" style="padding:0 5px;">✕</button>
                      </div>`;
                  })
                  .join('')
          }
        </div>
      </section>
    `;
  }

  // 4. Research Velocity, 365-Day Contribution Heatmap & Vault Analytics Card
  if (cardId === 'velocity') {
    let totalHl = 0;
    let totalBoxes = 0;
    let annotatedDocs = 0;
    for (const d of ctx.docs) {
      const ex = ctx.getDocExtra?.(d);
      const h = ex?.highlights?.length ?? 0;
      const b = ex?.boxAnnotations?.length ?? 0;
      totalHl += h;
      totalBoxes += b;
      if (h + b > 0 || d.reading_stage === 'Read' || d.reading_stage === 'Reviewed') {
        annotatedDocs++;
      }
    }
    const words = ctx.totalWordsWritten ?? 0;

    return `
      <section class="q-hub-card q-home-card" data-hub-card="velocity" style="${gridColStyle}">
        <div class="q-hub-card-head">
          <span class="q-hub-card-title">${icon('chart', 15)} Research Velocity, Heatmap &amp; Synthesis Dashboard</span>
          ${renderCardHeaderControls(hc, cardId, idx)}
        </div>

        <div class="q-kpi-grid">
          <div class="q-kpi-tile">
            <div class="q-kpi-val">${ctx.docs.length}</div>
            <div class="q-kpi-lbl">Papers (${annotatedDocs} Active)</div>
          </div>
          <div class="q-kpi-tile">
            <div class="q-kpi-val">${totalHl + totalBoxes}</div>
            <div class="q-kpi-lbl">${totalHl} Highlights · ${totalBoxes} Boxes</div>
          </div>
          <div class="q-kpi-tile">
            <div class="q-kpi-val">${words.toLocaleString()}</div>
            <div class="q-kpi-lbl">Draft &amp; Note Words</div>
          </div>
          <div class="q-kpi-tile">
            <div class="q-kpi-val">${ctx.dueCardsCount}</div>
            <div class="q-kpi-lbl">Anki / FSRS Due</div>
          </div>
        </div>

        <div style="margin-top:9px;">
          ${render365DayContributionHeatmapHtml(focusProd.dailyActivityByYmd)}
        </div>

        <div style="display:flex;gap:6px;margin-top:9px;flex-wrap:wrap;">
          <button class="aug-small-btn primary" id="sp-vel-matrix">${icon('matrix', 13)} Synthesis Matrix</button>
          <button class="aug-small-btn" id="sp-vel-cpu-ai">🧠 CPU Semantic AI</button>
          <button class="aug-small-btn" id="sp-vel-discourse">${icon('discourse', 13)} Discourse QCE</button>
          <button class="aug-small-btn" id="sp-vel-linter">${icon('lint', 13)} Lint BibTeX</button>
          <button class="aug-small-btn" id="sp-vel-themes">${icon('palette', 13)} 24 Looseleaf Palettes</button>
        </div>
      </section>
    `;
  }

  // 5. Downloaded ABDC (A* & A) + Nature & Science Instant Local Pool Filter Card
  const homeFilteredPool = filterDownloadedPoolSync(journalState, ctx.docs, {
    rankFilter: hub.homeJournalRank,
    fieldId: hub.homeJournalField,
    query: hub.homeJournalQuery,
    sortBy: 'published',
  });
  const activeFieldObj = RESEARCH_FIELDS.find((f) => f.id === hub.homeJournalField);

  return `
    <section class="q-hub-card q-home-card" data-hub-card="journal_watch" style="${gridColStyle}">
      <div class="q-hub-card-head">
        <span class="q-hub-card-title">
          ${icon('journal', 15)} ABDC (A* &amp; A) + Nature &amp; Science Downloaded Pool —
          <span style="color:var(--q-link);">${escapeHtml(hub.homeJournalRank === 'ALL' ? 'All Tiers' : hub.homeJournalRank)} · ${escapeHtml(activeFieldObj ? activeFieldObj.shortLabel : 'All 10 Fields')} (${homeFilteredPool.length}/${journalState.localPool.length})</span>
        </span>
        <div style="display:inline-flex;align-items:center;gap:6px;">
          <button class="aug-small-btn" id="sp-jw-refresh" title="Download latest Crossref batch into local pool">↻ Sync Crossref Batch</button>
          <button class="aug-small-btn primary" id="sp-jw-open-tab">Open Full Pool (${journalState.localPool.length}) →</button>
          ${renderCardHeaderControls(hc, cardId, idx)}
        </div>
      </div>

      <!-- Instant 0ms Local Tier & Keyword Filter Row -->
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:7px;">
        ${(
          [
            ['ALL', 'All Downloaded'],
            ['Nature/Science', 'Nature & Science'],
            ['ABDC A*', 'ABDC A*'],
            ['ABDC A', 'ABDC A'],
          ] as const
        )
          .map(
            ([rk, lbl]) =>
              `<button class="aug-small-btn ${hub.homeJournalRank === rk ? 'primary' : ''}" data-sp-jw-rank="${rk}">${escapeHtml(lbl)}</button>`
          )
          .join('')}
        <input
          id="sp-jw-instant-q"
          type="search"
          value="${escapeHtml(hub.homeJournalQuery)}"
          placeholder="Instant local filter over downloaded pool (0ms)..."
          style="flex:1;min-width:190px;padding:3px 8px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"
        />
      </div>

      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:9px;">
        <button class="aug-small-btn ${hub.homeJournalField === 'ALL_FIELDS' ? 'primary' : ''}" data-sp-jw-field="ALL_FIELDS">All 10 Fields</button>
        ${RESEARCH_FIELDS.map(
          (f) =>
            `<button class="aug-small-btn ${hub.homeJournalField === f.id ? 'primary' : ''}" data-sp-jw-field="${f.id}" title="${escapeHtml(f.description)}">${escapeHtml(f.shortLabel)}</button>`
        ).join('')}
      </div>

      <div id="sp-jw-cards-host" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px;">
        ${homeFilteredPool
          .slice(0, 6)
          .map((it) => {
            const existing = ctx.docs.find(
              (d) => d.doi && d.doi.toLowerCase() === it.doi.toLowerCase()
            );
            const rkBg =
              it.rank === 'Nature/Science'
                ? '#7c2d12'
                : it.rank === 'ABDC A*'
                  ? '#1e3a8a'
                  : '#065f46';
            return `
              <div style="padding:10px 12px;background:var(--q-verylight);border:1px solid var(--q-verydark);border-left:3px solid ${existing ? 'var(--accent-success, #16a34a)' : 'var(--q-link)'};border-radius:4px;display:flex;flex-direction:column;gap:4px;">
                <div style="font-weight:700;font-size:12px;line-height:1.35;color:var(--q-text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
                  <span style="background:${rkBg};color:#fff;font-size:max(11px, calc(9px * var(--q-fs, 1)));padding:1px 5px;border-radius:3px;margin-right:4px;vertical-align:middle;">${escapeHtml(it.rank ?? 'ABDC A*')}</span>
                  ${escapeHtml(it.title)}
                </div>
                <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  <em>${escapeHtml(it.venue)}</em> · ${escapeHtml(it.published_date || String(it.year ?? ''))} · Cited by ${it.cited_by_count} · ${escapeHtml(it.authors_display)}
                </div>
                <div style="display:flex;gap:5px;margin-top:auto;padding-top:4px;">
                  ${
                    existing
                      ? `<button class="aug-small-btn" data-sp-jw-existing="${escapeHtml(existing.id)}" style="color:var(--accent-success, #16a34a);border-color:var(--accent-success, #16a34a);font-weight:700;">✓ In Library (@${escapeHtml(existing.citekey)})</button>`
                      : `<button class="aug-small-btn primary" data-sp-jw-grab="${escapeHtml(it.doi)}">+ Add to Library</button>`
                  }
                  <button class="aug-small-btn" data-sp-jw-doi="${escapeHtml(it.doi)}">DOI ↗</button>
                </div>
              </div>`;
          })
          .join('')}
      </div>
    </section>
  `;
}

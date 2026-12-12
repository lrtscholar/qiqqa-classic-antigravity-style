// Obsidian-style vault: editor, preview, graph and JSON Canvas views.
import {
  computeUnlinkedMentions,
  findNoteByTarget,
} from './knowledge_markdown';
import type { KnowledgeSuiteCtx, PersistedKnowledgeSuitesState } from './knowledge_types';
import { currentMonthIso, escapeHtml, todayIsoDate } from './knowledge_util';
import { renderObsidianCenterHtml } from './knowledge_obsidian_center';
import {
  wireObsidianVaultControls,
  wireObsidianLiveEditor,
  wireObsidianExportImport,
  wireObsidianGraphControls,
  selectVaultView,
} from './knowledge_obsidian_wiring';
import { wireObsidianCanvasControls } from './knowledge_obsidian_canvas';
import { renderObsidianEmptyVault } from './knowledge_obsidian_empty';
import { html, rawHtml, setHtml } from './html_util';
import { icon } from './icons';
import { notesReferencingBlocksOf } from './knowledge_block_refs';
import { inNoteLibrary, linkedNotePapers, noteBody, notePaperIndex, vaultRecord, wikiTargets } from './note_sources';
import { noteSourceUrl } from './reader_clip_events';

/** Canvas or graph with no notes in the vault yet. */
function renderNoteFreeBoard(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const obs = state.obsidian;
  const centerHtml = renderObsidianCenterHtml({ activeNote: undefined, ctx, obs });
  setHtml(host, html`<section class="fks-main">
      <div class="fks-subbar">
        <div class="fks-view-options">
          <button class="fks-btn fks-btn-xs" data-obs-mode="split">${icon('notes', 14)} Notes</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'graph' ? 'fks-btn-primary' : ''}" data-obs-mode="graph" aria-pressed="${String(obs.workspaceMode === 'graph')}">${icon('brainstorm', 14)} Graph</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'canvas' ? 'fks-btn-primary' : ''}" data-obs-mode="canvas" aria-pressed="${String(obs.workspaceMode === 'canvas')}">${icon('palette', 14)} Canvas</button>
        </div>
      </div>
      ${rawHtml(centerHtml)}
    </section>`);
  host.querySelectorAll<HTMLElement>('[data-obs-mode]').forEach((btn) =>
    btn.addEventListener('click', () => {
      void selectVaultView(ctx, rerender, { mode: btn.dataset.obsMode as typeof obs.workspaceMode });
    })
  );
  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((el) =>
    el.addEventListener('click', () => el.dataset.fksOpenDoc && ctx.onOpenDoc(el.dataset.fksOpenDoc))
  );
  wireObsidianGraphControls({ ctx, host, obs, rerender, state });
  wireObsidianCanvasControls({ activeNote: undefined, ctx, host, obs, rerender, state });
}

// --- Obsidian Sub-Suite UI Renderer ---

export function renderObsidianSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const obs = state.obsidian;
  const activeNote = obs.notes.find((n) => n.id === obs.activeNoteId) ?? obs.notes[0];
  if (!activeNote) {
    // An empty vault: canvas and graph still work; the note views show the start screen.
    if (obs.workspaceMode === 'canvas' || obs.workspaceMode === 'graph') {
      renderNoteFreeBoard(host, state, ctx, rerender);
    } else {
      renderObsidianEmptyVault(host, ctx, rerender);
    }
    return;
  }

  // Filter notes for sidebar
  const q = obs.searchQuery.trim().toLowerCase();
  const filteredNotes = obs.notes.filter((n) => {
    if (obs.activeStatusFilter !== 'all' && n.frontmatter.status !== obs.activeStatusFilter) {
      return false;
    }
    if (obs.activeTagFilter) {
      const needle = obs.activeTagFilter.toLowerCase();
      const hasFm = n.frontmatter.tags.some((t) => t.toLowerCase() === needle);
      const hasBody = n.body.toLowerCase().includes(`#${needle}`);
      if (!hasFm && !hasBody) return false;
    }
    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.body.toLowerCase().includes(q) ||
      n.frontmatter.citekey.toLowerCase().includes(q) ||
      n.frontmatter.tags.some((t) => t.toLowerCase().includes(q))
    );
  });

  // Collect all tags across vault
  const allVaultTags = Array.from(
    new Set(obs.notes.flatMap((n) => n.frontmatter.tags))
  ).sort();

  // Mini-calendar calculation for obs.calendarMonthIso
  const [calYearStr, calMonthStr] = (obs.calendarMonthIso || currentMonthIso()).split('-');
  const calYear = parseInt(calYearStr, 10) || new Date().getFullYear();
  const calMonth = (parseInt(calMonthStr, 10) || new Date().getMonth() + 1) - 1;
  const firstOfMonth = new Date(calYear, calMonth, 1);
  const startWeekday = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const dailyLogDates = new Set(
    obs.notes
      .filter((n) => n.folder === '40 Daily Lab Logs' || /^Lab Log \d{4}-\d{2}-\d{2}/.test(n.title))
      .map((n) => {
        const m = /(\d{4}-\d{2}-\d{2})/.exec(n.title);
        return m ? m[1] : '';
      })
      .filter(Boolean)
  );

  let miniCalCells = '';
  for (let pad = 0; pad < startWeekday; pad++) {
    miniCalCells += `<span></span>`;
  }
  const todayStr = todayIsoDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = iso === todayStr;
    const hasLog = dailyLogDates.has(iso);
    miniCalCells += `<button class="fks-minical-day ${isToday ? 'is-today' : ''} ${hasLog ? 'has-log' : ''}" data-obs-cal-day="${iso}" title="Open or create Lab Log ${iso}">${day}</button>`;
  }

  // Backlinks & Outgoing links & Unlinked mentions for activeNote
  const papers = notePaperIndex(ctx.docs, ctx.libraryId);
  const primary = papers.resolve(activeNote);
  const backlinks = obs.notes.filter((other) => {
    if (other.id === activeNote.id) return false;
    if (primary && linkedNotePapers(vaultRecord(other), papers, ctx.libraryId).has(primary.id)) return true;
    for (const token of wikiTargets(noteBody(other))) {
      if (token.startsWith('@')) continue;
      const target = findNoteByTarget(obs.notes, token);
      if (target && target.id === activeNote.id) return true;
    }
    return false;
  });

  for (const n of notesReferencingBlocksOf(activeNote, obs.notes)) {
    if (!backlinks.includes(n)) backlinks.push(n);
  }

  const uniqueOutgoing = Array.from(new Set(wikiTargets(noteBody(activeNote))));
  if (activeNote.citationLibraryId && activeNote.citationLibraryId === ctx.libraryId) {
    const sources = linkedNotePapers(vaultRecord(activeNote), papers, ctx.libraryId);
    for (const target of uniqueOutgoing) {
      const linked = target.startsWith('@') && papers.resolve(activeNote, target);
      if (linked) sources.delete(linked.id);
    }
    for (const id of sources) uniqueOutgoing.push('@' + noteSourceUrl(id, undefined, ctx.libraryId));
  }
  const unlinkedHits = computeUnlinkedMentions(activeNote, obs.notes, ctx.docs, ctx.libraryId);

  const pinnedNotes = filteredNotes.filter((n) => n.pinned);

  const folderTreeHtml = obs.folders
    .map((folder) => {
      const notesInFolder = filteredNotes.filter((n) => n.folder === folder);
      return `<div class="fks-tree-folder">
        <div class="fks-tree-folder-hdr">
          <span>${icon('folder', 14)} ${escapeHtml(folder)}</span>
          <span class="fks-badge">${notesInFolder.length}</span>
        </div>
        ${notesInFolder
          .map(
            (n) => html`<button type="button" class="fks-note-item ${n.id === activeNote.id ? 'is-active' : ''}"
                data-obs-select-note="${n.id}" aria-pressed="${String(n.id === activeNote.id)}">
              <span class="is-fb7680b" title="${n.title}">${n.pinned && icon('bookmark', 14)} ${n.title || 'Untitled'}</span>
              <span class="is-868f9b2" title="${n.frontmatter.status}">${n.frontmatter.status === 'evergreen' ? '🌲' : n.frontmatter.status === 'budding' ? '🌿' : n.frontmatter.status === 'literature' ? '📖' : n.frontmatter.status === 'log' ? '🗓️' : '🌱'}</span>
            </button>`
          )
          .join('')}
      </div>`;
    })
    .join('');
  const centerHtml = renderObsidianCenterHtml({ activeNote, ctx, obs });

  host.innerHTML = `
    <!-- Left Slip-Box Explorer & Mini Calendar -->
    <aside class="fks-sidebar">
      <div class="is-74cac98">
        <input class="is-97445a8 fks-input" id="obs-vault-search" aria-label="Search vault" value="${escapeHtml(obs.searchQuery)}" placeholder="Search vault, #tags, @citekey…" />
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="obs-new-zettel" title="New Permanent Zettel">+ Note</button>
      </div>

      <div class="is-d185606">
        <select class="is-cf3f3fb fks-select" id="obs-template-select">
          <option value="">+ From Template…</option>
          <option value="zettel">🌱 Permanent Atomic Zettel</option>
          <option value="lit">📖 Literature Synthesis Note</option>
          <option value="moc">🗺️ Map of Content (MOC)</option>
          <option value="protocol">🧪 Empirical Protocol</option>
          <option value="daily">🗓️ Today's Lab Log</option>
        </select>
        <button class="fks-btn fks-btn-xs" id="obs-today-log-btn" title="Open Today's Daily Research Note">${icon('calendar', 14)} Today</button>
      </div>

      ${
        ctx.docs.length > 0
          ? `<div class="is-74cac98">
              <select class="is-f0ca823 fks-select" id="obs-lit-doc-picker">
                <option value="">Make literature note from paper…</option>
                ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 34))}</option>`).join('')}
              </select>
            </div>`
          : ''
      }

      <!-- Mini Calendar Picker -->
      <div class="fks-minical">
        <div class="is-1732748">
          <button class="fks-btn fks-btn-xs" id="obs-cal-prev" aria-label="Previous month" title="Previous month">‹</button>
          <span>Lab logs · ${calYear}-${String(calMonth + 1).padStart(2, '0')}</span>
          <button class="fks-btn fks-btn-xs" id="obs-cal-next" aria-label="Next month" title="Next month">›</button>
        </div>
        <div class="is-d4dc73e fks-minical-grid">
          <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
        </div>
        <div class="fks-minical-grid">${miniCalCells}</div>
      </div>

      <!-- Tag & Status Filters -->
      <div class="is-c8a2088">
        <select class="is-f0ca823 fks-select" id="obs-status-filter">
          <option value="all" ${obs.activeStatusFilter === 'all' ? 'selected' : ''}>All Maturity</option>
          <option value="evergreen" ${obs.activeStatusFilter === 'evergreen' ? 'selected' : ''}>🌲 Evergreen</option>
          <option value="budding" ${obs.activeStatusFilter === 'budding' ? 'selected' : ''}>🌿 Budding</option>
          <option value="seedling" ${obs.activeStatusFilter === 'seedling' ? 'selected' : ''}>🌱 Seedling</option>
          <option value="literature" ${obs.activeStatusFilter === 'literature' ? 'selected' : ''}>📖 Literature</option>
          <option value="log" ${obs.activeStatusFilter === 'log' ? 'selected' : ''}>🗓️ Lab Logs</option>
        </select>
        <button class="fks-btn fks-btn-xs" id="obs-new-folder">+ Folder</button>
      </div>
      ${
        allVaultTags.length > 0
          ? `<div class="is-0202c9c">
              ${obs.activeTagFilter ? `<span class="is-3b6a3a6 fks-badge fks-badge-warn" id="obs-clear-tag">Clear #${escapeHtml(obs.activeTagFilter)} ×</span>` : ''}
              ${allVaultTags
                .slice(0, 10)
                .map(
                  (t) =>
                    `<span class="fks-badge" data-fks-tag-chip="${escapeHtml(t)}" style="cursor:pointer;${obs.activeTagFilter === t ? 'outline:1.5px solid var(--q-link);' : ''}">#${escapeHtml(t)}</span>`
                )
                .join('')}
            </div>`
          : ''
      }

      ${
        pinnedNotes.length > 0
          ? `<div>
              <div class="fks-section-title"><span>${icon('bookmark', 14)} Pinned</span><span>${pinnedNotes.length}</span></div>
              ${pinnedNotes
                .map(
                  (n) =>
                    html`<button type="button" class="fks-note-item ${n.id === activeNote.id ? 'is-active' : ''}"
                        data-obs-select-note="${n.id}" aria-pressed="${String(n.id === activeNote.id)}">
                      <span class="is-fb7680b" title="${n.title}">${icon('bookmark', 14)} ${n.title || 'Untitled'}</span>
                    </button>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div class="is-97445a8">
        <div class="is-c81ce4b fks-section-title"><span>Slip-Box Folders</span><span>${filteredNotes.length}</span></div>
        ${folderTreeHtml}
      </div>
    </aside>

    <!-- Main Workspace Column -->
    <section class="fks-main">
      <div class="fks-subbar">
        <div class="fks-view-options" role="group" aria-label="Note view">
          ${([
            ['split', 'split', 'Split'],
            ['editor', 'ink', 'Editor'],
            ['preview', 'book', 'Reader'],
            ['graph', 'brainstorm', 'Graph'],
            ['canvas', 'palette', 'Canvas'],
          ] as const).map(([mode, glyph, label]) => html`<button class="fks-btn fks-btn-xs ${obs.workspaceMode === mode ? 'fks-btn-primary' : ''}"
            data-obs-mode="${mode}" aria-pressed="${String(obs.workspaceMode === mode)}">${icon(glyph, 14)} ${label}</button>`).join('')}
        </div>
        <div class="is-775ec20">
          ${activeNote.body.trim().split(/\s+/).filter(Boolean).length} words · Updated ${escapeHtml(activeNote.updatedAt.slice(0, 16).replace('T', ' '))}
        </div>
      </div>
      ${centerHtml}
    </section>

    <!-- Right Backlinks & Unlinked Mentions Inspector -->
    <aside class="fks-inspector">
      <div>
        <div class="fks-section-title"><span>↩ Linked Backlinks</span><span class="fks-badge">${backlinks.length}</span></div>
        ${
          backlinks.length === 0
            ? `<div class="is-771ba55">No incoming <code>[[${escapeHtml(activeNote.title)}]]</code> links yet.</div>`
            : backlinks
                .map(
                  (bn) => `<div class="is-04521a2">
                    <a class="fks-wikilink" data-fks-open-note="${escapeHtml(bn.id)}">${escapeHtml(bn.title)}</a>
                    <div class="is-837e5b4">${escapeHtml(bn.folder)}</div>
                  </div>`
                )
                .join('')
        }
      </div>

      <div>
        <div class="fks-section-title"><span>↪ Outgoing Links</span><span class="fks-badge">${uniqueOutgoing.length}</span></div>
        ${
          uniqueOutgoing.length === 0
            ? `<div class="is-771ba55">Use <code>[[Note]]</code> or <code>[[@citekey]]</code> to weave slip-box links.</div>`
            : html`<div class="is-e31cba8">
                ${uniqueOutgoing
                  .map((target) => {
                    if (target.startsWith('@')) {
                      const doc = papers.resolve(activeNote, target);
                      const page = /#p=?(\d+)/i.exec(target)?.[1];
                      const reason = inNoteLibrary(activeNote, ctx.libraryId) ? 'Unresolved source' : 'Another library';
                      return doc
                        ? html`<div class="is-9bb10f9"><span>📄 ${target.startsWith('@folio://doc/') ? '@' + doc.citekey : target}</span><button class="fks-btn fks-btn-xs"
                            data-fks-open-doc="${doc.id}" data-fks-owner="${activeNote.citationLibraryId ?? ''}"
                            data-fks-doc-page="${page ?? ''}">↗ PDF</button></div>`
                        : html`<div class="is-d85a8c0">📄 ${target.startsWith('@folio://doc/') ? 'Clipped paper' : target} · ${reason}</div>`;
                    }
                    const dst = findNoteByTarget(obs.notes, target);
                    return dst
                      ? html`<a class="is-c9adc42 fks-wikilink" data-fks-open-note="${dst.id}">${dst.title}</a>`
                      : html`<div class="is-9bb10f9"><span class="is-51faa61">${target}</span><button class="fks-btn fks-btn-xs" data-fks-create-note="${target}">+ Create</button></div>`;
                  })}
              </div>`
        }
      </div>

      <div>
        <div class="fks-section-title">
          <span>${icon('search', 14)} Unlinked mentions</span>
          <span class="fks-badge fks-badge-warn">${unlinkedHits.length}</span>
        </div>
        <div class="is-e2d7b45">
          Scans all vault notes &amp; library citekeys for plain-text matches:
        </div>
        ${
          unlinkedHits.length === 0
            ? `<div class="is-d85a8c0">All detected mentions are already linked!</div>`
            : unlinkedHits
                .map(
                  (hit, idx) => `<div class="is-240bed8">
                    <div class="is-f480a3d">
                      <strong class="is-29743f6">${escapeHtml(hit.sourceNoteTitle)}</strong>
                      <button class="fks-btn fks-btn-xs fks-btn-primary" data-obs-link-hit="${idx}">[Link]</button>
                    </div>
                    <div class="is-fd64bad">Match: <code>${escapeHtml(hit.matchedTerm)}</code> → <code>${escapeHtml(hit.replacementLink)}</code></div>
                    <div class="is-dbe7c7a">${escapeHtml(hit.snippet)}</div>
                  </div>`
                )
                .join('')
        }
      </div>
    </aside>
  `;
  wireObsidianVaultControls({ activeNote, calMonth, calYear, ctx, host, obs, rerender, state, unlinkedHits });
  wireObsidianLiveEditor({ activeNote, ctx, host, obs, rerender, state });
  wireObsidianExportImport({ activeNote, ctx, host, obs, rerender });
  wireObsidianGraphControls({ ctx, host, obs, rerender, state });
  wireObsidianCanvasControls({ activeNote, ctx, host, obs, rerender, state });
}

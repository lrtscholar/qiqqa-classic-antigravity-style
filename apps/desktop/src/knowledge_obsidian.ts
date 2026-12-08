// Obsidian-style vault: editor, preview, graph and JSON Canvas views.
import {
  computeUnlinkedMentions,
  findDocByCitekeyOrId,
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
} from './knowledge_obsidian_wiring';
import { wireObsidianCanvasControls } from './knowledge_obsidian_canvas';
import { renderObsidianEmptyVault } from './knowledge_obsidian_empty';
import { saveSuiteState } from './knowledge_state';
import { html, rawHtml, setHtml } from './html_util';
import { notesReferencingBlocksOf } from './knowledge_block_refs';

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
      <div class="fks-subbar" style="background:var(--q-surface);">
        <div style="display:flex;gap:5px;align-items:center;">
          <button class="fks-btn fks-btn-xs" data-obs-mode="split">✎ Notes</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'graph' ? 'fks-btn-primary' : ''}" data-obs-mode="graph">🕸️ Force Graph</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'canvas' ? 'fks-btn-primary' : ''}" data-obs-mode="canvas">🎨 JSONCanvas</button>
        </div>
      </div>
      ${rawHtml(centerHtml)}
    </section>`);
  host.querySelectorAll<HTMLElement>('[data-obs-mode]').forEach((btn) =>
    btn.addEventListener('click', () => {
      obs.workspaceMode = btn.dataset.obsMode as typeof obs.workspaceMode;
      saveSuiteState(state);
      rerender();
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
      renderObsidianEmptyVault(host, state, ctx, rerender);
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
  const backlinks = obs.notes.filter((other) => {
    if (other.id === activeNote.id) return false;
    const matches = other.body.matchAll(/!?\[\[([^\]]+)\]\]/g);
    for (const m of matches) {
      const target = findNoteByTarget(obs.notes, m[1]);
      if (target && target.id === activeNote.id) return true;
    }
    return false;
  });

  for (const n of notesReferencingBlocksOf(activeNote, obs.notes)) {
    if (!backlinks.includes(n)) backlinks.push(n);
  }

  const outgoingMatches = Array.from(activeNote.body.matchAll(/!?\[\[([^\]]+)\]\]/g)).map(
    (m) => m[1].split('|')[0].split('#')[0].trim()
  );
  const uniqueOutgoing = Array.from(new Set(outgoingMatches));
  const unlinkedHits = computeUnlinkedMentions(activeNote, obs.notes, ctx.docs);

  const pinnedNotes = filteredNotes.filter((n) => n.pinned);

  const folderTreeHtml = obs.folders
    .map((folder) => {
      const notesInFolder = filteredNotes.filter((n) => n.folder === folder);
      return `<div class="fks-tree-folder">
        <div class="fks-tree-folder-hdr">
          <span>📁 ${escapeHtml(folder)}</span>
          <span class="fks-badge">${notesInFolder.length}</span>
        </div>
        ${notesInFolder
          .map(
            (n) => `<div class="fks-note-item ${n.id === activeNote.id ? 'is-active' : ''}" data-obs-select-note="${escapeHtml(n.id)}">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(n.title)}">${n.pinned ? '📌 ' : ''}${escapeHtml(n.title)}</span>
              <span style="font-size:max(11px, calc(10px * var(--q-fs, 1)));opacity:0.7;">${n.frontmatter.status === 'evergreen' ? '🌲' : n.frontmatter.status === 'budding' ? '🌿' : n.frontmatter.status === 'literature' ? '📖' : n.frontmatter.status === 'log' ? '🗓️' : '🌱'}</span>
            </div>`
          )
          .join('')}
      </div>`;
    })
    .join('');
  const centerHtml = renderObsidianCenterHtml({ activeNote, ctx, obs });

  host.innerHTML = `
    <!-- Left Slip-Box Explorer & Mini Calendar -->
    <aside class="fks-sidebar">
      <div style="display:flex;gap:4px;">
        <input class="fks-input" id="obs-vault-search" aria-label="Search vault" value="${escapeHtml(obs.searchQuery)}" placeholder="Search vault, #tags, @citekey…" style="flex:1;" />
        <button class="fks-btn fks-btn-xs fks-btn-primary" id="obs-new-zettel" title="New Permanent Zettel">+ Note</button>
      </div>

      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        <select class="fks-select" id="obs-template-select" style="flex:1;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
          <option value="">+ From Template…</option>
          <option value="zettel">🌱 Permanent Atomic Zettel</option>
          <option value="lit">📖 Literature Synthesis Note</option>
          <option value="moc">🗺️ Map of Content (MOC)</option>
          <option value="protocol">🧪 Empirical Protocol</option>
          <option value="daily">🗓️ Today's Lab Log</option>
        </select>
        <button class="fks-btn fks-btn-xs" id="obs-today-log-btn" title="Open Today's Daily Research Note">🗓️ Today</button>
      </div>

      ${
        ctx.docs.length > 0
          ? `<div style="display:flex;gap:4px;">
              <select class="fks-select" id="obs-lit-doc-picker" style="flex:1;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
                <option value="">Make literature note from paper…</option>
                ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">@${escapeHtml(d.citekey || d.id.slice(0, 8))} — ${escapeHtml(d.title.slice(0, 34))}</option>`).join('')}
              </select>
            </div>`
          : ''
      }

      <!-- Mini Calendar Picker -->
      <div class="fks-minical">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));font-weight:700;">
          <button class="fks-btn fks-btn-xs" id="obs-cal-prev" aria-label="Previous month" title="Previous month">‹</button>
          <span>🗓️ Lab Logs · ${calYear}-${String(calMonth + 1).padStart(2, '0')}</span>
          <button class="fks-btn fks-btn-xs" id="obs-cal-next" aria-label="Next month" title="Next month">›</button>
        </div>
        <div class="fks-minical-grid" style="color:var(--q-muted);font-weight:600;">
          <span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>
        </div>
        <div class="fks-minical-grid">${miniCalCells}</div>
      </div>

      <!-- Tag & Status Filters -->
      <div style="display:flex;gap:4px;align-items:center;">
        <select class="fks-select" id="obs-status-filter" style="flex:1;font-size:max(11px, calc(11px * var(--q-fs, 1)));">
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
          ? `<div style="display:flex;gap:3px;flex-wrap:wrap;">
              ${obs.activeTagFilter ? `<span class="fks-badge fks-badge-warn" id="obs-clear-tag" style="cursor:pointer;">Clear #${escapeHtml(obs.activeTagFilter)} ×</span>` : ''}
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
              <div class="fks-section-title"><span>📌 Pinned</span><span>${pinnedNotes.length}</span></div>
              ${pinnedNotes
                .map(
                  (n) =>
                    `<div class="fks-note-item ${n.id === activeNote.id ? 'is-active' : ''}" data-obs-select-note="${escapeHtml(n.id)}"><span title="${escapeHtml(n.title)}">📌 ${escapeHtml(n.title)}</span></div>`
                )
                .join('')}
            </div>`
          : ''
      }

      <div style="flex:1;">
        <div class="fks-section-title" style="margin-bottom:4px;"><span>Slip-Box Folders</span><span>${filteredNotes.length}</span></div>
        ${folderTreeHtml}
      </div>
    </aside>

    <!-- Main Workspace Column -->
    <section class="fks-main">
      <div class="fks-subbar" style="background:var(--q-surface);">
        <div style="display:flex;gap:5px;align-items:center;">
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'split' ? 'fks-btn-primary' : ''}" data-obs-mode="split">◫ Split Live</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'editor' ? 'fks-btn-primary' : ''}" data-obs-mode="editor">✎ Editor</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'preview' ? 'fks-btn-primary' : ''}" data-obs-mode="preview">📖 Reader View</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'graph' ? 'fks-btn-primary' : ''}" data-obs-mode="graph">🕸️ Force Graph</button>
          <button class="fks-btn fks-btn-xs ${obs.workspaceMode === 'canvas' ? 'fks-btn-primary' : ''}" data-obs-mode="canvas">🎨 JSONCanvas</button>
        </div>
        <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">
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
            ? `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:4px;">No incoming <code>[[${escapeHtml(activeNote.title)}]]</code> links yet.</div>`
            : backlinks
                .map(
                  (bn) => `<div style="margin-top:6px;padding:6px 8px;border-radius:5px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 18%,transparent);">
                    <a class="fks-wikilink" data-fks-open-note="${escapeHtml(bn.id)}">${escapeHtml(bn.title)}</a>
                    <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);margin-top:2px;">${escapeHtml(bn.folder)}</div>
                  </div>`
                )
                .join('')
        }
      </div>

      <div>
        <div class="fks-section-title"><span>↪ Outgoing Links</span><span class="fks-badge">${uniqueOutgoing.length}</span></div>
        ${
          uniqueOutgoing.length === 0
            ? `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:4px;">Use <code>[[Note]]</code> or <code>[[@citekey]]</code> to weave slip-box links.</div>`
            : `<div style="display:flex;flex-direction:column;gap:4px;margin-top:5px;">
                ${uniqueOutgoing
                  .map((target) => {
                    if (target.startsWith('@')) {
                      const doc = findDocByCitekeyOrId(ctx.docs, target);
                      return doc
                        ? `<div style="display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><span>📄 ${escapeHtml(target)}</span><button class="fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(doc.id)}">↗ PDF</button></div>`
                        : `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">📄 ${escapeHtml(target)}</div>`;
                    }
                    const dst = findNoteByTarget(obs.notes, target);
                    return dst
                      ? `<a class="fks-wikilink" data-fks-open-note="${escapeHtml(dst.id)}" style="align-self:flex-start;">${escapeHtml(dst.title)}</a>`
                      : `<div style="display:flex;justify-content:space-between;align-items:center;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));"><span style="opacity:0.8;">${escapeHtml(target)}</span><button class="fks-btn fks-btn-xs" data-fks-create-note="${escapeHtml(target)}">+ Create</button></div>`;
                  })
                  .join('')}
              </div>`
        }
      </div>

      <div>
        <div class="fks-section-title">
          <span>🔍 Unlinked Mentions</span>
          <span class="fks-badge fks-badge-warn">${unlinkedHits.length}</span>
        </div>
        <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);margin:3px 0 6px;">
          Scans all vault notes &amp; library citekeys for plain-text matches:
        </div>
        ${
          unlinkedHits.length === 0
            ? `<div style="font-size:max(11px, calc(11.5px * var(--q-fs, 1)));color:var(--q-muted);">All detected mentions are already linked!</div>`
            : unlinkedHits
                .map(
                  (hit, idx) => `<div style="margin-bottom:6px;padding:6px 8px;border-radius:5px;background:var(--q-surface);border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                      <strong style="font-size:max(11px, calc(11px * var(--q-fs, 1)));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(hit.sourceNoteTitle)}</strong>
                      <button class="fks-btn fks-btn-xs fks-btn-primary" data-obs-link-hit="${idx}">[Link]</button>
                    </div>
                    <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);margin-top:3px;">Match: <code>${escapeHtml(hit.matchedTerm)}</code> → <code>${escapeHtml(hit.replacementLink)}</code></div>
                    <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));opacity:0.82;margin-top:2px;">${escapeHtml(hit.snippet)}</div>
                  </div>`
                )
                .join('')
        }
      </div>
    </aside>
  `;
  wireObsidianVaultControls({ activeNote, calMonth, calYear, ctx, host, obs, rerender, state, unlinkedHits });
  wireObsidianLiveEditor({ activeNote, ctx, host, obs, rerender, state });
  wireObsidianExportImport({ activeNote, ctx, host, obs, rerender, state });
  wireObsidianGraphControls({ ctx, host, obs, rerender, state });
  wireObsidianCanvasControls({ activeNote, ctx, host, obs, rerender, state });
}

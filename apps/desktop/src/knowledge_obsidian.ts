// Obsidian-style vault: editor, preview, graph and JSON Canvas views.
import {
  applyRawYamlFrontmatterToNote,
  buildObsidianNoteFromTemplate,
  buildVaultGraphModel,
  computeUnlinkedMentions,
  findDocByCitekeyOrId,
  findNoteByTarget,
  linkUnlinkedMentionInNote,
  renderObsidianMarkdownToHtml,
  serializeNoteToMarkdownWithYaml,
} from './knowledge_markdown';
import { appendQuickCaptureToVault, createOrUpdateLiteratureNoteForDoc } from './knowledge_actions';
import { saveSuiteState } from './knowledge_state';
import type {
  JsonCanvasBoard,
  JsonCanvasEdge,
  JsonCanvasNode,
  KnowledgeSuiteCtx,
  ObsidianWorkspaceMode,
  PersistedKnowledgeSuitesState,
  ZettelStatus,
} from './knowledge_types';
import { currentMonthIso, escapeHtml, todayIsoDate, triggerTextDownload, uid } from './knowledge_util';

// --- Obsidian Sub-Suite UI Renderer ---

export function renderObsidianSubSuite(
  host: HTMLElement,
  state: PersistedKnowledgeSuitesState,
  ctx: KnowledgeSuiteCtx,
  rerender: () => void
): void {
  const obs = state.obsidian;
  let activeNote = obs.notes.find((n) => n.id === obs.activeNoteId) ?? obs.notes[0];
  if (!activeNote) {
    activeNote = buildObsidianNoteFromTemplate('zettel', ctx.docs);
    obs.notes.push(activeNote);
    obs.activeNoteId = activeNote.id;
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

  // Render workspace center according to obs.workspaceMode
  let centerHtml = '';
  if (obs.workspaceMode === 'graph') {
    const graphModel = buildVaultGraphModel(obs, ctx.docs);
    const nodeIndex = new Map(graphModel.nodes.map((n) => [n.id, n]));
    const svgEdges = graphModel.edges
      .map((e) => {
        const u = nodeIndex.get(e.source);
        const v = nodeIndex.get(e.target);
        if (!u || !v) return '';
        const stroke =
          e.kind === 'cite' ? '#0d9488' : e.kind === 'tag' ? 'var(--q-muted,#64748b)' : 'var(--q-link,#2c4f9e)';
        const dash = e.kind === 'tag' ? 'stroke-dasharray="3,3"' : '';
        return `<line x1="${u.x.toFixed(1)}" y1="${u.y.toFixed(1)}" x2="${v.x.toFixed(1)}" y2="${v.y.toFixed(1)}" stroke="${stroke}" stroke-opacity="0.45" stroke-width="1.5" ${dash} />`;
      })
      .join('');

    const svgNodes = graphModel.nodes
      .map((n) => {
        const fill =
          n.kind === 'paper'
            ? '#0d9488'
            : n.kind === 'tag'
              ? '#d97706'
              : n.isOrphan
                ? '#dc2626'
                : n.isActive
                  ? 'var(--q-link,#2c4f9e)'
                  : '#4f46e5';
        const r = n.isActive ? 11 : n.kind === 'tag' ? 6.5 : Math.min(12, 7 + n.degree * 0.6);
        return `<g class="fks-graph-node" data-gnode-id="${escapeHtml(n.id)}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})" style="cursor:pointer;">
          <circle r="${r}" fill="${fill}" stroke="var(--q-surface,#fff)" stroke-width="2" />
          <text y="${r + 12}" text-anchor="middle" fill="var(--q-text,#2a2420)" font-size="10.5" font-weight="${n.isActive ? '700' : '500'}">${escapeHtml(n.label)}</text>
        </g>`;
      })
      .join('');

    centerHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;">
      <div class="fks-subbar">
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <strong>🕸️ Knowledge Force Graph</strong>
          <select class="fks-select" id="obs-graph-hops">
            <option value="all" ${obs.graphHops === 'all' ? 'selected' : ''}>Global Vault Graph</option>
            <option value="1" ${obs.graphHops === '1' ? 'selected' : ''}>Local 1-Hop Neighborhood</option>
            <option value="2" ${obs.graphHops === '2' ? 'selected' : ''}>Local 2-Hop Neighborhood</option>
          </select>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="obs-graph-papers" ${obs.graphShowPapers ? 'checked' : ''} /> @Papers
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="obs-graph-tags" ${obs.graphShowTags ? 'checked' : ''} /> #Tags
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">
            <input type="checkbox" id="obs-graph-orphans" ${obs.graphOrphansOnly ? 'checked' : ''} /> Orphans Only
          </label>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          <span class="fks-badge">${graphModel.nodes.length} nodes · ${graphModel.edges.length} edges</span>
          <button class="fks-btn fks-btn-xs" id="obs-graph-relayout">↻ Re-Layout</button>
        </div>
      </div>
      <div style="flex:1;overflow:hidden;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--q-verylight,#fbf8f1) 45%,var(--q-surface));position:relative;">
        <svg id="obs-force-svg" viewBox="0 0 820 500" style="width:100%;height:100%;max-height:100%;user-select:none;">
          ${svgEdges}
          ${svgNodes}
        </svg>
        <div style="position:absolute;left:12px;bottom:10px;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);background:var(--q-surface);padding:4px 8px;border-radius:5px;border:1px solid color-mix(in srgb,var(--q-veryverydark) 20%,transparent);">
          Drag any node to pin position · Double-click Note/@Paper/#Tag to jump · Red = Orphan Zettel
        </div>
      </div>
    </div>`;
  } else if (obs.workspaceMode === 'canvas') {
    const activeBoard =
      obs.canvases.find((c) => c.id === obs.activeCanvasId) ?? obs.canvases[0];
    const nodeById = new Map(activeBoard.nodes.map((n) => [n.id, n]));
    const paletteHex: Record<string, string> = {
      '1': '#ef4444',
      '2': '#f59e0b',
      '3': '#10b981',
      '4': '#3b82f6',
      '5': '#6366f1',
      '6': '#0d9488',
    };

    const edgesSvg = activeBoard.edges
      .map((edge) => {
        const a = nodeById.get(edge.fromNode);
        const b = nodeById.get(edge.toNode);
        if (!a || !b) return '';
        const x1 = a.x + a.width / 2;
        const y1 = a.y + a.height / 2;
        const x2 = b.x + b.width / 2;
        const y2 = b.y + b.height / 2;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        return `<g data-canvas-edge="${escapeHtml(edge.id)}" style="cursor:pointer;">
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--q-link,#2c4f9e)" stroke-width="2.2" marker-end="url(#fks-arrow)" />
          <rect x="${mx - 48}" y="${my - 10}" width="96" height="20" rx="4" fill="var(--q-surface,#fff)" stroke="var(--q-link,#2c4f9e)" stroke-width="1" />
          <text x="${mx}" y="${my + 4}" text-anchor="middle" font-size="10.5" fill="var(--q-text,#2a2420)">${escapeHtml(edge.label || 'relates')}</text>
        </g>`;
      })
      .join('');

    const cardsHtml = activeBoard.nodes
      .map((cn) => {
        const accent = paletteHex[cn.color || '4'] || cn.color || 'var(--q-link)';
        if (cn.type === 'group') {
          return `<div class="fks-cnode is-group" data-cnode-id="${escapeHtml(cn.id)}" style="left:${cn.x}px;top:${cn.y}px;width:${cn.width}px;height:${cn.height}px;border-color:${accent};">
            <div class="fks-cnode-hdr" data-cnode-drag="${escapeHtml(cn.id)}" style="background:color-mix(in srgb,${accent} 18%,var(--q-surface));">
              <span>🗂️ ${escapeHtml(cn.label || 'Group Frame')}</span>
              <button class="fks-btn fks-btn-xs" data-cnode-del="${escapeHtml(cn.id)}" title="Delete Group">×</button>
            </div>
            <div class="fks-cnode-resize" data-cnode-resize="${escapeHtml(cn.id)}"></div>
          </div>`;
        }

        let hdrTitle = 'Sticky Card';
        let innerContent = '';
        if (cn.type === 'file') {
          const linkedNote =
            obs.notes.find((n) => n.id === cn.noteId) ??
            findNoteByTarget(obs.notes, cn.file || '');
          hdrTitle = `📄 ${linkedNote ? linkedNote.title : cn.file || 'Vault Note'}`;
          innerContent = linkedNote
            ? `<div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));opacity:0.9;">${escapeHtml(linkedNote.body.slice(0, 170))}…</div>
               <button class="fks-btn fks-btn-xs" style="margin-top:5px;" data-fks-open-note="${escapeHtml(linkedNote.id)}">Open Zettel ↗</button>`
            : `<div>Note reference</div>`;
        } else if (cn.type === 'link') {
          const linkedDoc = ctx.docs.find((d) => d.id === cn.docId);
          hdrTitle = `📚 @${linkedDoc?.citekey || 'Paper'}`;
          innerContent = linkedDoc
            ? `<div style="font-weight:600;">${escapeHtml(linkedDoc.title)}</div>
               <div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(linkedDoc.authors_display)} (${linkedDoc.year ?? 'n.d.'})</div>
               <button class="fks-btn fks-btn-xs" style="margin-top:5px;" data-fks-open-doc="${escapeHtml(linkedDoc.id)}">↗ Open PDF</button>`
            : `<div>${escapeHtml(cn.url || 'Paper Card')}</div>`;
        } else {
          hdrTitle = '🟨 Sticky Synthesis';
          innerContent = `<textarea class="fks-textarea" data-cnode-text="${escapeHtml(cn.id)}" style="width:100%;height:calc(100% - 6px);border:none;background:transparent;resize:none;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));box-sizing:border-box;">${escapeHtml(cn.text || '')}</textarea>`;
        }

        return `<div class="fks-cnode" data-cnode-id="${escapeHtml(cn.id)}" style="left:${cn.x}px;top:${cn.y}px;width:${cn.width}px;height:${cn.height}px;border-top:3px solid ${accent};">
          <div class="fks-cnode-hdr" data-cnode-drag="${escapeHtml(cn.id)}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(hdrTitle)}</span>
            <span style="display:inline-flex;gap:2px;">
              <button class="fks-btn fks-btn-xs" data-cnode-color="${escapeHtml(cn.id)}" title="Cycle Card Color">🎨</button>
              <button class="fks-btn fks-btn-xs" data-cnode-connect="${escapeHtml(cn.id)}" title="Draw Labeled Arrow From This Card">→</button>
              <button class="fks-btn fks-btn-xs" data-cnode-del="${escapeHtml(cn.id)}" title="Remove Card">×</button>
            </span>
          </div>
          <div class="fks-cnode-body">${innerContent}</div>
          <div class="fks-cnode-resize" data-cnode-resize="${escapeHtml(cn.id)}"></div>
        </div>`;
      })
      .join('');

    centerHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;">
      <div class="fks-subbar">
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <strong>🎨 JSONCanvas 1.0</strong>
          <select class="fks-select" id="obs-canvas-select">
            ${obs.canvases.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === activeBoard.id ? 'selected' : ''}>${escapeHtml(c.title)}</option>`).join('')}
          </select>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-new-board">+ Board</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-sticky">+ Sticky</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-note">+ Active Note</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-paper">+ @Paper</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-group">+ Group Frame</button>
        </div>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs" id="obs-canvas-zoom-out">−</button>
          <span class="fks-badge">${Math.round(obs.canvasZoom * 100)}%</span>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-zoom-in">+</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-reset-view">Reset View</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-export">⬇ Export .canvas</button>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-import">⬆ Import .canvas</button>
        </div>
      </div>
      <div class="fks-canvas-viewport" id="obs-canvas-viewport">
        <div class="fks-canvas-stage" id="obs-canvas-stage" style="transform:translate(${obs.canvasPanX}px, ${obs.canvasPanY}px) scale(${obs.canvasZoom});">
          <svg width="2600" height="1800" style="position:absolute;left:0;top:0;z-index:2;pointer-events:visiblePainted;">
            <defs>
              <marker id="fks-arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto">
                <polygon points="0 0, 10 4, 0 8" fill="var(--q-link,#2c4f9e)" />
              </marker>
            </defs>
            ${edgesSvg}
          </svg>
          ${cardsHtml}
        </div>
        <div id="obs-canvas-connect-banner" style="display:none;position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:20;background:var(--q-link);color:var(--q-on-link,#fff);padding:5px 12px;border-radius:999px;font-size:12px;font-weight:600;">
          Click any target card header to complete labeled arrow (Esc to cancel)
        </div>
      </div>
    </div>`;
  } else {
    // Split / Editor / Preview Workspace
    const matchedDoc =
      (activeNote.frontmatter.docId
        ? ctx.docs.find((d) => d.id === activeNote.frontmatter.docId)
        : undefined) ??
      (activeNote.frontmatter.citekey
        ? findDocByCitekeyOrId(ctx.docs, activeNote.frontmatter.citekey)
        : undefined);

    const previewHtml = renderObsidianMarkdownToHtml(activeNote.body, obs.notes, ctx.docs, 0);
    const editorValue = obs.showRawYaml
      ? serializeNoteToMarkdownWithYaml(activeNote)
      : activeNote.body;

    centerHtml = `<div style="display:flex;flex-direction:column;flex:1;min-height:0;">
      <!-- Frontmatter Property Bar -->
      <div class="fks-fm-box">
        <input class="fks-input" id="obs-note-title" value="${escapeHtml(activeNote.title)}" style="font-weight:700;min-width:220px;flex:1;" title="Note Title" />
        <select class="fks-select" id="obs-note-folder" title="Slip-Box Folder">
          ${obs.folders.map((f) => `<option value="${escapeHtml(f)}" ${f === activeNote.folder ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
        </select>
        <select class="fks-select" id="obs-note-status" title="Zettel Maturity Status">
          <option value="seedling" ${activeNote.frontmatter.status === 'seedling' ? 'selected' : ''}>🌱 Seedling</option>
          <option value="budding" ${activeNote.frontmatter.status === 'budding' ? 'selected' : ''}>🌿 Budding</option>
          <option value="evergreen" ${activeNote.frontmatter.status === 'evergreen' ? 'selected' : ''}>🌲 Evergreen</option>
          <option value="literature" ${activeNote.frontmatter.status === 'literature' ? 'selected' : ''}>📖 Literature</option>
          <option value="log" ${activeNote.frontmatter.status === 'log' ? 'selected' : ''}>🗓️ Lab Log</option>
        </select>
        <button class="fks-btn fks-btn-xs" id="obs-note-pin" title="Pin / Unpin Note">${activeNote.pinned ? '📌 Pinned' : '📍 Pin'}</button>
        <button class="fks-btn fks-btn-xs" id="obs-toggle-yaml" title="Toggle Raw YAML Frontmatter">${obs.showRawYaml ? 'Structured Props' : 'YAML ---'}</button>
        <button class="fks-btn fks-btn-xs" id="obs-delete-note" title="Delete Active Note">🗑️</button>
      </div>
      <div class="fks-fm-box" style="padding-top:5px;padding-bottom:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
        <span style="color:var(--q-muted);font-weight:600;">Tags:</span>
        ${activeNote.frontmatter.tags
          .map(
            (t) =>
              `<span class="fks-badge">#${escapeHtml(t)} <span data-obs-rm-tag="${escapeHtml(t)}" style="cursor:pointer;margin-left:4px;">×</span></span>`
          )
          .join('')}
        <input class="fks-input" id="obs-add-tag-input" aria-label="Add tag" placeholder="+ tag ⏎" style="width:82px;padding:2px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
        <span style="color:var(--q-muted);font-weight:600;margin-left:6px;">Aliases:</span>
        <input class="fks-input" id="obs-aliases-input" aria-label="Aliases" value="${escapeHtml(activeNote.frontmatter.aliases.join(', '))}" placeholder="comma-separated" style="width:130px;padding:2px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
        <span style="color:var(--q-muted);font-weight:600;margin-left:6px;">Citekey:</span>
        <input class="fks-input" id="obs-citekey-input" aria-label="Citekey" value="${escapeHtml(activeNote.frontmatter.citekey)}" placeholder="@citekey" style="width:105px;padding:2px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
        ${matchedDoc ? `<button class="fks-btn fks-btn-xs fks-btn-primary" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ PDF</button>` : activeNote.frontmatter.citekey.trim() ? `<span class="fks-citekey-missing" role="status">⚠ @${escapeHtml(activeNote.frontmatter.citekey.trim())} is not in your library</span>` : ''}
      </div>

      <!-- Formatting & Slash Toolbar -->
      <div class="fks-subbar" style="padding:4px 10px;">
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs" data-obs-fmt="bold" title="Bold"><b>B</b></button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="italic" title="Italic"><i>I</i></button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="highlight" title="Highlight ==text==">==Hi==</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="wikilink" title="Insert [[WikiLink]]">[[Link]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="cite" title="Insert [[@citekey]]">[[@Cite]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="transclude" title="Transclude ![[Note]]">![[Embed]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="callout-claim" title="Insert Claim Callout">[!claim]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="callout-evidence" title="Insert Evidence Callout">[!evidence]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="math" title="Insert KaTeX Block">$$∑</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="dataview" title="Insert Live Dataview Query">📊 Dataview</button>
          <button class="fks-btn fks-btn-xs" id="obs-slash-btn" title="Open / Slash Command Menu">/ Slash</button>
        </div>
        <div style="display:flex;gap:4px;align-items:center;">
          <button class="fks-btn fks-btn-xs" id="obs-export-md">⬇ .md</button>
          <button class="fks-btn fks-btn-xs" id="obs-export-bundle">⬇ Vault Bundle</button>
          <button class="fks-btn fks-btn-xs" id="obs-import-bundle">⬆ Import .md</button>
        </div>
      </div>

      <!-- Split Panes -->
      <div class="fks-split-panes">
        ${
          obs.workspaceMode !== 'preview'
            ? `<div class="fks-editor-col">
                <div id="obs-editor-popover" class="fks-popover" style="display:none;"></div>
                <textarea class="fks-editor-textarea" id="obs-md-textarea" aria-label="Note text (Markdown)" spellcheck="false" placeholder="Write Markdown, type '/' for commands or '[[' to autocomplete notes & @papers...">${escapeHtml(editorValue)}</textarea>
              </div>`
            : ''
        }
        ${
          obs.workspaceMode !== 'editor'
            ? `<div class="fks-preview-col" id="obs-live-preview">${previewHtml}</div>`
            : ''
        }
      </div>
    </div>`;
  }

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
          <button class="fks-btn fks-btn-xs" id="obs-cal-prev">‹</button>
          <span>🗓️ Lab Logs · ${calYear}-${String(calMonth + 1).padStart(2, '0')}</span>
          <button class="fks-btn fks-btn-xs" id="obs-cal-next">›</button>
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

  // --- Wire Obsidian Event Listeners ---

  const openOrCreateDailyLog = (isoDate: string) => {
    let logNote = obs.notes.find(
      (n) => n.id === `note-daily-${isoDate}` || n.title === `Lab Log ${isoDate}`
    );
    if (!logNote) {
      logNote = buildObsidianNoteFromTemplate('daily', ctx.docs, isoDate);
      obs.notes.unshift(logNote);
      ctx.onToast(`Created Daily Lab Log for ${isoDate}`);
    }
    obs.activeNoteId = logNote.id;
    if (obs.workspaceMode === 'graph' || obs.workspaceMode === 'canvas') {
      obs.workspaceMode = 'split';
    }
    saveSuiteState(state);
    rerender();
  };

  // Search input (preserve focus)
  const searchEl = host.querySelector<HTMLInputElement>('#obs-vault-search');
  searchEl?.addEventListener('input', () => {
    obs.searchQuery = searchEl.value;
    saveSuiteState(state);
    const pos = searchEl.selectionStart ?? searchEl.value.length;
    rerender();
    const nextSearch = host.querySelector<HTMLInputElement>('#obs-vault-search');
    if (nextSearch) {
      nextSearch.focus();
      nextSearch.setSelectionRange(pos, pos);
    }
  });

  host.querySelector('#obs-new-zettel')?.addEventListener('click', () => {
    const n = buildObsidianNoteFromTemplate('zettel', ctx.docs);
    obs.notes.unshift(n);
    obs.activeNoteId = n.id;
    obs.workspaceMode = 'split';
    saveSuiteState(state);
    rerender();
  });

  const tplSelect = host.querySelector<HTMLSelectElement>('#obs-template-select');
  tplSelect?.addEventListener('change', () => {
    const val = tplSelect.value as 'zettel' | 'lit' | 'moc' | 'protocol' | 'daily' | '';
    if (!val) return;
    if (val === 'daily') {
      openOrCreateDailyLog(todayIsoDate());
      return;
    }
    const created = buildObsidianNoteFromTemplate(val, ctx.docs);
    obs.notes.unshift(created);
    obs.activeNoteId = created.id;
    obs.workspaceMode = 'split';
    saveSuiteState(state);
    ctx.onToast(`Created "${created.title}"`);
    rerender();
  });

  host.querySelector('#obs-today-log-btn')?.addEventListener('click', () => {
    openOrCreateDailyLog(todayIsoDate());
  });

  const litDocPicker = host.querySelector<HTMLSelectElement>('#obs-lit-doc-picker');
  litDocPicker?.addEventListener('change', () => {
    const doc = ctx.docs.find((d) => d.id === litDocPicker.value);
    if (!doc) return;
    const hls = ctx.getDocHighlights ? ctx.getDocHighlights(doc.id) : undefined;
    const res = createOrUpdateLiteratureNoteForDoc(doc, hls);
    ctx.onToast(`Synced Literature Note: ${res.title}`);
  });

  // Mini-calendar controls
  host.querySelector('#obs-cal-prev')?.addEventListener('click', () => {
    const d = new Date(calYear, calMonth - 1, 1);
    obs.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelector('#obs-cal-next')?.addEventListener('click', () => {
    const d = new Date(calYear, calMonth + 1, 1);
    obs.calendarMonthIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    saveSuiteState(state);
    rerender();
  });
  host.querySelectorAll<HTMLElement>('[data-obs-cal-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const iso = btn.dataset.obsCalDay;
      if (iso) openOrCreateDailyLog(iso);
    });
  });

  // Folder & Tag filters
  const statusFilterEl = host.querySelector<HTMLSelectElement>('#obs-status-filter');
  statusFilterEl?.addEventListener('change', () => {
    obs.activeStatusFilter = statusFilterEl.value;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-new-folder')?.addEventListener('click', () => {
    const folderName = window.prompt('New Vault Folder Name (e.g. "50 Referee Rebuttals"):', '50 Empirical Memos');
    if (folderName && folderName.trim()) {
      const clean = folderName.trim();
      if (!obs.folders.includes(clean)) {
        obs.folders.push(clean);
        saveSuiteState(state);
        ctx.onToast(`Added folder "${clean}"`);
        rerender();
      }
    }
  });

  host.querySelector('#obs-clear-tag')?.addEventListener('click', () => {
    obs.activeTagFilter = '';
    saveSuiteState(state);
    rerender();
  });

  host.querySelectorAll<HTMLElement>('[data-fks-tag-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const tag = chip.dataset.fksTagChip || '';
      obs.activeTagFilter = obs.activeTagFilter === tag ? '' : tag;
      saveSuiteState(state);
      rerender();
    });
  });

  // Select note from tree
  host.querySelectorAll<HTMLElement>('[data-obs-select-note]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.obsSelectNote;
      if (id) {
        obs.activeNoteId = id;
        if (obs.workspaceMode === 'canvas') obs.workspaceMode = 'split';
        saveSuiteState(state);
        rerender();
      }
    });
  });

  // Workspace mode buttons
  host.querySelectorAll<HTMLElement>('[data-obs-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.obsMode as ObsidianWorkspaceMode;
      obs.workspaceMode = mode;
      saveSuiteState(state);
      rerender();
    });
  });

  // Delegated clicks for [[WikiLinks]], Ghost Note creation, @Paper opening, +Anki promotion
  host.querySelectorAll<HTMLElement>('[data-fks-open-note]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      const targetId = el.dataset.fksOpenNote;
      if (targetId) {
        obs.activeNoteId = targetId;
        if (obs.workspaceMode === 'graph' || obs.workspaceMode === 'canvas') {
          obs.workspaceMode = 'split';
        }
        saveSuiteState(state);
        rerender();
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-create-note]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      const newTitle = (el.dataset.fksCreateNote || '').trim();
      if (!newTitle) return;
      const created = buildObsidianNoteFromTemplate('zettel', ctx.docs);
      created.title = newTitle;
      created.body = `# ${newTitle}\n\nLinked from [[${activeNote.title}]].\n`;
      obs.notes.unshift(created);
      obs.activeNoteId = created.id;
      saveSuiteState(state);
      ctx.onToast(`Created linked note "${newTitle}"`);
      rerender();
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-open-doc]').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.preventDefault();
      const docId = el.dataset.fksOpenDoc;
      const pageAttr = el.dataset.fksDocPage;
      if (docId) {
        ctx.onOpenDoc(docId, pageAttr ? parseInt(pageAttr, 10) : undefined);
      }
    });
  });

  host.querySelectorAll<HTMLElement>('[data-fks-promote-anki]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const raw = btn.dataset.fksPromoteAnki || '';
      if (raw) {
        appendQuickCaptureToVault(raw, 'anki_card');
        ctx.onToast('Promoted Callout claim into FSRS-6 Anki Studio.');
      }
    });
  });

  // 1-Click [Link] on Unlinked Mentions
  host.querySelectorAll<HTMLElement>('[data-obs-link-hit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.obsLinkHit || '-1', 10);
      const hit = unlinkedHits[idx];
      if (!hit) return;
      const targetNote = obs.notes.find((n) => n.id === hit.sourceNoteId);
      if (targetNote && linkUnlinkedMentionInNote(targetNote, hit.matchedTerm, hit.replacementLink)) {
        saveSuiteState(state);
        ctx.onToast(`Linked "${hit.matchedTerm}" → ${hit.replacementLink}`);
        rerender();
      }
    });
  });

  // Frontmatter & Live Editor bindings
  const titleInput = host.querySelector<HTMLInputElement>('#obs-note-title');
  titleInput?.addEventListener('change', () => {
    if (titleInput.value.trim()) {
      activeNote.title = titleInput.value.trim();
      activeNote.updatedAt = new Date().toISOString();
      saveSuiteState(state);
      rerender();
    }
  });

  const folderSelect = host.querySelector<HTMLSelectElement>('#obs-note-folder');
  folderSelect?.addEventListener('change', () => {
    activeNote.folder = folderSelect.value;
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);
    rerender();
  });

  const statusSelect = host.querySelector<HTMLSelectElement>('#obs-note-status');
  statusSelect?.addEventListener('change', () => {
    activeNote.frontmatter.status = statusSelect.value as ZettelStatus;
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-note-pin')?.addEventListener('click', () => {
    activeNote.pinned = !activeNote.pinned;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-toggle-yaml')?.addEventListener('click', () => {
    obs.showRawYaml = !obs.showRawYaml;
    saveSuiteState(state);
    rerender();
  });

  host.querySelector('#obs-delete-note')?.addEventListener('click', () => {
    if (obs.notes.length <= 1) {
      ctx.onToast('Vault must retain at least one note.');
      return;
    }
    obs.notes = obs.notes.filter((n) => n.id !== activeNote.id);
    obs.activeNoteId = obs.notes[0].id;
    saveSuiteState(state);
    ctx.onToast(`Deleted "${activeNote.title}"`);
    rerender();
  });

  const addTagInput = host.querySelector<HTMLInputElement>('#obs-add-tag-input');
  addTagInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && addTagInput.value.trim()) {
      ev.preventDefault();
      const clean = addTagInput.value.trim().replace(/^#/, '');
      if (clean && !activeNote.frontmatter.tags.includes(clean)) {
        activeNote.frontmatter.tags.push(clean);
        activeNote.updatedAt = new Date().toISOString();
        saveSuiteState(state);
        rerender();
      }
    }
  });

  host.querySelectorAll<HTMLElement>('[data-obs-rm-tag]').forEach((el) => {
    el.addEventListener('click', () => {
      const rm = el.dataset.obsRmTag;
      activeNote.frontmatter.tags = activeNote.frontmatter.tags.filter((t) => t !== rm);
      saveSuiteState(state);
      rerender();
    });
  });

  const aliasesInput = host.querySelector<HTMLInputElement>('#obs-aliases-input');
  aliasesInput?.addEventListener('change', () => {
    activeNote.frontmatter.aliases = aliasesInput.value
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    saveSuiteState(state);
    rerender();
  });

  const citekeyInput = host.querySelector<HTMLInputElement>('#obs-citekey-input');
  citekeyInput?.addEventListener('change', () => {
    activeNote.frontmatter.citekey = citekeyInput.value.trim().replace(/^@/, '');
    saveSuiteState(state);
    rerender();
  });

  // Live Editor + Slash Commands + [[WikiLink]] / [[@citekey]] Autocomplete
  const mdTextarea = host.querySelector<HTMLTextAreaElement>('#obs-md-textarea');
  const popoverEl = host.querySelector<HTMLElement>('#obs-editor-popover');
  const previewContainer = host.querySelector<HTMLElement>('#obs-live-preview');

  const wirePreviewCheckboxes = () => {
    if (!previewContainer) return;
    previewContainer.querySelectorAll<HTMLInputElement>('[data-fks-md-line]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const lineIdx = parseInt(chk.dataset.fksMdLine || '-1', 10);
        const lines = activeNote.body.split(/\r?\n/);
        if (lineIdx >= 0 && lineIdx < lines.length) {
          lines[lineIdx] = chk.checked
            ? lines[lineIdx].replace(/\[\s\]/, '[x]')
            : lines[lineIdx].replace(/\[[xX]\]/, '[ ]');
          activeNote.body = lines.join('\n');
          activeNote.updatedAt = new Date().toISOString();
          saveSuiteState(state);
          rerender();
        }
      });
    });
  };
  wirePreviewCheckboxes();

  const insertSnippetAtCursor = (snippet: string, replaceBackChars = 0) => {
    if (!mdTextarea) return;
    const start = Math.max(0, mdTextarea.selectionStart - replaceBackChars);
    const end = mdTextarea.selectionEnd;
    const val = mdTextarea.value;
    mdTextarea.value = val.slice(0, start) + snippet + val.slice(end);
    if (obs.showRawYaml) {
      applyRawYamlFrontmatterToNote(activeNote, mdTextarea.value);
    } else {
      activeNote.body = mdTextarea.value;
    }
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);
    if (popoverEl) popoverEl.style.display = 'none';
    rerender();
  };

  const showSlashCommandPopover = (replaceSlashChar: boolean) => {
    if (!popoverEl) return;
    const commands: { label: string; desc: string; snippet: string }[] = [
      {
        label: '/callout — Scholarly Claim Callout',
        desc: 'Insert > [!claim] block',
        snippet: `> [!claim] Core Proposition\n> State the falsifiable claim and supporting mechanism.\n`,
      },
      {
        label: '/dataview — Live Vault Dataview TABLE',
        desc: 'Query notes by folder, status & tags',
        snippet: '```dataview\nTABLE folder AS "Folder", status AS "Status", citekey AS "Citekey"\nFROM ""\nSORT updatedAt DESC\nLIMIT 10\n```\n',
      },
      {
        label: '/dataview-papers — Query Library @Papers',
        desc: 'Run live Dataview over ctx.docs PDFs',
        snippet: '```dataview\nTABLE authors AS "Authors", year AS "Year", venue AS "Venue", rating AS "Rating"\nFROM @papers\nSORT year DESC\nLIMIT 8\n```\n',
      },
      {
        label: '/math — Display KaTeX Equation',
        desc: 'Insert $$...$$ equation block',
        snippet: `$$\n\\hat{\\beta}_{IV} = (Z^T X)^{-1} Z^T y\n$$\n`,
      },
      {
        label: '/cite — Cite Library @Paper',
        desc: 'Insert [[@citekey]] provenance link',
        snippet: ctx.docs[0]
          ? `[[@${ctx.docs[0].citekey || ctx.docs[0].id.slice(0, 8)}]]`
          : `[[@vaswani2017attention]]`,
      },
      {
        label: '/table — Markdown Comparison Matrix',
        desc: 'Insert 3-column academic table',
        snippet: `| Study | Identification / Model | Primary Finding |\n| --- | --- | --- |\n| Baseline | OLS / Cross-Section | Biased under confounding |\n| Proposed | Cohort-Weighted ATT | Unbiased dynamic trajectory |\n`,
      },
      {
        label: '/transclude — Block Transclusion ![[Note]]',
        desc: 'Embed another vault zettel inline',
        snippet: `![[${obs.notes.find((n) => n.id !== activeNote.id)?.title ?? activeNote.title}]]\n`,
      },
    ];

    popoverEl.innerHTML = `<div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);padding:2px 6px;">Slash Commands</div>
      ${commands
        .map(
          (c, i) => `<button class="fks-popover-item" data-slash-idx="${i}">
            <strong>${escapeHtml(c.label)}</strong>
            <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(c.desc)}</span>
          </button>`
        )
        .join('')}`;
    popoverEl.style.display = 'block';
    popoverEl.querySelectorAll<HTMLElement>('[data-slash-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.slashIdx || '0', 10);
        const cmd = commands[idx];
        if (cmd) insertSnippetAtCursor(cmd.snippet, replaceSlashChar ? 1 : 0);
      });
    });
  };

  host.querySelector('#obs-slash-btn')?.addEventListener('click', () => {
    showSlashCommandPopover(false);
  });

  // Formatting buttons
  host.querySelectorAll<HTMLElement>('[data-obs-fmt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.obsFmt;
      if (!mdTextarea) return;
      const sel = mdTextarea.value.slice(mdTextarea.selectionStart, mdTextarea.selectionEnd) || 'text';
      if (kind === 'bold') insertSnippetAtCursor(`**${sel}**`);
      else if (kind === 'italic') insertSnippetAtCursor(`*${sel}*`);
      else if (kind === 'highlight') insertSnippetAtCursor(`==${sel}==`);
      else if (kind === 'wikilink') insertSnippetAtCursor(`[[${sel === 'text' ? obs.notes[0]?.title || 'Note' : sel}]]`);
      else if (kind === 'cite') {
        const ck = ctx.docs[0]?.citekey || 'vaswani2017attention';
        insertSnippetAtCursor(`[[@${ck}]]`);
      } else if (kind === 'transclude') {
        const other = obs.notes.find((n) => n.id !== activeNote.id) ?? activeNote;
        insertSnippetAtCursor(`\n![[${other.title}]]\n`);
      } else if (kind === 'callout-claim') {
        insertSnippetAtCursor(`\n> [!claim] Key Claim\n> ${sel}\n`);
      } else if (kind === 'callout-evidence') {
        insertSnippetAtCursor(`\n> [!evidence] Empirical Evidence\n> ${sel}\n`);
      } else if (kind === 'math') {
        insertSnippetAtCursor(`\n$$\n\\sum_{i=1}^{n} w_i (Y_i - \\hat{\\mu}(X_i)) = 0\n$$\n`);
      } else if (kind === 'dataview') {
        insertSnippetAtCursor(
          '\n```dataview\nTABLE status, folder, citekey\nFROM ""\nSORT updatedAt DESC\nLIMIT 8\n```\n'
        );
      }
    });
  });

  mdTextarea?.addEventListener('input', () => {
    if (obs.showRawYaml) {
      applyRawYamlFrontmatterToNote(activeNote, mdTextarea.value);
    } else {
      activeNote.body = mdTextarea.value;
    }
    activeNote.updatedAt = new Date().toISOString();
    saveSuiteState(state);

    // Live-update preview without losing textarea cursor!
    if (previewContainer) {
      previewContainer.innerHTML = renderObsidianMarkdownToHtml(
        activeNote.body,
        obs.notes,
        ctx.docs,
        0
      );
      wirePreviewCheckboxes();
    }

    // Check for `[[` WikiLink / @Citekey autocomplete or `/` slash command trigger
    const cursor = mdTextarea.selectionStart;
    const before = mdTextarea.value.slice(0, cursor);
    const wikiTrigger = /\[\[([^\][\n]{0,36})$/.exec(before);
    if (wikiTrigger && popoverEl) {
      const query = wikiTrigger[1].toLowerCase();
      const replaceLen = wikiTrigger[0].length;
      const candidates: { display: string; sub: string; insert: string }[] = [];

      if (!query.startsWith('@')) {
        for (const n of obs.notes) {
          if (!query || n.title.toLowerCase().includes(query) || n.frontmatter.aliases.some((a) => a.toLowerCase().includes(query))) {
            candidates.push({
              display: `📄 ${n.title}`,
              sub: n.folder,
              insert: `[[${n.title}]]`,
            });
          }
        }
      }
      const cleanQ = query.replace(/^@/, '');
      for (const d of ctx.docs) {
        const ck = d.citekey || d.id.slice(0, 8);
        if (!cleanQ || ck.toLowerCase().includes(cleanQ) || d.title.toLowerCase().includes(cleanQ)) {
          candidates.push({
            display: `📚 @${ck}`,
            sub: `${d.title} (${d.year ?? 'n.d.'})`,
            insert: `[[@${ck}]]`,
          });
        }
      }

      if (candidates.length > 0) {
        popoverEl.innerHTML = `<div style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));font-weight:700;color:var(--q-muted);padding:2px 6px;">Link Note or @Paper</div>
          ${candidates
            .slice(0, 10)
            .map(
              (c, idx) => `<button class="fks-popover-item" data-wiki-idx="${idx}">
                <strong>${escapeHtml(c.display)}</strong>
                <span style="font-size:max(11px, calc(10.5px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(c.sub)}</span>
              </button>`
            )
            .join('')}`;
        popoverEl.style.display = 'block';
        popoverEl.querySelectorAll<HTMLElement>('[data-wiki-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = parseInt(btn.dataset.wikiIdx || '0', 10);
            const chosen = candidates[idx];
            if (chosen) insertSnippetAtCursor(chosen.insert, replaceLen);
          });
        });
        return;
      }
    }

    if (/(?:^|\n|\s)\/$/.test(before)) {
      showSlashCommandPopover(true);
      return;
    }

    if (popoverEl) popoverEl.style.display = 'none';
  });

  // Markdown single-note & bundle export/import
  host.querySelector('#obs-export-md')?.addEventListener('click', () => {
    const safeName = activeNote.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
    triggerTextDownload(`${safeName}.md`, serializeNoteToMarkdownWithYaml(activeNote), 'text/markdown');
    ctx.onToast(`Exported ${safeName}.md`);
  });

  host.querySelector('#obs-export-bundle')?.addEventListener('click', () => {
    const bundle = obs.notes
      .map((n) => `<!-- FOLIO_NOTE_FOLDER: ${n.folder} -->\n${serializeNoteToMarkdownWithYaml(n)}`)
      .join('\n\n<!-- === FOLIO_VAULT_DIVIDER === -->\n\n');
    triggerTextDownload(`folio-obsidian-vault-${todayIsoDate()}.md`, bundle, 'text/markdown');
    ctx.onToast(`Exported ${obs.notes.length} notes as Markdown Vault Bundle.`);
  });

  host.querySelector('#obs-import-bundle')?.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.md,.markdown,.txt';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      const raw = await file.text();
      const chunks = raw.split(/<!-- === FOLIO_VAULT_DIVIDER === -->/g);
      let imported = 0;
      for (const chunk of chunks) {
        const trimmedChunk = chunk.trim();
        if (!trimmedChunk) continue;
        const folderMatch = /^<!-- FOLIO_NOTE_FOLDER:\s*(.+?)\s*-->\r?\n([\s\S]*)$/.exec(trimmedChunk);
        const folder = folderMatch ? folderMatch[1].trim() : '00 Inbox / Fleeting';
        const mdContent = folderMatch ? folderMatch[2] : trimmedChunk;
        if (!obs.folders.includes(folder)) obs.folders.push(folder);
        const note = buildObsidianNoteFromTemplate('zettel', ctx.docs);
        note.folder = folder;
        note.title = file.name.replace(/\.(md|markdown|txt)$/i, '');
        applyRawYamlFrontmatterToNote(note, mdContent);
        obs.notes.unshift(note);
        obs.activeNoteId = note.id;
        imported++;
      }
      saveSuiteState(state);
      ctx.onToast(`Imported ${imported} Markdown note(s) into Vault.`);
      rerender();
    });
    input.click();
  });

  // --- Force Graph Interactive Controls ---
  if (obs.workspaceMode === 'graph') {
    host.querySelector<HTMLSelectElement>('#obs-graph-hops')?.addEventListener('change', (ev) => {
      obs.graphHops = (ev.target as HTMLSelectElement).value as 'all' | '1' | '2';
      saveSuiteState(state);
      rerender();
    });
    host.querySelector<HTMLInputElement>('#obs-graph-papers')?.addEventListener('change', (ev) => {
      obs.graphShowPapers = (ev.target as HTMLInputElement).checked;
      saveSuiteState(state);
      rerender();
    });
    host.querySelector<HTMLInputElement>('#obs-graph-tags')?.addEventListener('change', (ev) => {
      obs.graphShowTags = (ev.target as HTMLInputElement).checked;
      saveSuiteState(state);
      rerender();
    });
    host.querySelector<HTMLInputElement>('#obs-graph-orphans')?.addEventListener('change', (ev) => {
      obs.graphOrphansOnly = (ev.target as HTMLInputElement).checked;
      saveSuiteState(state);
      rerender();
    });
    host.querySelector('#obs-graph-relayout')?.addEventListener('click', () => {
      obs.graphPositions = {};
      saveSuiteState(state);
      rerender();
    });

    const svgEl = host.querySelector<SVGSVGElement>('#obs-force-svg');
    let dragNodeKey: string | null = null;
    let movedDuringDrag = false;

    svgEl?.querySelectorAll<SVGGElement>('.fks-graph-node').forEach((g) => {
      const nodeId = g.dataset.gnodeId || '';
      g.addEventListener('mousedown', (ev) => {
        ev.stopPropagation();
        dragNodeKey = nodeId;
        movedDuringDrag = false;
      });
      g.addEventListener('click', () => {
        if (movedDuringDrag) return;
        if (nodeId.startsWith('note:')) {
          obs.activeNoteId = nodeId.slice(5);
          obs.workspaceMode = 'split';
          saveSuiteState(state);
          rerender();
        } else if (nodeId.startsWith('paper:')) {
          ctx.onOpenDoc(nodeId.slice(6));
        } else if (nodeId.startsWith('tag:')) {
          obs.activeTagFilter = nodeId.slice(4);
          obs.workspaceMode = 'split';
          saveSuiteState(state);
          rerender();
        }
      });
    });

    svgEl?.addEventListener('mousemove', (ev) => {
      if (!dragNodeKey || !svgEl) return;
      movedDuringDrag = true;
      const rect = svgEl.getBoundingClientRect();
      const nx = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 820;
      const ny = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 500;
      obs.graphPositions[dragNodeKey] = {
        x: Math.max(30, Math.min(790, nx)),
        y: Math.max(25, Math.min(475, ny)),
      };
      const targetG = svgEl.querySelector<SVGGElement>(
        `.fks-graph-node[data-gnode-id="${CSS.escape(dragNodeKey)}"]`
      );
      targetG?.setAttribute(
        'transform',
        `translate(${obs.graphPositions[dragNodeKey].x.toFixed(1)},${obs.graphPositions[dragNodeKey].y.toFixed(1)})`
      );
    });

    const endGraphDrag = () => {
      if (dragNodeKey) {
        dragNodeKey = null;
        saveSuiteState(state);
        if (movedDuringDrag) rerender();
      }
    };
    svgEl?.addEventListener('mouseup', endGraphDrag);
    svgEl?.addEventListener('mouseleave', endGraphDrag);
  }

  // --- JSONCanvas 1.0 Interactive Controls ---
  if (obs.workspaceMode === 'canvas') {
    const activeBoard =
      obs.canvases.find((c) => c.id === obs.activeCanvasId) ?? obs.canvases[0];

    host.querySelector<HTMLSelectElement>('#obs-canvas-select')?.addEventListener('change', (ev) => {
      obs.activeCanvasId = (ev.target as HTMLSelectElement).value;
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-new-board')?.addEventListener('click', () => {
      const title = window.prompt('New JSONCanvas Board Title:', 'Hypothesis Mapping Board');
      if (!title?.trim()) return;
      const b: JsonCanvasBoard = { id: uid('canvas'), title: title.trim(), nodes: [], edges: [] };
      obs.canvases.push(b);
      obs.activeCanvasId = b.id;
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-sticky')?.addEventListener('click', () => {
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'text',
        x: 120 + (activeBoard.nodes.length % 5) * 35,
        y: 100 + (activeBoard.nodes.length % 4) * 35,
        width: 240,
        height: 125,
        text: 'New synthesis sticky note…',
        color: '2',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-note')?.addEventListener('click', () => {
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'file',
        x: 160 + (activeBoard.nodes.length % 4) * 40,
        y: 120 + (activeBoard.nodes.length % 4) * 35,
        width: 245,
        height: 145,
        noteId: activeNote.id,
        file: activeNote.title,
        color: '5',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-paper')?.addEventListener('click', () => {
      const doc = ctx.docs[0];
      activeBoard.nodes.push({
        id: uid('cnode'),
        type: 'link',
        x: 220 + (activeBoard.nodes.length % 4) * 40,
        y: 140 + (activeBoard.nodes.length % 4) * 35,
        width: 250,
        height: 135,
        docId: doc?.id,
        url: doc ? `folio://doc/${doc.id}` : 'https://arxiv.org',
        color: '6',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-add-group')?.addEventListener('click', () => {
      const label = window.prompt('Group Region Label:', 'Empirical Evidence Cluster') || 'Cluster';
      activeBoard.nodes.unshift({
        id: uid('cgroup'),
        type: 'group',
        x: 80,
        y: 70,
        width: 440,
        height: 290,
        label,
        color: '4',
      });
      saveSuiteState(state);
      rerender();
    });

    host.querySelector('#obs-canvas-zoom-in')?.addEventListener('click', () => {
      obs.canvasZoom = Math.min(2.0, +(obs.canvasZoom + 0.15).toFixed(2));
      saveSuiteState(state);
      rerender();
    });
    host.querySelector('#obs-canvas-zoom-out')?.addEventListener('click', () => {
      obs.canvasZoom = Math.max(0.35, +(obs.canvasZoom - 0.15).toFixed(2));
      saveSuiteState(state);
      rerender();
    });
    host.querySelector('#obs-canvas-reset-view')?.addEventListener('click', () => {
      obs.canvasZoom = 1;
      obs.canvasPanX = 20;
      obs.canvasPanY = 20;
      saveSuiteState(state);
      rerender();
    });

    // Export / Import JSONCanvas 1.0 (.canvas)
    host.querySelector('#obs-canvas-export')?.addEventListener('click', () => {
      const specPayload = {
        nodes: activeBoard.nodes,
        edges: activeBoard.edges,
      };
      const safe = activeBoard.title.replace(/[^a-zA-Z0-9_-]+/g, '_');
      triggerTextDownload(`${safe}.canvas`, JSON.stringify(specPayload, null, 2), 'application/json');
      ctx.onToast(`Exported JSONCanvas 1.0 file: ${safe}.canvas`);
    });

    host.querySelector('#obs-canvas-import')?.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.canvas,.json';
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text()) as {
            nodes?: JsonCanvasNode[];
            edges?: JsonCanvasEdge[];
          };
          const importedBoard: JsonCanvasBoard = {
            id: uid('canvas'),
            title: file.name.replace(/\.(canvas|json)$/i, ''),
            nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
            edges: Array.isArray(parsed.edges) ? parsed.edges : [],
          };
          obs.canvases.push(importedBoard);
          obs.activeCanvasId = importedBoard.id;
          saveSuiteState(state);
          ctx.onToast(`Imported JSONCanvas "${importedBoard.title}" (${importedBoard.nodes.length} nodes)`);
          rerender();
        } catch {
          ctx.onToast('Invalid .canvas JSON file.');
        }
      });
      input.click();
    });

    // Sticky text edits
    host.querySelectorAll<HTMLTextAreaElement>('[data-cnode-text]').forEach((ta) => {
      ta.addEventListener('change', () => {
        const node = activeBoard.nodes.find((n) => n.id === ta.dataset.cnodeText);
        if (node) {
          node.text = ta.value;
          saveSuiteState(state);
        }
      });
    });

    // Cycle color, Delete node, Connect arrow, Edit edge label
    host.querySelectorAll<HTMLElement>('[data-cnode-color]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const node = activeBoard.nodes.find((n) => n.id === btn.dataset.cnodeColor);
        if (node) {
          const cur = parseInt(node.color || '1', 10) || 1;
          node.color = String((cur % 6) + 1);
          saveSuiteState(state);
          rerender();
        }
      });
    });

    host.querySelectorAll<HTMLElement>('[data-cnode-del]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const id = btn.dataset.cnodeDel;
        activeBoard.nodes = activeBoard.nodes.filter((n) => n.id !== id);
        activeBoard.edges = activeBoard.edges.filter((e) => e.fromNode !== id && e.toNode !== id);
        saveSuiteState(state);
        rerender();
      });
    });

    let pendingConnectFromId: string | null = null;
    const connectBanner = host.querySelector<HTMLElement>('#obs-canvas-connect-banner');

    host.querySelectorAll<HTMLElement>('[data-cnode-connect]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        pendingConnectFromId = btn.dataset.cnodeConnect || null;
        if (connectBanner) connectBanner.style.display = 'block';
      });
    });

    host.querySelectorAll<SVGGElement>('[data-canvas-edge]').forEach((g) => {
      g.addEventListener('click', () => {
        const edge = activeBoard.edges.find((e) => e.id === g.dataset.canvasEdge);
        if (!edge) return;
        const nextLabel = window.prompt(
          'Edit Edge Relation Label (or type DELETE to remove arrow):',
          edge.label || 'supports'
        );
        if (nextLabel === null) return;
        if (nextLabel.trim().toUpperCase() === 'DELETE') {
          activeBoard.edges = activeBoard.edges.filter((e) => e.id !== edge.id);
        } else {
          edge.label = nextLabel.trim();
        }
        saveSuiteState(state);
        rerender();
      });
    });

    // Pointer Drag, Resize & Canvas Panning
    const viewport = host.querySelector<HTMLElement>('#obs-canvas-viewport');
    let dragState:
      | { kind: 'move'; node: JsonCanvasNode; el: HTMLElement; startX: number; startY: number; origX: number; origY: number }
      | { kind: 'resize'; node: JsonCanvasNode; el: HTMLElement; startX: number; startY: number; origW: number; origH: number }
      | { kind: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
      | null = null;

    host.querySelectorAll<HTMLElement>('[data-cnode-drag]').forEach((hdr) => {
      hdr.addEventListener('mousedown', (ev) => {
        if ((ev.target as HTMLElement).closest('button')) return;
        const nodeId = hdr.dataset.cnodeDrag || '';
        const node = activeBoard.nodes.find((n) => n.id === nodeId);
        if (!node) return;

        if (pendingConnectFromId && pendingConnectFromId !== nodeId) {
          const label = window.prompt('Arrow Relation Label:', 'supports') || 'relates';
          activeBoard.edges.push({
            id: uid('cedge'),
            fromNode: pendingConnectFromId,
            toNode: nodeId,
            label,
          });
          pendingConnectFromId = null;
          if (connectBanner) connectBanner.style.display = 'none';
          saveSuiteState(state);
          rerender();
          return;
        }

        const cardEl = hdr.closest<HTMLElement>('.fks-cnode');
        if (!cardEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        dragState = {
          kind: 'move',
          node,
          el: cardEl,
          startX: ev.clientX,
          startY: ev.clientY,
          origX: node.x,
          origY: node.y,
        };
      });
    });

    host.querySelectorAll<HTMLElement>('[data-cnode-resize]').forEach((handle) => {
      handle.addEventListener('mousedown', (ev) => {
        const nodeId = handle.dataset.cnodeResize || '';
        const node = activeBoard.nodes.find((n) => n.id === nodeId);
        const cardEl = handle.closest<HTMLElement>('.fks-cnode');
        if (!node || !cardEl) return;
        ev.preventDefault();
        ev.stopPropagation();
        dragState = {
          kind: 'resize',
          node,
          el: cardEl,
          startX: ev.clientX,
          startY: ev.clientY,
          origW: node.width,
          origH: node.height,
        };
      });
    });

    viewport?.addEventListener('mousedown', (ev) => {
      if ((ev.target as HTMLElement).closest('.fks-cnode, [data-canvas-edge]')) return;
      if (pendingConnectFromId) {
        pendingConnectFromId = null;
        if (connectBanner) connectBanner.style.display = 'none';
        return;
      }
      dragState = {
        kind: 'pan',
        startX: ev.clientX,
        startY: ev.clientY,
        origPanX: obs.canvasPanX,
        origPanY: obs.canvasPanY,
      };
    });

    viewport?.addEventListener('mousemove', (ev) => {
      if (!dragState) return;
      const scale = obs.canvasZoom || 1;
      if (dragState.kind === 'move') {
        dragState.node.x = Math.max(0, Math.round(dragState.origX + (ev.clientX - dragState.startX) / scale));
        dragState.node.y = Math.max(0, Math.round(dragState.origY + (ev.clientY - dragState.startY) / scale));
        dragState.el.style.left = `${dragState.node.x}px`;
        dragState.el.style.top = `${dragState.node.y}px`;
      } else if (dragState.kind === 'resize') {
        dragState.node.width = Math.max(140, Math.round(dragState.origW + (ev.clientX - dragState.startX) / scale));
        dragState.node.height = Math.max(85, Math.round(dragState.origH + (ev.clientY - dragState.startY) / scale));
        dragState.el.style.width = `${dragState.node.width}px`;
        dragState.el.style.height = `${dragState.node.height}px`;
      } else {
        obs.canvasPanX = Math.round(dragState.origPanX + (ev.clientX - dragState.startX));
        obs.canvasPanY = Math.round(dragState.origPanY + (ev.clientY - dragState.startY));
        const stage = host.querySelector<HTMLElement>('#obs-canvas-stage');
        if (stage) {
          stage.style.transform = `translate(${obs.canvasPanX}px, ${obs.canvasPanY}px) scale(${obs.canvasZoom})`;
        }
      }
    });

    const finishCanvasPointer = () => {
      if (!dragState) return;
      const shouldRerender = dragState.kind !== 'pan';
      dragState = null;
      saveSuiteState(state);
      if (shouldRerender) rerender();
    };
    viewport?.addEventListener('mouseup', finishCanvasPointer);
    viewport?.addEventListener('mouseleave', finishCanvasPointer);
  }
}

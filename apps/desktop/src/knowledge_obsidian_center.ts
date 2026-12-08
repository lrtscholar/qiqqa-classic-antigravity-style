// Obsidian sub-suite centre workspace markup: editor/preview, graph and JSON Canvas views.

import {
  buildVaultGraphModel,
  findDocByCitekeyOrId,
  findNoteByTarget,
  renderObsidianMarkdownToHtml,
  serializeNoteToMarkdownWithYaml,
} from './knowledge_markdown';
import type { KnowledgeSuiteCtx, ObsidianVaultState, VaultNote } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { renderNotePropsGridHtml } from './knowledge_note_props';
import { html } from './html_util';

/** Builds the centre workspace (editor/preview, graph or canvas) for the active note. */
export function renderObsidianCenterHtml({
  activeNote,
  ctx,
  obs,
}: {
  activeNote: VaultNote | undefined;
  ctx: KnowledgeSuiteCtx;
  obs: ObsidianVaultState;
}): string {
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
              <button aria-label="Delete Group" class="fks-btn fks-btn-xs" data-cnode-del="${escapeHtml(cn.id)}" title="Delete Group">×</button>
            </div>
            <div class="fks-cnode-resize" data-cnode-resize="${escapeHtml(cn.id)}"></div>
          </div>`;
        }

        let hdrTitle = 'Sticky Card';
        let innerContent = '';
        let openDocId = '';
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
          const srcDoc = cn.docId ? ctx.docs.find((d) => d.id === cn.docId) : undefined;
          hdrTitle = srcDoc ? `❝ @${srcDoc.citekey || 'Clip'}` : '🟨 Sticky Synthesis';
          if (srcDoc) openDocId = srcDoc.id;
          innerContent = `<textarea class="fks-textarea" data-cnode-text="${escapeHtml(cn.id)}" aria-label="Card text" style="width:100%;height:calc(100% - 6px);border:none;background:transparent;resize:none;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));box-sizing:border-box;">${escapeHtml(cn.text || '')}</textarea>`;
        }

        return `<div class="fks-cnode" data-cnode-id="${escapeHtml(cn.id)}" style="left:${cn.x}px;top:${cn.y}px;width:${cn.width}px;height:${cn.height}px;border-top:3px solid ${accent};">
          <div class="fks-cnode-hdr" data-cnode-drag="${escapeHtml(cn.id)}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(hdrTitle)}</span>
            <span style="display:inline-flex;gap:2px;">
              ${openDocId ? html`<button aria-label="Open the source paper" class="fks-btn fks-btn-xs" data-fks-open-doc="${openDocId}" title="Open the source paper">↗</button>` : ''}
              <button aria-label="Cycle Card Color" class="fks-btn fks-btn-xs" data-cnode-color="${escapeHtml(cn.id)}" title="Cycle Card Color">🎨</button>
              <button aria-label="Draw Labeled Arrow From This Card" class="fks-btn fks-btn-xs" data-cnode-connect="${escapeHtml(cn.id)}" title="Draw Labeled Arrow From This Card">→</button>
              <button aria-label="Remove Card" class="fks-btn fks-btn-xs" data-cnode-del="${escapeHtml(cn.id)}" title="Remove Card">×</button>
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
          ${activeNote ? `<button class="fks-btn fks-btn-xs" id="obs-canvas-add-note">+ Active Note</button>` : ''}
          ${
            ctx.docs.length > 0
              ? `<select class="fks-select" id="obs-canvas-add-paper" aria-label="Add a paper card">
                  <option value="">+ @Paper…</option>
                  ${ctx.docs.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.citekey ? `@${d.citekey}` : d.title.slice(0, 40))}</option>`).join('')}
                </select>`
              : ''
          }
          <button class="fks-btn fks-btn-xs" id="obs-canvas-add-group">+ Group Frame</button>
        </div>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs" id="obs-canvas-zoom-out" aria-label="Zoom out" title="Zoom out">−</button>
          <span class="fks-badge">${Math.round(obs.canvasZoom * 100)}%</span>
          <button class="fks-btn fks-btn-xs" id="obs-canvas-zoom-in" aria-label="Zoom in" title="Zoom in">+</button>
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
  } else if (activeNote) {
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
        <button aria-label="Delete Active Note" class="fks-btn fks-btn-xs" id="obs-delete-note" title="Delete Active Note">🗑️</button>
      </div>
      <div class="fks-fm-box" style="padding-top:5px;padding-bottom:5px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));">
        <span style="color:var(--q-muted);font-weight:600;">Tags:</span>
        ${activeNote.frontmatter.tags
          .map(
            (t) =>
              `<span class="fks-badge">#${escapeHtml(t)} <button type="button" data-obs-rm-tag="${escapeHtml(t)}" aria-label="Remove tag ${escapeHtml(t)}" title="Remove tag ${escapeHtml(t)}" style="cursor:pointer;margin-left:2px;border:none;background:none;color:inherit;font:inherit;min-width:24px;min-height:24px;padding:0;">×</button></span>`
          )
          .join('')}
        <input class="fks-input" id="obs-add-tag-input" aria-label="Add tag" placeholder="+ tag ⏎" style="width:82px;padding:2px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
        <span style="color:var(--q-muted);font-weight:600;margin-left:6px;">Aliases:</span>
        <input class="fks-input" id="obs-aliases-input" aria-label="Aliases" value="${escapeHtml(activeNote.frontmatter.aliases.join(', '))}" placeholder="comma-separated" style="width:130px;padding:2px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
        <span style="color:var(--q-muted);font-weight:600;margin-left:6px;">Citekey:</span>
        <input class="fks-input" id="obs-citekey-input" aria-label="Citekey" value="${escapeHtml(activeNote.frontmatter.citekey)}" placeholder="@citekey" style="width:105px;padding:2px 6px;font-size:max(11px, calc(11px * var(--q-fs, 1)));" />
        ${matchedDoc ? `<button class="fks-btn fks-btn-xs fks-btn-primary" data-fks-open-doc="${escapeHtml(matchedDoc.id)}">↗ PDF</button>` : activeNote.frontmatter.citekey.trim() ? `<span class="fks-citekey-missing" role="status">⚠ @${escapeHtml(activeNote.frontmatter.citekey.trim())} is not in your library</span>` : ''}
      </div>
      ${obs.showRawYaml ? '' : renderNotePropsGridHtml(activeNote)}

      <!-- Formatting & Slash Toolbar -->
      <div class="fks-subbar" style="padding:4px 10px;">
        <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;">
          <button class="fks-btn fks-btn-xs" data-obs-fmt="bold" title="Bold"><b>B</b></button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="italic" title="Italic"><i>I</i></button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="highlight" title="Highlight ==text==">==Hi==</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="wikilink" title="Insert [[WikiLink]]">[[Link]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="cite" title="Insert [[@citekey]]">[[@Cite]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="transclude" title="Transclude ![[Note]]">![[Embed]]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="blockref" title="Reference a block from another note: type (( and search">((Block))</button>
          <button class="fks-btn fks-btn-xs" id="obs-copy-blockref" title="Give the line under the cursor a ^block id and copy its ((reference))">⧉ Copy block ref</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="callout-claim" title="Insert Claim Callout">[!claim]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="callout-evidence" title="Insert Evidence Callout">[!evidence]</button>
          <button class="fks-btn fks-btn-xs" data-obs-fmt="math" aria-label="Insert math block" title="Insert KaTeX Block">$$∑</button>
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
  return centerHtml;
}

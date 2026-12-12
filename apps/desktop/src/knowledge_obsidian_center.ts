// Obsidian sub-suite centre workspace markup: editor/preview, graph and JSON Canvas views.

import {
  buildVaultGraphModel,
  findNoteByTarget,
  renderObsidianMarkdownToHtml,
} from './knowledge_markdown';
import type { KnowledgeSuiteCtx, ObsidianVaultState, VaultNote } from './knowledge_types';
import { escapeHtml } from './knowledge_util';
import { renderNotePropsGridHtml } from './knowledge_note_props';
import { html } from './html_util';
import { icon } from './icons';
import { inNoteLibrary, notePaperIndex } from './note_sources';
import { canvasClipPaper } from './knowledge_canvas_drop';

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
  const papers = notePaperIndex(ctx.docs, ctx.libraryId);
  if (obs.workspaceMode === 'graph') {
    const graphModel = buildVaultGraphModel(obs, ctx.docs, ctx.libraryId);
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
        return `<g class="is-3b6a3a6 fks-graph-node" data-gnode-id="${escapeHtml(n.id)}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})">
          <circle r="${r}" fill="${fill}" stroke="var(--q-surface,#fff)" stroke-width="2" />
          <text y="${r + 12}" text-anchor="middle" fill="var(--q-text,#2a2420)" font-size="10.5" font-weight="${n.isActive ? '700' : '500'}">${escapeHtml(n.label)}</text>
        </g>`;
      })
      .join('');

    centerHtml = `<div class="is-806bb34">
      <div class="fks-subbar">
        <div class="is-c87525a">
          <strong>${icon('brainstorm', 15)} Knowledge graph</strong>
          <select class="fks-select" id="obs-graph-hops">
            <option value="all" ${obs.graphHops === 'all' ? 'selected' : ''}>Global Vault Graph</option>
            <option value="1" ${obs.graphHops === '1' ? 'selected' : ''}>Local 1-Hop Neighborhood</option>
            <option value="2" ${obs.graphHops === '2' ? 'selected' : ''}>Local 2-Hop Neighborhood</option>
          </select>
          <label class="is-fb0da57">
            <input type="checkbox" id="obs-graph-papers" ${obs.graphShowPapers ? 'checked' : ''} /> @Papers
          </label>
          <label class="is-fb0da57">
            <input type="checkbox" id="obs-graph-tags" ${obs.graphShowTags ? 'checked' : ''} /> #Tags
          </label>
          <label class="is-fb0da57">
            <input type="checkbox" id="obs-graph-orphans" ${obs.graphOrphansOnly ? 'checked' : ''} /> Orphans Only
          </label>
        </div>
        <div class="is-25b5288">
          <span class="fks-badge">${graphModel.nodes.length} nodes · ${graphModel.edges.length} edges</span>
          <button class="fks-btn fks-btn-xs" id="obs-graph-relayout">↻ Re-Layout</button>
        </div>
      </div>
      <div class="is-116bac3">
        <svg id="obs-force-svg" viewBox="0 0 820 500" class="is-324faff">
          ${svgEdges}
          ${svgNodes}
        </svg>
        <div class="is-b225817">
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
        return `<g data-canvas-edge="${escapeHtml(edge.id)}" class="is-3b6a3a6">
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
            ? `<div class="is-b9025d6">${escapeHtml(linkedNote.body.slice(0, 170))}…</div>
               <button class="is-55cec09 fks-btn fks-btn-xs" data-fks-open-note="${escapeHtml(linkedNote.id)}">Open Zettel ↗</button>`
            : `<div>Note reference</div>`;
        } else if (cn.type === 'link') {
          const linkedDoc = cn.docId && inNoteLibrary(cn, ctx.libraryId) ? papers.byId(cn.docId) : undefined;
          hdrTitle = `📚 @${linkedDoc?.citekey || 'Paper'}`;
          innerContent = linkedDoc
            ? `<div class="is-eed0f8f">${escapeHtml(linkedDoc.title)}</div>
               <div class="is-bffffa7">${escapeHtml(linkedDoc.authors_display)} (${linkedDoc.year ?? 'n.d.'})</div>
               <button class="is-55cec09 fks-btn fks-btn-xs" data-fks-open-doc="${escapeHtml(linkedDoc.id)}">↗ Open PDF</button>`
            : `<div>${escapeHtml(cn.url || 'Paper Card')}</div>`;
        } else {
          const srcDoc = cn.docId && cn.docId === cn.sourceDocId && inNoteLibrary(cn, ctx.libraryId)
            ? canvasClipPaper(cn, ctx.docs, ctx.libraryId, papers) : undefined;
          hdrTitle = srcDoc ? `❝ @${srcDoc.citekey || 'Clip'}` : '🟨 Sticky Synthesis';
          if (srcDoc) openDocId = srcDoc.id;
          innerContent = `<textarea class="is-e04f1df fks-textarea" data-cnode-text="${escapeHtml(cn.id)}" aria-label="Card text">${escapeHtml(cn.text || '')}</textarea>`;
        }

        return `<div class="fks-cnode" data-cnode-id="${escapeHtml(cn.id)}" style="left:${cn.x}px;top:${cn.y}px;width:${cn.width}px;height:${cn.height}px;border-top:3px solid ${accent};">
          <div class="fks-cnode-hdr" data-cnode-drag="${escapeHtml(cn.id)}">
            <span class="is-fb7680b">${escapeHtml(hdrTitle)}</span>
            <span class="is-db72d27">
              ${openDocId ? html`<button aria-label="Open the source paper" class="fks-btn fks-btn-xs" data-fks-open-doc="${openDocId}" title="Open the source paper">↗</button>` : ''}
              <button aria-label="Cycle Card Color" class="fks-btn fks-btn-xs" data-cnode-color="${escapeHtml(cn.id)}" title="Cycle Card Color">${icon('palette', 14)}</button>
              <button aria-label="Draw Labeled Arrow From This Card" class="fks-btn fks-btn-xs" data-cnode-connect="${escapeHtml(cn.id)}" title="Draw Labeled Arrow From This Card">→</button>
              <button aria-label="Remove Card" class="fks-btn fks-btn-xs" data-cnode-del="${escapeHtml(cn.id)}" title="Remove Card">×</button>
            </span>
          </div>
          <div class="fks-cnode-body">${innerContent}</div>
          <div class="fks-cnode-resize" data-cnode-resize="${escapeHtml(cn.id)}"></div>
        </div>`;
      })
      .join('');

    centerHtml = `<div class="is-806bb34">
      <div class="fks-subbar">
        <div class="is-a720e0b">
          <strong>${icon('palette', 15)} JSON Canvas</strong>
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
        <div class="is-a720e0b">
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
          <svg width="2600" height="1800" class="is-13dd922">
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
    const matchedDoc = papers.resolve(activeNote);
    const previewHtml = renderObsidianMarkdownToHtml(activeNote.body, obs.notes, ctx.docs, 0,
      activeNote.citationLibraryId, { libraryId: ctx.libraryId, note: activeNote, index: papers });

    centerHtml = `<div class="is-806bb34 fks-manuscript">
      <!-- Frontmatter Property Bar -->
      <div class="fks-fm-box">
        <input class="is-af75ccf fks-input" id="obs-note-title" value="${escapeHtml(activeNote.title)}" title="Note Title" />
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
        ${html`<button class="fks-btn fks-btn-xs" id="obs-note-pin" aria-pressed="${String(!!activeNote.pinned)}" title="Pin or unpin note">${icon('bookmark', 14)} ${activeNote.pinned ? 'Pinned' : 'Pin'}</button>`}
        <button class="fks-btn fks-btn-xs" id="obs-toggle-yaml" title="Toggle Raw YAML Frontmatter">${obs.showRawYaml ? 'Structured Props' : 'YAML ---'}</button>
        <button aria-label="Delete Active Note" class="fks-btn fks-btn-xs" id="obs-delete-note" title="Delete Active Note">${icon('trash', 14)}</button>
      </div>
      <div class="is-2f78684 fks-fm-box">
        <span class="is-d4dc73e">Tags:</span>
        ${activeNote.frontmatter.tags
          .map(
            (t) =>
              `<span class="fks-badge">#${escapeHtml(t)} <button type="button" data-obs-rm-tag="${escapeHtml(t)}" aria-label="Remove tag ${escapeHtml(t)}" title="Remove tag ${escapeHtml(t)}" class="is-0f19853">×</button></span>`
          )
          .join('')}
        <input class="is-d6c136a fks-input" id="obs-add-tag-input" aria-label="Add tag" placeholder="+ tag ⏎" />
        <span class="is-a04762f">Aliases:</span>
        <input class="is-09edf35 fks-input" id="obs-aliases-input" aria-label="Aliases" value="${escapeHtml(activeNote.frontmatter.aliases.join(', '))}" placeholder="comma-separated" />
        <span class="is-a04762f">Citekey:</span>
        <input class="is-401d975 fks-input" id="obs-citekey-input" aria-label="Citekey" value="${escapeHtml(activeNote.frontmatter.citekey)}" placeholder="@citekey" />
        ${matchedDoc ? html`<button class="fks-btn fks-btn-xs fks-btn-primary" data-fks-open-doc="${matchedDoc.id}"
          data-fks-owner="${activeNote.citationLibraryId ?? ''}">↗ PDF</button>` :
          !inNoteLibrary(activeNote, ctx.libraryId) ? html`<span class="fks-citekey-missing" role="status">This note belongs to another library. Open the original library to follow its sources.</span>` :
          activeNote.frontmatter.citekey.trim() || activeNote.frontmatter.docId ? html`<span class="fks-citekey-missing" role="status">The linked paper is missing or ambiguous in this library.</span>` : ''}
      </div>
      ${obs.showRawYaml ? '' : renderNotePropsGridHtml(activeNote)}
      ${activeNote.proposedSource ? html`<details class="fks-source-review">
        <summary>Review source update · Your edited note was preserved</summary>
        <p>Copy any new details you want to keep into your note. Changes here never replace your text.</p>
        <textarea aria-label="Proposed source update" rows="5" readonly>${activeNote.proposedSource}</textarea>
      </details>` : ''}

      <!-- Formatting & Slash Toolbar -->
      <div class="is-b121b66 fks-subbar fks-format">
        <div class="is-6a485a1">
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
          <button class="fks-btn fks-btn-xs" data-obs-fmt="dataview" title="Insert Live Dataview Query">${icon('chart', 14)} Dataview</button>
          <button class="fks-btn fks-btn-xs" id="obs-slash-btn" title="Open / Slash Command Menu">/ Slash</button>
        </div>
        <div class="is-c8a2088">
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
                <textarea class="fks-editor-textarea" id="obs-md-textarea" aria-label="Note text (Markdown)" spellcheck="false" placeholder="Write Markdown, type '/' for commands or '[[' to autocomplete notes & @papers..."></textarea>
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

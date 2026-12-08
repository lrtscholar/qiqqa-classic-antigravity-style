// 3D shelf bookcase and tabletop desk-pile views.

import type { DocRecord } from './bridge';
import { saveState } from './shelf3d_state';
import type { Shelf3dGalaxyState } from './shelf3d_state';
import { shelfCoverDims } from './shelf3d_geometry';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { clamp, deterministicHash, esc } from './shelf3d_util';
import { build3dBookElement } from './shelf3d_book';

/** Renders and wires the tabletop desk piles (drag-and-drop stacks and the unstacked tray). */
export function renderShelfTabletop({
  ctx,
  filtered,
  host,
  onFullRerender,
  rawById,
  state,
}: {
  ctx: Shelf3dGalaxyCtx;
  filtered: DocRecord[];
  host: HTMLElement;
  onFullRerender: () => void;
  rawById: Map<string, DocRecord>;
  state: Shelf3dGalaxyState;
}) {
  // MODE 3: 3D Tabletop Research Desk Piles (Drag-and-Drop Stacks + Spread/Fan-Out Toggle)
  const tabletop = document.createElement('div');
  tabletop.className = 's3g-tabletop-scroll';

  // Ensure initial seed distribution if all piles are empty on first launch
  const totalAssigned = state.piles.reduce((acc, p) => acc + p.docIds.length, 0);
  if (totalAssigned === 0 && filtered.length > 0) {
    filtered.slice(0, 6).forEach((d, idx) => {
      const targetPile = state.piles[idx % state.piles.length];
      if (targetPile && !targetPile.docIds.includes(d.id)) targetPile.docIds.push(d.id);
    });
    saveState(state);
  }

  const pileHeader = document.createElement('div');
  pileHeader.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';
  pileHeader.innerHTML = `
    <div><strong>3D Tabletop Research Desk Piles</strong> <span style="color:var(--q-muted);">— Drag papers between stacks, toggle compact stack vs. radial fan-out, or click to open.</span></div>
    <div style="display:flex;gap:6px;align-items:center;">
      <input class="s3g-input" id="s3g-new-pile-name" placeholder="New stack name (e.g. Empirical Baselines)" style="width:210px;" />
      <button class="s3g-btn active" id="s3g-add-pile">+ Create Stack</button>
    </div>
  `;
  tabletop.appendChild(pileHeader);

  pileHeader.querySelector('#s3g-add-pile')?.addEventListener('click', () => {
    const inp = pileHeader.querySelector<HTMLInputElement>('#s3g-new-pile-name');
    const name = (inp?.value || '').trim();
    if (!name) {
      ctx.onToast('Enter a stack name first.');
      return;
    }
    const palette = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#db2777'];
    state.piles.push({
      id: `pile-${Date.now()}`,
      name,
      color: palette[state.piles.length % palette.length],
      docIds: [],
      fannedOut: true,
    });
    saveState(state);
    ctx.onToast(`Created tabletop stack "${name}"`);
    onFullRerender();
  });

  const grid = document.createElement('div');
  grid.className = 's3g-piles-grid';
  const docMap = new Map(filtered.map((d) => [d.id, d]));

  const assignDocToPile = (docId: string, targetPileId: string) => {
    for (const p of state.piles) {
      p.docIds = p.docIds.filter((id) => id !== docId);
    }
    const dest = state.piles.find((p) => p.id === targetPileId);
    if (dest && !dest.docIds.includes(docId)) {
      dest.docIds.push(docId);
    }
    saveState(state);
    onFullRerender();
  };

  for (const pile of state.piles) {
    const mat = document.createElement('div');
    mat.className = 's3g-pile-mat';
    mat.style.borderTop = `4px solid ${pile.color}`;
    const pileDocs = pile.docIds.map((id) => docMap.get(id)).filter((d): d is DocRecord => Boolean(d));

    mat.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
        <strong style="font-size:12.5px;">${esc(pile.name)} <span class="s3g-badge">${pileDocs.length}</span></strong>
        <div style="display:flex;gap:4px;">
          <button class="s3g-btn ${pile.fannedOut ? 'active' : ''}" data-act="fan">${pile.fannedOut ? 'Fan-Out' : 'Stacked'}</button>
          ${state.piles.length > 1 ? `<button aria-label="Delete Stack" class="s3g-btn" data-act="del" title="Delete Stack">✕</button>` : ''}
        </div>
      </div>
    `;

    mat.querySelector('[data-act="fan"]')?.addEventListener('click', () => {
      pile.fannedOut = !pile.fannedOut;
      saveState(state);
      onFullRerender();
    });
    mat.querySelector('[data-act="del"]')?.addEventListener('click', () => {
      state.piles = state.piles.filter((p) => p.id !== pile.id);
      saveState(state);
      onFullRerender();
    });

    const stage = document.createElement('div');
    stage.className = 's3g-pile-stack-stage';
    if (pileDocs.length === 0) {
      stage.innerHTML = `<span style="color:var(--q-muted);font-size:max(11px, calc(11px * var(--q-fs, 1)));">Drop papers here</span>`;
    } else {
      pileDocs.forEach((doc, i) => {
        const raw = rawById.get(doc.id) ?? doc;
        const card = build3dBookElement(raw, doc, ctx, state, onFullRerender, {
          compact: true,
          draggableForPile: true,
          coverW: shelfCoverDims(state.coverSizePct).w,
        });
        card.style.position = 'absolute';
        if (pile.fannedOut) {
          const mid = (pileDocs.length - 1) / 2;
          const rel = i - mid;
          const k = shelfCoverDims(state.coverSizePct).w / 112;
          card.style.transform = `translate(${(rel * 38 * k).toFixed(1)}px, ${(Math.abs(rel) * 6 * k).toFixed(1)}px) rotateZ(${(rel * 8).toFixed(1)}deg)`;
        } else {
          const jitter = ((deterministicHash(doc.id) % 9) - 4) * 1.4;
          card.style.transform = `translate(${(i * 4).toFixed(1)}px, ${(-i * 4).toFixed(1)}px) rotateZ(${jitter.toFixed(1)}deg)`;
        }
        card.style.zIndex = String(10 + i);
        stage.appendChild(card);
      });
    }
    mat.appendChild(stage);

    mat.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      mat.classList.add('drag-over');
    });
    mat.addEventListener('dragleave', () => mat.classList.remove('drag-over'));
    mat.addEventListener('drop', (ev) => {
      ev.preventDefault();
      mat.classList.remove('drag-over');
      const docId = ev.dataTransfer?.getData('text/plain');
      if (docId) {
        assignDocToPile(docId, pile.id);
        ctx.onToast(`Moved paper onto "${pile.name}" stack`);
      }
    });

    grid.appendChild(mat);
  }
  tabletop.appendChild(grid);

  // Unstacked Library Tray at bottom for dragging or 1-click assigning to any stack
  const stackedSet = new Set(state.piles.flatMap((p) => p.docIds));
  const unstacked = filtered.filter((d) => !stackedSet.has(d.id));
  const tray = document.createElement('div');
  tray.className = 's3g-card';
  tray.innerHTML = `<div style="font-weight:700;margin-bottom:8px;">Unstacked Desk Tray (${unstacked.length}) — Drag onto any stack above or quick-assign:</div>`;
  const trayRow = document.createElement('div');
  trayRow.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;';
  for (const doc of unstacked) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:4px;width:calc(var(--s3g-mini-w, 150px) + 6px);';
    const raw = rawById.get(doc.id) ?? doc;
    wrap.appendChild(
      build3dBookElement(raw, doc, ctx, state, onFullRerender, {
        compact: true,
        draggableForPile: true,
        coverW: shelfCoverDims(state.coverSizePct).w,
      })
    );
    const sel = document.createElement('select');
    sel.className = 's3g-select';
    sel.style.cssText = 'width:100%;font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:2px;';
    sel.innerHTML = `<option value="">+ Move to stack…</option>${state.piles
      .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
      .join('')}`;
    sel.addEventListener('change', () => {
      if (sel.value) assignDocToPile(doc.id, sel.value);
    });
    wrap.appendChild(sel);
    trayRow.appendChild(wrap);
  }
  tray.appendChild(trayRow);
  tabletop.appendChild(tray);
  host.appendChild(tabletop);
}

/** Renders the grouped 3D bookcase (by stage, year, tag, rating or venue). */
export function renderShelfBookcase({
  ctx,
  filtered,
  host,
  onFullRerender,
  rawById,
  state,
}: {
  ctx: Shelf3dGalaxyCtx;
  filtered: DocRecord[];
  host: HTMLElement;
  onFullRerender: () => void;
  rawById: Map<string, DocRecord>;
  state: Shelf3dGalaxyState;
}) {
  const scroll = document.createElement('div');
  scroll.className = 's3g-bookshelf-scroll';
  const groups = new Map<string, DocRecord[]>();
  for (const d of filtered) {
    let key = 'General';
    if (state.bookshelfGroupBy === 'stage') key = d.reading_stage || 'Unread';
    else if (state.bookshelfGroupBy === 'year') key = d.year ? String(d.year) : 'Undated';
    else if (state.bookshelfGroupBy === 'tag') key = d.tags[0] || d.auto_tags[0] || 'Untagged';
    else if (state.bookshelfGroupBy === 'rating') key = d.rating > 0 ? `${'★'.repeat(clamp(Math.round(d.rating), 1, 5))} (${Math.round(d.rating)}/5)` : 'Unrated';
    else if (state.bookshelfGroupBy === 'venue') key = d.venue || 'Working Paper';
    const arr = groups.get(key) ?? [];
    arr.push(d);
    groups.set(key, arr);
  }

  const sortedEntries = [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  for (const [groupTitle, items] of sortedEntries) {
    const row = document.createElement('div');
    row.className = 's3g-shelf-row';
    row.innerHTML = `<div class="s3g-shelf-title"><span>${esc(groupTitle)}</span><span class="s3g-badge">${items.length} paper${items.length === 1 ? '' : 's'}</span></div>`;
    const booksWrap = document.createElement('div');
    booksWrap.className = 's3g-shelf-books';
    for (const doc of items) {
      const raw = rawById.get(doc.id) ?? doc;
      const bookEl = build3dBookElement(raw, doc, ctx, state, onFullRerender, {
        compact: true,
        draggableForPile: true,
        coverW: shelfCoverDims(state.coverSizePct).w,
      });
      booksWrap.appendChild(bookEl);
    }
    row.appendChild(booksWrap);
    scroll.appendChild(row);
  }
  host.appendChild(scroll);
}

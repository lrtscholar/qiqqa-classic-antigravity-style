// Left filter explorer side-tab markup, its event wiring, and the catalog hover popup.

import type { DocRecord } from './bridge';
import { escapeHtml, QIQQA_READING_STAGES } from './qiqqa_widgets';
import { html, type SafeHtml } from './html_util';
import type { QiqqaLibraryCtx } from './qiqqa_library';
import { buildTagTree, docFacetValues, TAG_PATH_SEPARATOR, type LibraryFilterState, type QiqqaSortField } from './qiqqa_library_filters';

export function renderActiveFilterTabHtml(f: LibraryFilterState, ctx: QiqqaLibraryCtx): string {
  if (f.activeSideTab === 'sort') {
    const sortItems: { key: QiqqaSortField; label: string }[] = [
      { key: 'score', label: 'Search Score' },
      { key: 'title', label: 'Title' },
      { key: 'author', label: 'Author' },
      { key: 'year', label: 'Year' },
      { key: 'rating', label: 'Rating' },
      { key: 'favourite', label: 'Favourite' },
      { key: 'stage', label: 'Reading Stage' },
      { key: 'last_read', label: 'Date Last Read' },
      { key: 'added', label: 'Date Added' },
      { key: 'cited', label: 'Date Last Cited' },
      { key: 'has_pdf', label: 'Has PDF' },
      { key: 'has_bibtex', label: 'Has BibTeX' },
      { key: 'pages', label: 'Page Count' },
    ];
    return `
      <div style="padding:6px 8px;font-weight:700;border-bottom:1px solid var(--q-verydark);background:var(--q-light);">
        Sort your library by:
      </div>
      <div class="sort-menu-list">
        ${sortItems
          .map((it) => {
            const active = f.sortField === it.key;
            return `<button class="sort-menu-item ${active ? 'active' : ''}" data-sort-key="${it.key}">
              <span>${escapeHtml(it.label)}</span>
              <span>${active ? (f.sortAsc ? '▲' : '▼') : ''}</span>
            </button>`;
          })
          .join('')}
      </div>
    `;
  }

  const tab = f.activeSideTab;
  const facet = f.facets[tab];
  // Tags and reading stages accept papers dragged from the catalog (library_dnd.ts).
  const dropKind = tab === 'tags' ? 'tag' : tab === 'stage' ? 'stage' : '';
  const dropAttr = (val: string): SafeHtml =>
    dropKind && !val.startsWith('(') ? html`data-drop-${dropKind}="${val}"` : html``;
  const dropHint = dropKind ? (dropKind === 'tag' ? '; drop papers here to tag them' : '; drop papers here to set this stage') : '';
  const counts = new Map<string, number>();
  if (tab === 'stage') {
    for (const st of QIQQA_READING_STAGES) counts.set(st, 0);
  }
  ctx.allDocs.forEach((d, idx) => {
    const vals = docFacetValues(d, idx, tab, ctx.getExtra(d), ctx.themes);
    for (const v of vals) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  });

  let entries = Array.from(counts.entries());
  if (facet.termFilter.trim()) {
    const needles = facet.termFilter
      .toLowerCase()
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    entries = entries.filter(([k]) => needles.some((n) => k.toLowerCase().includes(n)));
  }
  entries.sort((a, b) =>
    facet.sortAlpha ? a[0].localeCompare(b[0]) : b[1] - a[1] || a[0].localeCompare(b[0])
  );

  // Qiqqa Manual Ch. 4: Hierarchical Co-Occurring Tag Drill-Down Tree!
  // When a tag is selected, compute co-occurring sub-tags across matching docs and expand indented beneath it.
  const renderEntryWithSubTree = (val: string, cnt: number): string => {
    const isSel = facet.selected.includes(val);
    let childHtml = '';
    if (isSel && (tab === 'tags' || tab === 'autotags') && val !== '(untagged)' && val !== '(none)') {
      const coCounts = new Map<string, number>();
      ctx.allDocs.forEach((d, idx) => {
        const vals = docFacetValues(d, idx, tab, ctx.getExtra(d), ctx.themes);
        if (vals.includes(val)) {
          for (const other of vals) {
            if (other !== val && other !== '(untagged)' && other !== '(none)') {
              coCounts.set(other, (coCounts.get(other) ?? 0) + 1);
            }
          }
        }
      });
      const coRows = Array.from(coCounts.entries()).sort((a, b) => b[1] - a[1]);
      if (coRows.length > 0) {
        childHtml = `<div class="tag-tree-children">
          ${coRows
            .map(([subTag, subCnt]) => {
              const subSel = facet.selected.includes(subTag);
              return `<button class="explorer-item tag-tree-child ${subSel ? 'selected' : ''}" data-exp-subtag="${escapeHtml(subTag)}" title="Co-occurring sub-tag under '${escapeHtml(val)}' — click to drill down (AND)">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">↳ ${escapeHtml(subTag)}</span>
                <span style="color:var(--q-muted);font-size:max(11px, calc(10px * var(--q-fs, 1)));">(${subCnt})</span>
              </button>`;
            })
            .join('')}
        </div>`;
      }
    }
    return `
      <button class="explorer-item ${isSel ? 'selected' : ''}" data-exp-val="${escapeHtml(val)}" ${dropAttr(val)} title="Click to filter; Ctrl+Click to combine multiple terms${dropHint}">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${isSel && (tab === 'tags' || tab === 'autotags') ? '▾ ' : ''}${escapeHtml(val)}</span>
        <span style="color:var(--q-muted);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">(${cnt})</span>
      </button>
      ${childHtml}
    `;
  };

  // Nested tags (A::B::C) show as a tree unless the keyword filter is in use.
  const useTree = tab === 'tags' && !facet.termFilter.trim() && entries.some(([k]) => k.includes(TAG_PATH_SEPARATOR));
  const treeHtml: SafeHtml = useTree
    ? html`${buildTagTree(counts, new Set(f.expandedTagPaths), facet.sortAlpha).map((n) => {
        const isSel = facet.selected.includes(n.path);
        const open = f.expandedTagPaths.includes(n.path);
        return html`<div class="tag-tree-row" style="padding-left:${n.depth * 14}px;" role="treeitem" aria-level="${n.depth + 1}" ${n.hasChildren ? html`aria-expanded="${String(open)}"` : ''}>
          ${n.hasChildren
            ? html`<button class="tag-tree-toggle" data-tag-toggle="${n.path}" aria-label="${open ? 'Collapse' : 'Expand'} ${n.path}" title="${open ? 'Collapse' : 'Expand'}">${open ? '▾' : '▸'}</button>`
            : html`<span class="tag-tree-toggle" aria-hidden="true"></span>`}
          <button class="explorer-item ${isSel ? 'selected' : ''}" data-exp-val="${n.path}" ${dropAttr(n.path)} title="${n.path}: click to filter (includes nested tags); Ctrl+Click to combine${dropHint}">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${n.label}</span>
            <span style="color:var(--q-muted);font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">(${n.count})</span>
          </button>
        </div>`;
      })}`
    : html``;

  return `
    <div class="explorer-bool-bar">
      <button aria-label="Refresh explorer" class="aug-small-btn" id="exp-refresh" style="padding:1px 4px;" title="Refresh explorer">↻</button>
      <label><input type="radio" name="exp-op" value="AND" ${facet.op === 'AND' ? 'checked' : ''}/>AND</label>
      <label><input type="radio" name="exp-op" value="OR" ${facet.op === 'OR' ? 'checked' : ''}/>OR</label>
      <label><input type="checkbox" id="exp-not" ${facet.negate ? 'checked' : ''}/>NOT</label>
      <label><input type="checkbox" id="exp-sort" ${facet.sortAlpha ? 'checked' : ''}/>Sort?</label>
    </div>
    ${
      tab === 'autotags'
        ? `<div style="display:flex;gap:3px;padding:3px 4px;border-bottom:1px solid var(--q-verydark);">
            <button class="aug-small-btn" id="exp-at-regen" style="flex:1;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Refresh AutoTags</button>
            <button class="aug-small-btn" id="exp-at-lists" style="flex:1;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Black/Whitelist</button>
          </div>`
        : ''
    }
    <div class="explorer-list" ${useTree ? 'role="tree" aria-label="Tags"' : ''}>
      ${treeHtml}${useTree ? '' : entries.map(([val, cnt]) => renderEntryWithSubTree(val, cnt)).join('')}
    </div>
    ${tab === 'tags' || tab === 'stage' ? `<div class="explorer-drop-hint">Drag papers onto a ${tab === 'tags' ? 'tag to add it' : 'stage to set it'}.</div>` : ''}
    <div class="explorer-bottom-filter">
      <input id="exp-term-filter" aria-label="Filter Expedition terms" value="${escapeHtml(facet.termFilter)}" placeholder="Enter keywords to filter..." />
      ${
        facet.selected.length > 0
          ? `<button class="aug-small-btn" id="exp-clear-tab" style="padding:1px 5px;font-size:max(11px, calc(10.5px * var(--q-fs, 1)));">Clr</button>`
          : ''
      }
    </div>
  `;
}

export function wireFilterExplorerEvents(
  container: HTMLElement,
  f: LibraryFilterState,
  ctx: QiqqaLibraryCtx
) {
  container.querySelectorAll<HTMLButtonElement>('[data-sort-key]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.sortKey as QiqqaSortField;
      if (f.sortField === k) f.sortAsc = !f.sortAsc;
      else {
        f.sortField = k;
        f.sortAsc = k === 'title' || k === 'author';
      }
      ctx.onRerender();
    })
  );

  if (f.activeSideTab === 'sort') return;
  const facet = f.facets[f.activeSideTab];

  container.querySelector('#exp-refresh')?.addEventListener('click', () => ctx.onRerender());
  container.querySelectorAll<HTMLInputElement>('input[name="exp-op"]').forEach((r) =>
    r.addEventListener('change', () => {
      facet.op = r.value as 'AND' | 'OR';
      ctx.onRerender();
    })
  );
  container.querySelector<HTMLInputElement>('#exp-not')?.addEventListener('change', (e) => {
    facet.negate = (e.target as HTMLInputElement).checked;
    ctx.onRerender();
  });
  container.querySelector<HTMLInputElement>('#exp-sort')?.addEventListener('change', (e) => {
    facet.sortAlpha = (e.target as HTMLInputElement).checked;
    ctx.onRerender();
  });
  container.querySelector('#exp-at-regen')?.addEventListener('click', ctx.onRefreshAutoTags);
  container.querySelector('#exp-at-lists')?.addEventListener('click', ctx.onOpenAutoTagListsModal);

  container.querySelectorAll<HTMLButtonElement>('[data-exp-val]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      const val = btn.dataset.expVal!;
      if (ev.ctrlKey || ev.metaKey) {
        if (facet.selected.includes(val)) {
          facet.selected = facet.selected.filter((x) => x !== val);
        } else {
          facet.selected.push(val);
        }
      } else {
        if (facet.selected.length === 1 && facet.selected[0] === val) {
          facet.selected = [];
        } else {
          facet.selected = [val];
        }
      }
      ctx.onRerender();
    })
  );

  // Hierarchical Co-Occurring Sub-Tag Drill-Down click handler!
  container.querySelectorAll<HTMLButtonElement>('[data-exp-subtag]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const sub = btn.dataset.expSubtag!;
      facet.op = 'AND';
      if (facet.selected.includes(sub)) {
        facet.selected = facet.selected.filter((x) => x !== sub);
      } else {
        facet.selected.push(sub);
      }
      ctx.onRerender();
    })
  );

  container.querySelectorAll<HTMLButtonElement>('[data-tag-toggle]').forEach((btn) =>
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const p = btn.dataset.tagToggle!;
      f.expandedTagPaths = f.expandedTagPaths.includes(p) ? f.expandedTagPaths.filter((x) => x !== p) : [...f.expandedTagPaths, p];
      ctx.onRerender();
    })
  );

  const tf = container.querySelector<HTMLInputElement>('#exp-term-filter');
  tf?.addEventListener('input', (ev) => {
    if ((ev as InputEvent).isComposing) return;
    const caretStart = tf.selectionStart ?? tf.value.length;
    const caretEnd = tf.selectionEnd ?? caretStart;
    facet.termFilter = tf.value;
    ctx.onRerender();
    const nextTf = document.getElementById('exp-term-filter') as HTMLInputElement | null;
    if (nextTf) {
      nextTf.focus();
      nextTf.setSelectionRange(caretStart, caretEnd);
    }
  });
  container.querySelector('#exp-clear-tab')?.addEventListener('click', () => {
    facet.selected = [];
    facet.negate = false;
    ctx.onRerender();
  });
}

export function showLibraryIndexHoverPopup(x: number, y: number, doc: DocRecord) {
  document.getElementById('qiqqa-row-hover-popup')?.remove();
  const pop = document.createElement('div');
  pop.id = 'qiqqa-row-hover-popup';
  pop.className = 'qiqqa-hover-popup';
  pop.innerHTML = `
    <div class="qiqqa-hover-head">
      <div style="font-weight:700;font-size:12.5px;">${escapeHtml(doc.title)}</div>
      <div style="font-size:max(11px, calc(11px * var(--q-fs, 1)));margin-top:2px;">
        <strong>${doc.year ?? 'n.d.'}</strong> · ${escapeHtml(doc.authors_display)}
      </div>
      ${doc.venue ? `<div style="font-style:italic;font-size:max(11px, calc(11px * var(--q-fs, 1)));color:var(--q-muted);">${escapeHtml(doc.venue)}</div>` : ''}
    </div>
    <div style="padding:8px 10px;font-size:max(11px, calc(11.5px * var(--q-fs, 1)));line-height:1.45;max-height:180px;overflow:hidden;">
      ${escapeHtml((doc.abstract_text || 'No abstract captured yet.').slice(0, 420))}
    </div>
  `;
  document.body.appendChild(pop);
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.min(x + 18, window.innerWidth - r.width - 12)}px`;
  pop.style.top = `${Math.min(y + 14, window.innerHeight - r.height - 12)}px`;
}

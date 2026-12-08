// Left filter explorer side-tab markup, its event wiring, and the catalog hover popup.

import type { DocRecord } from './bridge';
import { escapeHtml, QIQQA_READING_STAGES } from './qiqqa_widgets';
import type { QiqqaLibraryCtx } from './qiqqa_library';
import { docFacetValues, type LibraryFilterState, type QiqqaSortField } from './qiqqa_library_filters';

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
      <div class="is-22750d1">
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
                <span class="is-fb7680b">↳ ${escapeHtml(subTag)}</span>
                <span class="is-feadeca">(${subCnt})</span>
              </button>`;
            })
            .join('')}
        </div>`;
      }
    }
    return `
      <button class="explorer-item ${isSel ? 'selected' : ''}" data-exp-val="${escapeHtml(val)}" title="Click to filter; Ctrl+Click to combine multiple terms">
        <span class="is-fb7680b">${isSel && (tab === 'tags' || tab === 'autotags') ? '▾ ' : ''}${escapeHtml(val)}</span>
        <span class="is-f29bbab">(${cnt})</span>
      </button>
      ${childHtml}
    `;
  };

  return `
    <div class="explorer-bool-bar">
      <button aria-label="Refresh explorer" class="is-25c6664 aug-small-btn" id="exp-refresh" title="Refresh explorer">↻</button>
      <label><input type="radio" name="exp-op" value="AND" ${facet.op === 'AND' ? 'checked' : ''}/>AND</label>
      <label><input type="radio" name="exp-op" value="OR" ${facet.op === 'OR' ? 'checked' : ''}/>OR</label>
      <label><input type="checkbox" id="exp-not" ${facet.negate ? 'checked' : ''}/>NOT</label>
      <label><input type="checkbox" id="exp-sort" ${facet.sortAlpha ? 'checked' : ''}/>Sort?</label>
    </div>
    ${
      tab === 'autotags'
        ? `<div class="is-edd3dce">
            <button class="is-2022f48 aug-small-btn" id="exp-at-regen">Refresh AutoTags</button>
            <button class="is-2022f48 aug-small-btn" id="exp-at-lists">Black/Whitelist</button>
          </div>`
        : ''
    }
    <div class="explorer-list">
      ${entries.map(([val, cnt]) => renderEntryWithSubTree(val, cnt)).join('')}
    </div>
    <div class="explorer-bottom-filter">
      <input id="exp-term-filter" aria-label="Filter Expedition terms" value="${escapeHtml(facet.termFilter)}" placeholder="Enter keywords to filter..." />
      ${
        facet.selected.length > 0
          ? `<button class="is-c113c43 aug-small-btn" id="exp-clear-tab">Clr</button>`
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
      <div class="is-30e789c">${escapeHtml(doc.title)}</div>
      <div class="is-f18f218">
        <strong>${doc.year ?? 'n.d.'}</strong> · ${escapeHtml(doc.authors_display)}
      </div>
      ${doc.venue ? `<div class="is-1f5b4c9">${escapeHtml(doc.venue)}</div>` : ''}
    </div>
    <div class="is-f2692f4">
      ${escapeHtml((doc.abstract_text || 'No abstract captured yet.').slice(0, 420))}
    </div>
  `;
  document.body.appendChild(pop);
  const r = pop.getBoundingClientRect();
  pop.style.left = `${Math.min(x + 18, window.innerWidth - r.width - 12)}px`;
  pop.style.top = `${Math.min(y + 14, window.innerHeight - r.height - 12)}px`;
}

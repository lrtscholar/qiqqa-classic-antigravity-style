// 3D book elements for the paper shelf: cover labels, hover tilt, shelf filtering and the auto-tour timers.

import type { DocRecord } from './bridge';
import { saveState } from './shelf3d_state';
import type { CoverLabelStyle, Shelf3dGalaxyState } from './shelf3d_state';
import { hoverTilt } from './shelf3d_geometry';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import {
  applyOverrideToDoc,
  clamp,
  deterministicHash,
  effectiveDoc,
  esc,
  renderLazyPaperCover,
  stageRibbonColor,
} from './shelf3d_util';

export const activeAutoTourTimers = new WeakMap<HTMLElement, number>();

export function stopAutoTourFor(host: HTMLElement): void {
  const prev = activeAutoTourTimers.get(host);
  if (prev !== undefined) {
    window.clearInterval(prev);
    activeAutoTourTimers.delete(host);
  }
}

export function filterShelfDocs(docs: DocRecord[], state: Shelf3dGalaxyState): DocRecord[] {
  const q = state.shelfSearch.trim().toLowerCase();
  return docs
    .map((d) => effectiveDoc(d, state))
    .filter((d) => {
      if (state.onlyFavourites && !d.is_favourite) return false;
      if (!q) return true;
      const hay = `${d.title} ${d.authors_display} ${d.venue} ${d.citekey} ${d.year ?? ''} ${d.tags.join(' ')} ${d.auto_tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
}

/** The readable title on a cover: a band over the page preview, or the whole face of a book jacket. */
function buildCoverLabel(doc: DocRecord, style: Exclude<CoverLabelStyle, 'page'>): HTMLElement {
  const label = document.createElement('div');
  label.className = style === 'jacket' ? 's3g-jacket' : 's3g-title-band';
  if (style === 'jacket') {
    const venue = document.createElement('div');
    venue.className = 's3g-jacket-venue';
    venue.textContent = doc.venue || (doc.doc_kind === 'pdf' ? 'Paper' : doc.doc_kind.startsWith('epub') ? 'Book' : 'Reference');
    label.appendChild(venue);
  }
  const title = document.createElement('div');
  title.className = 's3g-cover-title';
  title.textContent = doc.title || 'Untitled';
  label.appendChild(title);
  const byline = document.createElement('div');
  byline.className = 's3g-cover-byline';
  byline.textContent = `${doc.authors_display || 'Unknown author'} · ${doc.year ?? 'n.d.'}`;
  byline.title = byline.textContent;
  title.title = title.textContent;
  label.appendChild(byline);
  return label;
}

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Tilt the cover toward the pointer with a soft sheen, like lifting a book off the shelf. */
function wireHoverTilt(slot: HTMLElement, front: HTMLElement): void {
  slot.classList.add('s3g-tilt');
  slot.addEventListener('pointermove', (ev) => {
    if (reducedMotion() || slot.classList.contains('is-flipped')) return;
    const r = front.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    const x = (ev.clientX - r.left) / r.width;
    const y = (ev.clientY - r.top) / r.height;
    const t = hoverTilt(x, y);
    front.style.setProperty('--s3g-rx', `${t.rx}deg`);
    front.style.setProperty('--s3g-ry', `${t.ry}deg`);
    front.style.setProperty('--s3g-sx', `${Math.round(x * 100)}%`);
    front.style.setProperty('--s3g-sy', `${Math.round(y * 100)}%`);
    front.classList.add('s3g-tilting');
  });
  slot.addEventListener('pointerleave', () => {
    front.classList.remove('s3g-tilting');
    front.style.removeProperty('--s3g-rx');
    front.style.removeProperty('--s3g-ry');
  });
}

export function build3dBookElement(
  rawDoc: DocRecord,
  doc: DocRecord,
  ctx: Shelf3dGalaxyCtx,
  state: Shelf3dGalaxyState,
  onRerender: () => void,
  opts: { compact?: boolean; onClickSelect?: () => void; draggableForPile?: boolean; coverW?: number } = {}
): HTMLElement {
  const spinePx = clamp(Math.round((doc.page_or_spine_cnt || 6) * 1.15), 6, 30);
  const hlCount = ctx.getHighlightsCount ? ctx.getHighlightsCount(doc.id) : doc.portals.length;
  const isFlipped = state.flippedDocIds.includes(doc.id);
  const stars = clamp(Math.round(doc.rating || 0), 0, 5);

  const slot = document.createElement('div');
  slot.className = `${opts.compact ? 's3g-mini-book' : 's3g-book-slot'}${isFlipped ? ' is-flipped' : ''}`;
  slot.dataset.docId = doc.id;
  if (opts.draggableForPile) {
    slot.draggable = true;
    slot.addEventListener('dragstart', (ev) => {
      ev.dataTransfer?.setData('text/plain', doc.id);
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'copyMove';
    });
  }

  const flipper = document.createElement('div');
  flipper.className = 's3g-book-flipper';

  // 3D Left Spine
  const spine = document.createElement('div');
  spine.className = 's3g-book-spine';
  spine.style.width = `${spinePx}px`;
  spine.title = doc.page_or_spine_cnt > 0 ? `${doc.title} (${doc.page_or_spine_cnt} pp.)` : doc.title;
  spine.textContent = `${doc.year ?? ''} · ${doc.title.slice(0, 26)}`;
  flipper.appendChild(spine);

  // 3D Right Page Block Edge
  const pagesEdge = document.createElement('div');
  pagesEdge.className = 's3g-book-pages-edge';
  pagesEdge.style.width = `${Math.max(4, spinePx - 2)}px`;
  flipper.appendChild(pagesEdge);

  // Front Cover
  const front = document.createElement('div');
  front.className = 's3g-book-front';

  const ribbon = document.createElement('div');
  ribbon.className = 's3g-ribbon';
  ribbon.style.background = stageRibbonColor(doc.reading_stage);
  ribbon.title = `Stage: ${doc.reading_stage}`;
  front.appendChild(ribbon);

  if (doc.is_favourite) {
    const fav = document.createElement('div');
    fav.className = 's3g-fav-pin';
    fav.textContent = '♥';
    fav.title = 'Favourite Paper';
    front.appendChild(fav);
  }

  front.classList.add(`s3g-label-${state.coverLabel}`);
  if (state.coverLabel === 'jacket') {
    front.style.setProperty('--s3g-jacket-hue', String(deterministicHash(doc.id + doc.title) % 360));
  } else {
    const canvas = document.createElement('canvas');
    canvas.className = 's3g-cover-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    front.appendChild(canvas);
    void renderLazyPaperCover(canvas, doc, {
      coverW: opts.coverW ?? 190,
      withText: state.coverLabel === 'page',
    });
  }
  if (state.coverLabel !== 'page') front.appendChild(buildCoverLabel(doc, state.coverLabel));
  if (state.hoverTilt) wireHoverTilt(slot, front);

  const badges = document.createElement('div');
  badges.className = 's3g-foil-badges';
  badges.innerHTML = `
    <span class="s3g-foil-pill" title="Rating: ${stars}/5">${stars > 0 ? '★'.repeat(stars) : '☆'}</span>
    ${hlCount > 0 ? `<span class="s3g-foil-pill s3g-hl-glow" title="${hlCount} Highlights / Portals">✦ ${hlCount}</span>` : ''}
  `;
  front.appendChild(badges);
  flipper.appendChild(front);

  // Back Cover (180-deg Interactive Card Inspector)
  if (!opts.compact) {
    const back = document.createElement('div');
    back.className = 's3g-book-back';
    const allTags = [...doc.tags, ...doc.auto_tags].slice(0, 6);
    back.innerHTML = `
      <div style="font-weight:700;font-size:max(11px, calc(11px * var(--q-fs, 1)));line-height:1.25;color:var(--q-link);">${esc(doc.title)}</div>
      <div style="color:var(--q-muted);font-size:max(11px, calc(10px * var(--q-fs, 1)));">${esc(doc.authors_display)} (${doc.year ?? 'n.d.'}) · <code>@${esc(doc.citekey)}</code></div>
      <div style="font-size:max(11px, calc(10px * var(--q-fs, 1)));line-height:1.35;max-height:72px;overflow-y:auto;border-top:1px solid var(--q-veryverydark);padding-top:4px;">
        ${esc(doc.abstract_text || 'No abstract recorded.')}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:3px;">
        ${allTags.map((t) => `<span class="s3g-badge">#${esc(t)}</span>`).join('')}
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;margin-top:auto;padding-top:4px;border-top:1px solid var(--q-veryverydark);">
        <select class="s3g-select" data-act="stage" style="font-size:max(11px, calc(10px * var(--q-fs, 1)));padding:1px 4px;">
          ${['Unread', 'Skimmed', 'Read', 'Reviewed', 'Core Citing']
            .map((st) => `<option value="${esc(st)}" ${doc.reading_stage === st ? 'selected' : ''}>${esc(st)}</option>`)
            .join('')}
        </select>
        <span data-act="stars" style="cursor:pointer;color:var(--q-star);font-size:12px;" title="Click to cycle 1–5 stars">
          ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}
        </span>
        <button class="s3g-btn" data-act="fav" aria-pressed="${doc.is_favourite ? 'true' : 'false'}" aria-label="Favourite" style="padding:1px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));" title="Toggle Favourite">${doc.is_favourite ? '♥' : '♡'}</button>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        <button class="s3g-btn" data-act="open" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Open</button>
        ${ctx.onOpenSplitDoc ? `<button class="s3g-btn" data-act="split" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Split</button>` : ''}
        ${ctx.onCiteDoc ? `<button class="s3g-btn" data-act="cite" style="flex:1;justify-content:center;padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));">Cite</button>` : ''}
        <button aria-label="Flip to Cover" class="s3g-btn" data-act="unflip" style="padding:2px 5px;font-size:max(11px, calc(10px * var(--q-fs, 1)));" title="Flip to Cover">↺</button>
      </div>
    `;
    back.addEventListener('click', (ev) => ev.stopPropagation());
    back.querySelector<HTMLSelectElement>('[data-act="stage"]')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLSelectElement).value;
      applyOverrideToDoc(rawDoc, state, { reading_stage: val });
      ctx.onToast(`Updated reading stage to "${val}" for @${doc.citekey}`);
      onRerender();
    });
    back.querySelector<HTMLElement>('[data-act="stars"]')?.addEventListener('click', () => {
      const nextRating = ((stars % 5) + 1);
      applyOverrideToDoc(rawDoc, state, { rating: nextRating });
      ctx.onToast(`Rated @${doc.citekey} ${nextRating}/5 stars`);
      onRerender();
    });
    back.querySelector<HTMLButtonElement>('[data-act="fav"]')?.addEventListener('click', () => {
      const nextFav = !doc.is_favourite;
      applyOverrideToDoc(rawDoc, state, { is_favourite: nextFav });
      ctx.onToast(nextFav ? `Pinned @${doc.citekey} to Favourites` : `Unpinned @${doc.citekey}`);
      onRerender();
    });
    back.querySelector<HTMLButtonElement>('[data-act="open"]')?.addEventListener('click', () => {
      ctx.onOpenDoc(doc.id, 1);
    });
    back.querySelector<HTMLButtonElement>('[data-act="split"]')?.addEventListener('click', () => {
      ctx.onOpenSplitDoc?.(doc.id);
    });
    back.querySelector<HTMLButtonElement>('[data-act="cite"]')?.addEventListener('click', () => {
      ctx.onCiteDoc?.(rawDoc);
    });
    back.querySelector<HTMLButtonElement>('[data-act="unflip"]')?.addEventListener('click', () => {
      state.flippedDocIds = state.flippedDocIds.filter((id) => id !== doc.id);
      saveState(state);
      onRerender();
    });
    flipper.appendChild(back);
  }

  slot.appendChild(flipper);

  if (state.showReflections && !opts.compact) {
    const refl = document.createElement('div');
    refl.className = 's3g-reflection';
    slot.appendChild(refl);
  }

  slot.addEventListener('click', () => {
    if (opts.onClickSelect) {
      opts.onClickSelect();
    } else {
      ctx.onOpenDoc(doc.id, 1);
    }
  });
  slot.addEventListener('dblclick', () => {
    ctx.onOpenDoc(doc.id, 1);
  });

  return slot;
}

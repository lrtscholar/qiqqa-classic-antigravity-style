// Home (F1) Cover-Flow strip and mini bookshelf.
import { build3dBookElement, stopAutoTourFor } from './shelf3d_shelf';
import { COVER_SIZE_MAX, COVER_SIZE_MIN, clampSizePct, loadState, saveState } from './shelf3d_state';
import { shelfCoverDims } from './shelf3d_geometry';
import { ensureShelf3dGalaxyStyles } from './shelf3d_styles';
import type { Shelf3dGalaxyCtx } from './shelf3d_types';
import { clamp, effectiveDoc, esc } from './shelf3d_util';

// ============================================================================
// HOME HUB (`Home F1`) EMBEDDABLE 3D COVER-FLOW & MINI-BOOKSHELF STRIP
// ============================================================================

export function renderHome3dCoverFlowStrip(container: HTMLElement, ctx: Shelf3dGalaxyCtx): void {
  ensureShelf3dGalaxyStyles();
  stopAutoTourFor(container);
  const state = loadState();
  container.innerHTML = '';

  const docs = ctx.docs.map((d) => effectiveDoc(d, state));
  const rawById = new Map(ctx.docs.map((d) => [d.id, d]));

  const card = document.createElement('div');
  card.className = 's3g-home-card';
  // Home covers start a little larger on tall screens; the shared Size setting scales them.
  const homeBase = Math.round(Math.max(130, Math.min(200, (typeof window !== 'undefined' ? window.innerHeight : 900) * 0.15)));
  const coverW = shelfCoverDims(state.coverSizePct, homeBase).w;
  card.style.setProperty('--s3g-mini-w', `${coverW}px`);
  const k = coverW / 112;

  const hdr = document.createElement('div');
  hdr.className = 's3g-home-hdr';
  hdr.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;">
      <span>📚 3D Visual Cover-Flow &amp; Perspective Shelf</span>
      <span class="s3g-badge">${docs.length} papers</span>
    </div>
    <div class="s3g-pill-group">
      <button class="s3g-btn ${state.homeStripMode === 'coverflow' ? 'active' : ''}" data-hmode="coverflow">Cover-Flow</button>
      <button class="s3g-btn ${state.homeStripMode === 'minishelf' ? 'active' : ''}" data-hmode="minishelf">3D Shelf</button>
      <label class="s3g-slider-lbl s3g-size-lbl" title="Cover size (shared with the 3D Shelf)">Size <input type="range" data-hact="size" aria-label="Cover size" min="${COVER_SIZE_MIN}" max="${COVER_SIZE_MAX}" step="10" value="${state.coverSizePct}" /></label>
      <button class="s3g-btn" data-hact="toggle">${state.homeStripCollapsed ? 'Expand ▼' : 'Collapse ▲'}</button>
    </div>
  `;
  card.appendChild(hdr);

  hdr.querySelectorAll<HTMLButtonElement>('[data-hmode]').forEach((b) => {
    b.addEventListener('click', () => {
      state.homeStripMode = b.dataset.hmode as 'coverflow' | 'minishelf';
      state.homeStripCollapsed = false;
      saveState(state);
      renderHome3dCoverFlowStrip(container, ctx);
    });
  });
  hdr.querySelector<HTMLInputElement>('[data-hact="size"]')?.addEventListener('change', (ev) => {
    state.coverSizePct = clampSizePct(Number((ev.target as HTMLInputElement).value));
    saveState(state);
    renderHome3dCoverFlowStrip(container, ctx);
  });
  hdr.querySelector('[data-hact="toggle"]')?.addEventListener('click', () => {
    state.homeStripCollapsed = !state.homeStripCollapsed;
    saveState(state);
    renderHome3dCoverFlowStrip(container, ctx);
  });

  if (!state.homeStripCollapsed && docs.length > 0) {
    if (state.homeStripMode === 'coverflow') {
      const body = document.createElement('div');
      body.className = 'h3d-cf-body';
      body.style.cssText =
        'position:relative;display:flex;flex-direction:column;justify-content:space-between;background:radial-gradient(circle at 50% 42%, var(--q-light), var(--q-surface));overflow:hidden;';
      const vp = document.createElement('div');
      vp.style.cssText =
        'flex:1;display:flex;align-items:center;justify-content:center;perspective:980px;overflow:hidden;';
      // Overlapping 3D covers are the design here (as on the 3D Shelf stage); the caption row names the front paper.
      vp.dataset.auditSkip = '1';
      vp.classList.add('s3g-front-label-only');
      const world = document.createElement('div');
      world.className = 'h3d-cf-world';
      world.style.cssText = 'position:relative;width:var(--s3g-mini-w);height:calc(var(--s3g-mini-w) * 1.35);transform-style:preserve-3d;';
      vp.appendChild(world);

      const slots: HTMLElement[] = [];
      const caption = document.createElement('div');
      caption.style.cssText =
        'padding:5px 10px;border-top:1px solid var(--q-veryverydark);background:var(--q-light);display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:max(11px, calc(11px * var(--q-fs, 1)));';

      const syncStrip = () => {
        const cIdx = clamp(state.activeIndex, 0, docs.length - 1);
        slots.forEach((el, idx) => {
          const off = idx - cIdx;
          const a = Math.abs(off);
          const tx = off === 0 ? 0 : Math.sign(off) * (95 + (a - 1) * 64) * k;
          const tz = (off === 0 ? 60 : -a * 45) * k;
          const ry = off === 0 ? 0 : off < 0 ? 50 : -50;
          el.style.position = 'absolute';
          el.style.left = '0';
          el.style.top = '0';
          el.style.transform = `translate3d(${tx}px, 0px, ${tz}px) rotateY(${ry}deg)`;
          el.style.zIndex = String(100 - a);
          el.style.opacity = a > 7 ? '0' : (1 - a * 0.09).toFixed(2);
          el.classList.toggle('s3g-active', off === 0);
        });
        const cur = docs[cIdx];
        if (cur) {
          caption.innerHTML = `
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${esc(`${cur.title} · ${cur.authors_display} (${cur.year ?? 'n.d.'})`)}"><strong>${esc(cur.title)}</strong> · ${esc(cur.authors_display)} (${cur.year ?? 'n.d.'})</span>
            <span style="display:inline-flex;gap:4px;flex-shrink:0;">
              <button class="s3g-btn" data-strip="prev" aria-label="Previous paper" title="Previous paper">◀</button>
              <button class="s3g-btn" data-strip="next" aria-label="Next paper" title="Next paper">▶</button>
              <button class="s3g-btn active" data-strip="open">Open</button>
            </span>
          `;
          caption.querySelector('[data-strip="prev"]')?.addEventListener('click', () => {
            state.activeIndex = clamp(state.activeIndex - 1, 0, docs.length - 1);
            saveState(state);
            syncStrip();
          });
          caption.querySelector('[data-strip="next"]')?.addEventListener('click', () => {
            state.activeIndex = clamp(state.activeIndex + 1, 0, docs.length - 1);
            saveState(state);
            syncStrip();
          });
          caption.querySelector('[data-strip="open"]')?.addEventListener('click', () => {
            ctx.onOpenDoc(cur.id, 1);
          });
        }
      };

      docs.forEach((doc, idx) => {
        const raw = rawById.get(doc.id) ?? doc;
        const el = build3dBookElement(raw, doc, ctx, state, () => renderHome3dCoverFlowStrip(container, ctx), {
          compact: true,
          coverW,
          onClickSelect: () => {
            if (state.activeIndex === idx) ctx.onOpenDoc(doc.id, 1);
            else {
              state.activeIndex = idx;
              saveState(state);
              syncStrip();
            }
          },
        });
        slots.push(el);
        world.appendChild(el);
      });

      body.appendChild(vp);
      body.appendChild(caption);
      card.appendChild(body);
      syncStrip();
    } else {
      const shelfRow = document.createElement('div');
      shelfRow.className = 's3g-shelf-row';
      shelfRow.style.margin = '8px 12px 12px 12px';
      const wrap = document.createElement('div');
      wrap.className = 's3g-shelf-books';
      docs.slice(0, 12).forEach((doc) => {
        const raw = rawById.get(doc.id) ?? doc;
        wrap.appendChild(
          build3dBookElement(raw, doc, ctx, state, () => renderHome3dCoverFlowStrip(container, ctx), {
            compact: true,
            coverW,
          })
        );
      });
      shelfRow.appendChild(wrap);
      card.appendChild(shelfRow);
    }
  }

  container.appendChild(card);
}

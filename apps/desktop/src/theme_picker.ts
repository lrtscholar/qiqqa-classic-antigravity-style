// Theme Gallery picker: every theme grouped by family, with live previews, search and a light/dark filter.
// Used by the Quick Appearance drawer and the Configuration screen. Filtering hides cards in place, so the
// search box keeps focus while typing.

import { ensureContrast, harmonizePaletteContrast } from './a11y_contrast';
import { html, type SafeHtml } from './html_util';
import { ALL_THEMES, themeGroups } from './theme_gallery';
import type { ThemeId, ThemePaletteTokens } from './theme_palettes';

export type ThemeSchemeFilter = 'all' | 'light' | 'dark';

/** Radius used in the preview's mini button, so each card hints at its skin's shape. */
const PREVIEW_RADIUS: Record<string, string> = {
  sketch: '12px 3px 10px 4px',
  sticker: '8px',
  soft: '7px',
  capsule: '999px',
  gloss: '999px',
  clay: '8px',
  neumorph: '6px',
  modern: '4px',
  glass: '5px',
  luna: '3px',
  scifi: '0 5px 0 5px',
};

function themeLabel(t: ThemePaletteTokens): string {
  return t.name.replace(/^\d+\.\s*/, '');
}

function searchText(t: ThemePaletteTokens): string {
  return [themeLabel(t), t.category, t.blurb, t.inspiredBy, t.skin, t.scheme].join(' ').toLowerCase();
}

const previewCache = new Map<string, SafeHtml>();

function previewHtml(raw: ThemePaletteTokens): SafeHtml {
  const cached = previewCache.get(raw.id);
  if (cached) return cached;
  const built = buildPreviewHtml(raw);
  previewCache.set(raw.id, built);
  return built;
}

function buildPreviewHtml(raw: ThemePaletteTokens): SafeHtml {
  const t = harmonizePaletteContrast(raw);
  // The sample "Aa" is text on whatever theme is active, so it meets AAA and passes in high-contrast mode too.
  const sampleInk = ensureContrast(t.text, [t.surface], 7.1);
  const fill = raw.llMarker ?? raw.link;
  const radius = PREVIEW_RADIUS[raw.skin ?? ''] ?? (raw.looseleafStyle ? '5px 9px 4px 8px' : '0');
  const shadow = raw.skin === 'brutal' || raw.skin === 'pixel' ? `2px 2px 0 ${t.text}` : 'none';
  return html`<span class="q-tg-preview" aria-hidden="true" style="border-color:${t.veryverydark};font-family:${raw.fontStack ?? 'inherit'};">
    <span style="background:${t.base};"><em style="background:${t.text};"></em><em style="background:${t.muted};"></em></span>
    <span style="background:${t.surface};color:${sampleInk};"><b>Aa</b><i style="background:${fill};border-color:${t.text};border-radius:${radius};box-shadow:${shadow};"></i></span>
  </span>`;
}

/** Markup for the whole gallery. `dataAttr` names the click hook (e.g. "qad-gallery-theme" → data-qad-gallery-theme). */
export function renderThemeGallery(opts: {
  activeId: ThemeId;
  dataAttr: string;
  query?: string;
  scheme?: ThemeSchemeFilter;
  openGroups?: Set<string>;
}): SafeHtml {
  const groups = themeGroups();
  const activeGroup = ALL_THEMES.find((t) => t.id === opts.activeId)?.category;
  const scheme = opts.scheme ?? 'all';
  return html`<div class="q-tg" data-tg-root>
    <div class="q-tg-tools">
      <input type="search" data-tg-search aria-label="Search themes by name, style or source" placeholder="Search ${ALL_THEMES.length} themes: paper, retro, clay, dark…" value="${opts.query ?? ''}" />
      ${(['all', 'light', 'dark'] as const).map(
        (s) =>
          html`<button type="button" class="aug-small-btn ${scheme === s ? 'primary' : ''}" data-tg-scheme="${s}" aria-pressed="${String(scheme === s)}">${s === 'all' ? 'All' : s === 'light' ? 'Light' : 'Dark'}</button>`
      )}
      <span class="q-tg-count" data-tg-count aria-live="polite"></span>
    </div>
    ${groups.map(
      (g) => html`<details class="q-tg-group" data-tg-group="${g.label}" ${g.label === activeGroup || opts.openGroups?.has(g.label) ? 'open' : ''}>
        <summary>${g.label.replace(/\s*\(\d+\)$/, '')} <span data-tg-group-count>(${g.themes.length})</span></summary>
        <div class="q-tg-grid">
          ${g.themes.map(
            (t) => html`<button type="button" class="q-theme-card-btn q-tg-card ${opts.activeId === t.id ? 'active' : ''}"
              data-${opts.dataAttr}="${t.id}" data-tg-card="${t.id}" tabindex="-1" data-tg-text="${searchText(t)}" data-tg-scheme-of="${t.scheme}"
              aria-pressed="${String(opts.activeId === t.id)}"
              title="${themeLabel(t)}${t.inspiredBy ? ` · inspired by ${t.inspiredBy}` : ''}">
              ${previewHtml(t)}
              <span class="q-theme-card-lbl">${themeLabel(t)}</span>
              ${t.blurb ? html`<span class="q-tg-blurb">${t.blurb}</span>` : ''}
            </button>`
          )}
        </div>
      </details>`
    )}
  </div>`;
}

/** Applies the search text and scheme filter to rendered cards and updates the counts. */
export function applyThemeGalleryFilter(root: ParentNode, query: string, scheme: ThemeSchemeFilter): void {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  let shown = 0;
  root.querySelectorAll<HTMLElement>('[data-tg-group]').forEach((group) => {
    let inGroup = 0;
    group.querySelectorAll<HTMLElement>('[data-tg-text]').forEach((card) => {
      const text = card.dataset.tgText ?? '';
      const ok = words.every((w) => text.includes(w)) && (scheme === 'all' || card.dataset.tgSchemeOf === scheme);
      card.hidden = !ok;
      if (ok) inGroup++;
    });
    group.hidden = inGroup === 0;
    const count = group.querySelector('[data-tg-group-count]');
    if (count) count.textContent = `(${inGroup})`;
    if (words.length && inGroup > 0) (group as HTMLDetailsElement).open = true;
    shown += inGroup;
  });
  const total = root.querySelector('[data-tg-count]');
  if (total) total.textContent = `${shown} of ${ALL_THEMES.length} themes`;
}

export interface ThemeGalleryState {
  query: string;
  scheme: ThemeSchemeFilter;
  openGroups: Set<string>;
  /** Card to focus after the host re-renders (set when a theme is picked). */
  focusId?: string;
}

export interface ThemeGalleryHandlers {
  /** Saves and applies the theme (click, Enter or Space). */
  onPick: (id: ThemeId) => void;
  /** Shows the theme without saving it (keyboard focus, or a short hover). */
  onPreview: (id: ThemeId) => void;
  /** Puts the saved theme back (pointer and focus left the gallery, or Escape). */
  onRevert: () => void;
}

function visibleCards(gallery: HTMLElement): HTMLButtonElement[] {
  return Array.from(gallery.querySelectorAll<HTMLButtonElement>('[data-tg-card]')).filter(
    (c) => !c.hidden && c.offsetParent !== null
  );
}

/** Arrow-key target in a wrapping grid: same row ±1, or the nearest card in the row above or below. */
export function nextCardIndex(
  rects: { left: number; top: number }[],
  from: number,
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'
): number {
  if (rects.length === 0) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return rects.length - 1;
  if (key === 'ArrowLeft') return Math.max(0, from - 1);
  if (key === 'ArrowRight') return Math.min(rects.length - 1, from + 1);
  const cur = rects[from];
  const down = key === 'ArrowDown';
  const rowTops = Array.from(new Set(rects.map((r) => Math.round(r.top)))).sort((a, b) => a - b);
  const rowIdx = rowTops.indexOf(Math.round(cur.top));
  const targetTop = rowTops[rowIdx + (down ? 1 : -1)];
  if (targetTop === undefined) return from;
  let best = from;
  let bestDx = Infinity;
  rects.forEach((r, i) => {
    if (Math.round(r.top) !== targetTop) return;
    const dx = Math.abs(r.left - cur.left);
    if (dx < bestDx) {
      bestDx = dx;
      best = i;
    }
  });
  return best;
}

/**
 * Wires search, scheme buttons, group open state, live preview and keyboard navigation. Cards use a roving
 * tabindex: Tab reaches the gallery once, arrow keys / Home / End move between visible cards and preview them,
 * Enter or Space saves, Escape restores the saved theme. `state` persists across re-renders of the host.
 */
export function bindThemeGallery(
  root: ParentNode,
  dataAttr: string,
  state: ThemeGalleryState,
  handlers: ThemeGalleryHandlers
): void {
  const gallery = root.querySelector<HTMLElement>('[data-tg-root]');
  if (!gallery) return;
  let previewing = false;
  let hoverTimer: number | undefined;
  const preview = (id: ThemeId) => {
    previewing = true;
    handlers.onPreview(id);
  };
  const revert = () => {
    window.clearTimeout(hoverTimer);
    if (!previewing) return;
    previewing = false;
    handlers.onRevert();
  };
  const setRoving = (card: HTMLElement | undefined) => {
    gallery.querySelectorAll<HTMLElement>('[data-tg-card]').forEach((c) => (c.tabIndex = -1));
    const target = card ?? gallery.querySelector<HTMLElement>('[data-tg-card].active:not([hidden])') ?? visibleCards(gallery)[0];
    if (target) target.tabIndex = 0;
  };
  const refresh = () => {
    revert();
    applyThemeGalleryFilter(gallery, state.query, state.scheme);
    setRoving(undefined);
  };
  gallery.querySelector<HTMLInputElement>('[data-tg-search]')?.addEventListener('input', (e) => {
    state.query = (e.target as HTMLInputElement).value;
    refresh();
  });
  gallery.querySelectorAll<HTMLButtonElement>('[data-tg-scheme]').forEach((b) =>
    b.addEventListener('click', () => {
      state.scheme = b.dataset.tgScheme as ThemeSchemeFilter;
      gallery.querySelectorAll<HTMLButtonElement>('[data-tg-scheme]').forEach((x) => {
        const on = x === b;
        x.classList.toggle('primary', on);
        x.setAttribute('aria-pressed', String(on));
      });
      refresh();
    })
  );
  gallery.querySelectorAll<HTMLDetailsElement>('[data-tg-group]').forEach((d) =>
    d.addEventListener('toggle', () => {
      const label = d.dataset.tgGroup ?? '';
      if (d.open) state.openGroups.add(label);
      else state.openGroups.delete(label);
    })
  );
  const attr = `data-${dataAttr}`;
  gallery.querySelectorAll<HTMLButtonElement>(`[${attr}]`).forEach((b) => {
    const id = b.getAttribute(attr) as ThemeId;
    b.addEventListener('click', () => {
      window.clearTimeout(hoverTimer);
      previewing = false;
      state.focusId = id;
      handlers.onPick(id);
    });
    b.addEventListener('focus', () => {
      setRoving(b);
      if (b.matches(':focus-visible')) {
        window.clearTimeout(hoverTimer);
        preview(id);
      }
    });
    b.addEventListener('pointerenter', () => {
      window.clearTimeout(hoverTimer);
      hoverTimer = window.setTimeout(() => {
        // An Escape or a settings change can unmount the card without pointerleave.
        if (b.isConnected && b.matches(':hover') && b.getClientRects().length) preview(id);
      }, 260);
    });
  });
  gallery.addEventListener('pointerleave', () => {
    if (!gallery.contains(document.activeElement) || !(document.activeElement as HTMLElement | null)?.matches('[data-tg-card]')) revert();
    else window.clearTimeout(hoverTimer);
  });
  gallery.addEventListener('focusout', (e) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !gallery.contains(next)) {
      if (!gallery.matches(':hover')) revert();
    }
  });
  gallery.addEventListener('keydown', (e) => {
    const card = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tg-card]');
    // Escape restores the saved theme. In the drawer, the drawer's own capture-phase Escape handler runs first
    // and closes it (which also restores); this branch serves hosts without one, such as Configuration.
    if (e.key === 'Escape') {
      if (previewing) e.preventDefault();
      revert();
      return;
    }
    if (!card) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    const cards = visibleCards(gallery);
    const from = cards.indexOf(card);
    const idx = nextCardIndex(
      cards.map((c) => c.getBoundingClientRect()),
      from,
      e.key as 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown' | 'Home' | 'End'
    );
    const target = cards[idx];
    if (!target || target === card) return;
    e.preventDefault();
    setRoving(target);
    target.focus();
    target.scrollIntoView({ block: 'nearest' });
    preview(target.getAttribute(attr) as ThemeId);
  });
  refresh();
  if (state.focusId) {
    const card = gallery.querySelector<HTMLElement>(`[data-tg-card="${CSS.escape(state.focusId)}"]`);
    state.focusId = undefined;
    if (card && !card.hidden) {
      setRoving(card);
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest' });
    }
  }
}
